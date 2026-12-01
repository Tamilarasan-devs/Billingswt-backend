import {
  sequelize, Supplier, Purchase, SupplierPayment,
  SupplierPaymentAllocation, FinancialAuditLog
} from '../models/index.js';
import { Op } from 'sequelize';
import { toPaise, fromPaise, roundMoney } from '../utils/money.js';

class SupplierPaymentService {
  /**
   * Authoritatively recalculate a Purchase's paidAmount, outstandingAmount, and paymentStatus
   * strictly from active payment allocations.
   */
  async recalculatePurchaseStatus(userId, purchaseId, transaction) {
    const purchase = await Purchase.findOne({
      where: { id: purchaseId, userId },
      transaction,
      lock: transaction.LOCK.UPDATE
    });
    if (!purchase || purchase.paymentStatus === 'CANCELLED') return purchase;

    const [allocSum] = await sequelize.query(`
      SELECT COALESCE(SUM("allocatedAmount"), 0) AS "totalAllocated"
      FROM supplier_payment_allocations
      WHERE "userId" = :userId AND "purchaseId" = :purchaseId AND "status" = 'ACTIVE';
    `, {
      replacements: { userId, purchaseId },
      type: sequelize.QueryTypes.SELECT,
      transaction
    });

    const totalPaise = toPaise(purchase.totalAmount);
    const paidPaise = Math.min(totalPaise, toPaise(allocSum.totalAllocated || 0));
    const outstandingPaise = Math.max(0, totalPaise - paidPaise);

    let paymentStatus = 'UNPAID';
    if (outstandingPaise === 0) {
      paymentStatus = 'PAID';
    } else if (paidPaise > 0) {
      paymentStatus = 'PARTIALLY_PAID';
    }

    await purchase.update({
      paidAmount: fromPaise(paidPaise),
      outstandingAmount: fromPaise(outstandingPaise),
      paymentStatus
    }, { transaction });

    return purchase;
  }

  /**
   * Record a supplier payment with optional purchase-level allocations or unallocated advance.
   */
  async recordPayment(userId, data, createdById = null) {
    const {
      supplierId,
      purchaseId = null,
      amount,
      paymentDate = new Date(),
      paymentMethod = 'Cash',
      transactionReference = '',
      notes = '',
      idempotencyKey = null,
      allocations = []
    } = data;

    const amountPaise = toPaise(amount);
    if (amountPaise <= 0) {
      const err = new Error('Payment amount must be greater than zero');
      err.statusCode = 400;
      throw err;
    }

    return await sequelize.transaction(async (t) => {
      // 1. Idempotency check to prevent duplicate payment on retry
      if (idempotencyKey && idempotencyKey.trim()) {
        const existing = await SupplierPayment.findOne({
          where: { userId, idempotencyKey: idempotencyKey.trim() },
          include: [{ model: SupplierPaymentAllocation, as: 'allocations' }],
          transaction: t
        });
        if (existing) {
          return existing;
        }
      }

      // 2. Verify & lock Supplier
      const supplier = await Supplier.findOne({
        where: { id: supplierId, userId },
        transaction: t,
        lock: t.LOCK.UPDATE
      });
      if (!supplier) {
        const err = new Error('Supplier not found');
        err.statusCode = 404;
        throw err;
      }

      // 3. Normalize allocations
      let targetAllocations = Array.isArray(allocations) ? [...allocations] : [];
      if (purchaseId && targetAllocations.length === 0) {
        targetAllocations = [{ purchaseId, amount: fromPaise(amountPaise) }];
      }

      // Validate allocation sum does not exceed payment amount
      let totalAllocatedPaise = 0;
      const seenPurchaseIds = new Set();

      for (const alloc of targetAllocations) {
        const allocPaise = toPaise(alloc.amount);
        if (allocPaise <= 0) {
          const err = new Error('Allocation amount must be positive');
          err.statusCode = 400;
          throw err;
        }
        if (seenPurchaseIds.has(alloc.purchaseId)) {
          const err = new Error(`Duplicate allocation entry for purchase ${alloc.purchaseId}`);
          err.statusCode = 400;
          throw err;
        }
        seenPurchaseIds.add(alloc.purchaseId);
        totalAllocatedPaise += allocPaise;
      }

      if (totalAllocatedPaise > amountPaise) {
        const err = new Error('Total allocated amount cannot exceed total payment amount');
        err.statusCode = 400;
        throw err;
      }

      // Lock and validate every target Purchase row & its remaining outstanding balance
      for (const alloc of targetAllocations) {
        const purchase = await Purchase.findOne({
          where: { id: alloc.purchaseId, userId, supplierId },
          transaction: t,
          lock: t.LOCK.UPDATE
        });

        if (!purchase) {
          const err = new Error(`Purchase ${alloc.purchaseId} not found for this supplier`);
          err.statusCode = 404;
          throw err;
        }
        if (purchase.paymentStatus === 'CANCELLED') {
          const err = new Error(`Cannot allocate payment to cancelled purchase ${purchase.purchaseNumber}`);
          err.statusCode = 400;
          throw err;
        }

        const currentOutstandingPaise = toPaise(purchase.outstandingAmount);
        const requestedPaise = toPaise(alloc.amount);
        if (requestedPaise > currentOutstandingPaise) {
          const err = new Error(
            `Allocation ₹${fromPaise(requestedPaise)} exceeds purchase ${purchase.purchaseNumber} remaining balance ₹${fromPaise(currentOutstandingPaise)}`
          );
          err.statusCode = 400;
          throw err;
        }
      }

      const unallocatedPaise = amountPaise - totalAllocatedPaise;

      // 4. Generate atomic payment number SPAY-YYMMDD-XXXX
      const dateStr = new Date(paymentDate).toISOString().slice(2, 10).replace(/-/g, '');
      const [seqResult] = await sequelize.query(`
        INSERT INTO supplier_payment_sequences ("id", "userId", "prefix", "lastNumber", "createdAt", "updatedAt")
        VALUES (gen_random_uuid(), :userId, 'SPAY', 1, NOW(), NOW())
        ON CONFLICT ("userId", "prefix")
        DO UPDATE SET "lastNumber" = supplier_payment_sequences."lastNumber" + 1, "updatedAt" = NOW()
        RETURNING "lastNumber";
      `, { replacements: { userId }, transaction: t });

      let nextSeq = seqResult[0].lastNumber;
      let paymentNumber = `SPAY-${dateStr}-${String(nextSeq).padStart(4, '0')}`;
      while (await SupplierPayment.findOne({ where: { userId, paymentNumber }, transaction: t })) {
        nextSeq += 1;
        paymentNumber = `SPAY-${dateStr}-${String(nextSeq).padStart(4, '0')}`;
      }

      // 5. Create payment ledger record
      const payment = await SupplierPayment.create({
        userId,
        supplierId,
        purchaseId: purchaseId || (targetAllocations.length === 1 ? targetAllocations[0].purchaseId : null),
        paymentNumber,
        paymentDate,
        amount: fromPaise(amountPaise),
        allocatedAmount: fromPaise(totalAllocatedPaise),
        unallocatedAmount: fromPaise(unallocatedPaise),
        paymentMethod,
        transactionReference: transactionReference || null,
        notes: notes || null,
        status: 'COMPLETED',
        idempotencyKey: idempotencyKey ? idempotencyKey.trim() : null,
        createdById: createdById || userId
      }, { transaction: t });

      // 6. Create allocation rows & recalculate target purchases
      for (const alloc of targetAllocations) {
        await SupplierPaymentAllocation.create({
          userId,
          supplierPaymentId: payment.id,
          purchaseId: alloc.purchaseId,
          allocatedAmount: roundMoney(alloc.amount),
          status: 'ACTIVE'
        }, { transaction: t });

        await this.recalculatePurchaseStatus(userId, alloc.purchaseId, t);
      }

      return await SupplierPayment.findByPk(payment.id, {
        include: [
          { model: Supplier, as: 'supplier', attributes: ['id', 'supplierName', 'businessName', 'mobileNumber'] },
          {
            model: SupplierPaymentAllocation,
            as: 'allocations',
            include: [{ model: Purchase, as: 'purchase', attributes: ['id', 'purchaseNumber', 'totalAmount', 'paidAmount', 'outstandingAmount', 'paymentStatus'] }]
          }
        ],
        transaction: t
      });
    });
  }

  /**
   * Reverse an incorrect supplier payment without deleting the audit trail.
   */
  async reversePayment(userId, paymentId, { reason }, reversedById = null) {
    if (!reason || !reason.trim()) {
      const err = new Error('Reversal reason is required');
      err.statusCode = 400;
      throw err;
    }

    return await sequelize.transaction(async (t) => {
      const payment = await SupplierPayment.findOne({
        where: { id: paymentId, userId },
        transaction: t,
        lock: t.LOCK.UPDATE
      });

      if (!payment) {
        const err = new Error('Supplier payment not found');
        err.statusCode = 404;
        throw err;
      }

      if (payment.status === 'REVERSED') {
        const err = new Error('This supplier payment has already been reversed');
        err.statusCode = 400;
        throw err;
      }

      const allocations = await SupplierPaymentAllocation.findAll({
        where: { supplierPaymentId: payment.id, userId },
        transaction: t,
        lock: t.LOCK.UPDATE
      });

      await payment.update({
        status: 'REVERSED',
        reversalReason: reason.trim(),
        reversedAt: new Date(),
        reversedById: reversedById || userId
      }, { transaction: t });

      const affectedPurchaseIds = new Set();
      for (const alloc of allocations) {
        if (alloc.status === 'ACTIVE') {
          await alloc.update({ status: 'REVERSED' }, { transaction: t });
          affectedPurchaseIds.add(alloc.purchaseId);
        }
      }

      for (const pId of affectedPurchaseIds) {
        await this.recalculatePurchaseStatus(userId, pId, t);
      }

      await FinancialAuditLog.create({
        userId,
        entityType: 'SUPPLIER',
        entityId: payment.supplierId,
        actionType: 'PAYMENT_REVERSAL',
        amountDelta: roundMoney(payment.amount),
        previousValue: 0,
        newValue: roundMoney(payment.amount),
        referenceNumber: payment.paymentNumber,
        reason: `Supplier Payment ${payment.paymentNumber} reversed: ${reason.trim()}`,
        performedById: reversedById || userId
      }, { transaction: t });

      return payment;
    });
  }

  async getPayments(userId, { page = 1, limit = 20, supplierId = null, status = '', paymentMethod = '', startDate = null, endDate = null } = {}) {
    const offset = (Number(page) - 1) * Number(limit);
    const where = { userId };

    if (supplierId) where.supplierId = supplierId;
    if (status) where.status = status;
    if (paymentMethod) where.paymentMethod = paymentMethod;

    if (startDate && endDate) {
      where.paymentDate = {
        [Op.between]: [new Date(startDate), new Date(new Date(endDate).setHours(23, 59, 59, 999))]
      };
    } else if (startDate) {
      where.paymentDate = { [Op.gte]: new Date(startDate) };
    } else if (endDate) {
      where.paymentDate = { [Op.lte]: new Date(new Date(endDate).setHours(23, 59, 59, 999)) };
    }

    const { count, rows } = await SupplierPayment.findAndCountAll({
      where,
      limit: Number(limit),
      offset,
      order: [['paymentDate', 'DESC'], ['createdAt', 'DESC']],
      include: [
        { model: Supplier, as: 'supplier', attributes: ['id', 'supplierName', 'businessName', 'mobileNumber'] },
        {
          model: SupplierPaymentAllocation,
          as: 'allocations',
          include: [{ model: Purchase, as: 'purchase', attributes: ['id', 'purchaseNumber', 'totalAmount', 'outstandingAmount', 'paymentStatus'] }]
        }
      ]
    });

    return {
      payments: rows,
      total: count,
      page: Number(page),
      totalPages: Math.ceil(count / Number(limit)) || 1
    };
  }
}

export default new SupplierPaymentService();
