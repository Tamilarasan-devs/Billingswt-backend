import {
  sequelize, Customer, Invoice, CustomerPayment,
  CustomerPaymentAllocation, FinancialAuditLog
} from '../models/index.js';
import { Op } from 'sequelize';
import { toPaise, fromPaise, roundMoney } from '../utils/money.js';

class CustomerPaymentService {
  /**
   * Authoritatively recalculate an Invoice's paidAmount, outstandingAmount, and paymentStatus
   * strictly from active CustomerPaymentAllocations.
   */
  async recalculateInvoiceStatus(userId, invoiceId, transaction) {
    const invoice = await Invoice.findOne({
      where: { id: invoiceId, userId },
      transaction,
      lock: transaction.LOCK.UPDATE
    });
    if (!invoice || invoice.status === 'CANCELLED') return invoice;

    const [allocSum] = await sequelize.query(`
      SELECT COALESCE(SUM("allocatedAmount"), 0) AS "totalAllocated"
      FROM customer_payment_allocations
      WHERE "userId" = :userId AND "invoiceId" = :invoiceId AND "status" = 'ACTIVE';
    `, {
      replacements: { userId, invoiceId },
      type: sequelize.QueryTypes.SELECT,
      transaction
    });

    const totalPaise = toPaise(invoice.grandTotal);
    const paidPaise = Math.min(totalPaise, toPaise(allocSum.totalAllocated || 0));
    const outstandingPaise = Math.max(0, totalPaise - paidPaise);

    let paymentStatus = 'DUE';
    if (outstandingPaise === 0) {
      paymentStatus = 'PAID';
    } else if (paidPaise > 0) {
      paymentStatus = 'PARTIALLY_PAID';
    }

    await invoice.update({
      paidAmount: fromPaise(paidPaise),
      outstandingAmount: fromPaise(outstandingPaise),
      paymentStatus
    }, { transaction });

    return invoice;
  }

  /**
   * Refresh customer.lastPaymentDate from latest COMPLETED payment
   */
  async refreshCustomerLastPaymentDate(userId, customerId, transaction) {
    const [latest] = await sequelize.query(`
      SELECT MAX("paymentDate") AS "lastPaymentDate"
      FROM customer_payments
      WHERE "userId" = :userId AND "customerId" = :customerId AND "status" = 'COMPLETED';
    `, {
      replacements: { userId, customerId },
      type: sequelize.QueryTypes.SELECT,
      transaction
    });

    await Customer.update(
      { lastPaymentDate: latest?.lastPaymentDate || null },
      { where: { id: customerId, userId }, transaction }
    );
  }

  /**
   * Collect customer payment (single invoice, multi-invoice allocation, FIFO autoAllocate, or unallocated advance).
   */
  async recordPayment(userId, data, createdById = null) {
    const {
      customerId,
      invoiceId = null,
      amount,
      paymentDate = new Date(),
      paymentMethod = 'Cash',
      transactionReference = '',
      notes = '',
      idempotencyKey = null,
      autoAllocate = false,
      allocations = []
    } = data;

    const amountPaise = toPaise(amount);
    if (amountPaise <= 0) {
      const err = new Error('Payment amount must be greater than zero');
      err.statusCode = 400;
      throw err;
    }

    return await sequelize.transaction(async (t) => {
      // 1. Idempotency check
      if (idempotencyKey && idempotencyKey.trim()) {
        const existing = await CustomerPayment.findOne({
          where: { userId, idempotencyKey: idempotencyKey.trim() },
          include: [{ model: CustomerPaymentAllocation, as: 'allocations' }],
          transaction: t
        });
        if (existing) {
          return existing;
        }
      }

      // 2. Lock & verify Customer
      const customer = await Customer.findOne({
        where: { id: customerId, userId },
        transaction: t,
        lock: t.LOCK.UPDATE
      });
      if (!customer) {
        const err = new Error('Customer not found');
        err.statusCode = 404;
        throw err;
      }

      // 3. Build & validate allocations
      let targetAllocations = Array.isArray(allocations) ? [...allocations] : [];
      if (invoiceId && targetAllocations.length === 0) {
        targetAllocations = [{ invoiceId, amount: fromPaise(amountPaise) }];
      } else if (autoAllocate && targetAllocations.length === 0) {
        // FIFO oldest-first auto-allocation across outstanding active invoices
        const openInvoices = await Invoice.findAll({
          where: {
            userId,
            customerId,
            status: 'ACTIVE',
            paymentStatus: { [Op.in]: ['DUE', 'PARTIALLY_PAID'] },
            outstandingAmount: { [Op.gt]: 0 }
          },
          order: [['invoiceDate', 'ASC'], ['createdAt', 'ASC']],
          transaction: t,
          lock: t.LOCK.UPDATE
        });

        let remainingPaise = amountPaise;
        for (const inv of openInvoices) {
          if (remainingPaise <= 0) break;
          const invDuePaise = toPaise(inv.outstandingAmount);
          if (invDuePaise > 0) {
            const allocPaise = Math.min(remainingPaise, invDuePaise);
            targetAllocations.push({ invoiceId: inv.id, amount: fromPaise(allocPaise) });
            remainingPaise -= allocPaise;
          }
        }
      }

      let totalAllocatedPaise = 0;
      const seenInvoiceIds = new Set();

      for (const alloc of targetAllocations) {
        const allocPaise = toPaise(alloc.amount);
        if (allocPaise <= 0) {
          const err = new Error('Allocation amount must be positive');
          err.statusCode = 400;
          throw err;
        }
        if (seenInvoiceIds.has(alloc.invoiceId)) {
          const err = new Error(`Duplicate allocation entry for invoice ${alloc.invoiceId}`);
          err.statusCode = 400;
          throw err;
        }
        seenInvoiceIds.add(alloc.invoiceId);
        totalAllocatedPaise += allocPaise;
      }

      if (totalAllocatedPaise > amountPaise) {
        const err = new Error('Total allocated amount cannot exceed payment amount');
        err.statusCode = 400;
        throw err;
      }

      // Lock & validate each target Invoice and its remaining balance
      for (const alloc of targetAllocations) {
        const invoice = await Invoice.findOne({
          where: { id: alloc.invoiceId, userId, customerId },
          transaction: t,
          lock: t.LOCK.UPDATE
        });

        if (!invoice) {
          const err = new Error(`Invoice ${alloc.invoiceId} not found for this customer`);
          err.statusCode = 404;
          throw err;
        }
        if (invoice.status === 'CANCELLED') {
          const err = new Error(`Cannot allocate payment to cancelled invoice ${invoice.invoiceNumber}`);
          err.statusCode = 400;
          throw err;
        }

        const duePaise = toPaise(invoice.outstandingAmount);
        const allocPaise = toPaise(alloc.amount);
        if (allocPaise > duePaise) {
          const err = new Error(
            `Allocation ₹${fromPaise(allocPaise)} exceeds invoice ${invoice.invoiceNumber} remaining due ₹${fromPaise(duePaise)}`
          );
          err.statusCode = 400;
          throw err;
        }
      }

      const unallocatedPaise = amountPaise - totalAllocatedPaise;

      // 4. Atomic sequence CPAY-YYMMDD-XXXX
      const dateStr = new Date(paymentDate).toISOString().slice(2, 10).replace(/-/g, '');
      const [seqResult] = await sequelize.query(`
        INSERT INTO customer_payment_sequences ("id", "userId", "prefix", "lastNumber", "createdAt", "updatedAt")
        VALUES (gen_random_uuid(), :userId, 'CPAY', 1, NOW(), NOW())
        ON CONFLICT ("userId", "prefix")
        DO UPDATE SET "lastNumber" = customer_payment_sequences."lastNumber" + 1, "updatedAt" = NOW()
        RETURNING "lastNumber";
      `, { replacements: { userId }, transaction: t });

      let nextSeq = seqResult[0].lastNumber;
      let paymentNumber = `CPAY-${dateStr}-${String(nextSeq).padStart(4, '0')}`;
      while (await CustomerPayment.findOne({ where: { userId, paymentNumber }, transaction: t })) {
        nextSeq += 1;
        paymentNumber = `CPAY-${dateStr}-${String(nextSeq).padStart(4, '0')}`;
      }

      // 5. Create CustomerPayment record
      const payment = await CustomerPayment.create({
        userId,
        customerId,
        invoiceId: invoiceId || (targetAllocations.length === 1 ? targetAllocations[0].invoiceId : null),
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

      // 6. Create CustomerPaymentAllocation rows & recalculate affected invoices
      for (const alloc of targetAllocations) {
        await CustomerPaymentAllocation.create({
          userId,
          customerPaymentId: payment.id,
          invoiceId: alloc.invoiceId,
          allocatedAmount: roundMoney(alloc.amount),
          status: 'ACTIVE'
        }, { transaction: t });

        await this.recalculateInvoiceStatus(userId, alloc.invoiceId, t);
      }

      // 7. Update customer's lastPaymentDate
      await this.refreshCustomerLastPaymentDate(userId, customerId, t);

      return await CustomerPayment.findByPk(payment.id, {
        include: [
          { model: Customer, as: 'customer', attributes: ['id', 'customerName', 'mobileNumber'] },
          {
            model: CustomerPaymentAllocation,
            as: 'allocations',
            include: [{ model: Invoice, as: 'invoice', attributes: ['id', 'invoiceNumber', 'grandTotal', 'paidAmount', 'outstandingAmount', 'paymentStatus'] }]
          }
        ],
        transaction: t
      });
    });
  }

  /**
   * Apply existing unallocated customer advance from a COMPLETED payment to open invoices.
   */
  async allocateAdvance(userId, paymentId, allocations = []) {
    if (!Array.isArray(allocations) || allocations.length === 0) {
      const err = new Error('At least one invoice allocation is required');
      err.statusCode = 400;
      throw err;
    }

    return await sequelize.transaction(async (t) => {
      const payment = await CustomerPayment.findOne({
        where: { id: paymentId, userId },
        transaction: t,
        lock: t.LOCK.UPDATE
      });
      if (!payment) {
        const err = new Error('Customer payment not found');
        err.statusCode = 404;
        throw err;
      }
      if (payment.status !== 'COMPLETED') {
        const err = new Error('Cannot allocate a reversed payment');
        err.statusCode = 400;
        throw err;
      }

      const availableAdvancePaise = toPaise(payment.unallocatedAmount);
      let requestedTotalPaise = 0;

      for (const alloc of allocations) {
        const amtPaise = toPaise(alloc.amount);
        if (amtPaise <= 0) {
          const err = new Error('Allocation amount must be positive');
          err.statusCode = 400;
          throw err;
        }
        requestedTotalPaise += amtPaise;
      }

      if (requestedTotalPaise > availableAdvancePaise) {
        const err = new Error(`Requested allocation ₹${fromPaise(requestedTotalPaise)} exceeds unallocated advance ₹${fromPaise(availableAdvancePaise)}`);
        err.statusCode = 400;
        throw err;
      }

      for (const alloc of allocations) {
        const invoice = await Invoice.findOne({
          where: { id: alloc.invoiceId, userId, customerId: payment.customerId },
          transaction: t,
          lock: t.LOCK.UPDATE
        });
        if (!invoice || invoice.status === 'CANCELLED') {
          const err = new Error(`Active invoice ${alloc.invoiceId} not found for this customer`);
          err.statusCode = 404;
          throw err;
        }
        const duePaise = toPaise(invoice.outstandingAmount);
        if (toPaise(alloc.amount) > duePaise) {
          const err = new Error(`Allocation exceeds invoice ${invoice.invoiceNumber} due ₹${fromPaise(duePaise)}`);
          err.statusCode = 400;
          throw err;
        }

        await CustomerPaymentAllocation.create({
          userId,
          customerPaymentId: payment.id,
          invoiceId: invoice.id,
          allocatedAmount: roundMoney(alloc.amount),
          status: 'ACTIVE'
        }, { transaction: t });

        await this.recalculateInvoiceStatus(userId, invoice.id, t);
      }

      const newAllocated = fromPaise(toPaise(payment.allocatedAmount) + requestedTotalPaise);
      const newUnallocated = fromPaise(availableAdvancePaise - requestedTotalPaise);
      await payment.update({
        allocatedAmount: newAllocated,
        unallocatedAmount: newUnallocated
      }, { transaction: t });

      return await CustomerPayment.findByPk(payment.id, {
        include: [
          {
            model: CustomerPaymentAllocation,
            as: 'allocations',
            include: [{ model: Invoice, as: 'invoice', attributes: ['id', 'invoiceNumber', 'grandTotal', 'paidAmount', 'outstandingAmount', 'paymentStatus'] }]
          }
        ],
        transaction: t
      });
    });
  }

  /**
   * Reverse a customer payment non-destructively (e.g. cheque bounce or mistaken entry).
   */
  async reversePayment(userId, paymentId, { reason }, reversedById = null) {
    if (!reason || !reason.trim()) {
      const err = new Error('Reversal reason is required');
      err.statusCode = 400;
      throw err;
    }

    return await sequelize.transaction(async (t) => {
      const payment = await CustomerPayment.findOne({
        where: { id: paymentId, userId },
        transaction: t,
        lock: t.LOCK.UPDATE
      });

      if (!payment) {
        const err = new Error('Customer payment not found');
        err.statusCode = 404;
        throw err;
      }

      if (payment.status === 'REVERSED') {
        const err = new Error('This customer payment has already been reversed');
        err.statusCode = 400;
        throw err;
      }

      const allocations = await CustomerPaymentAllocation.findAll({
        where: { customerPaymentId: payment.id, userId },
        transaction: t,
        lock: t.LOCK.UPDATE
      });

      await payment.update({
        status: 'REVERSED',
        reversalReason: reason.trim(),
        reversedAt: new Date(),
        reversedById: reversedById || userId
      }, { transaction: t });

      const affectedInvoiceIds = new Set();
      for (const alloc of allocations) {
        if (alloc.status === 'ACTIVE') {
          await alloc.update({ status: 'REVERSED' }, { transaction: t });
          affectedInvoiceIds.add(alloc.invoiceId);
        }
      }

      for (const invId of affectedInvoiceIds) {
        await this.recalculateInvoiceStatus(userId, invId, t);
      }

      await this.refreshCustomerLastPaymentDate(userId, payment.customerId, t);

      await FinancialAuditLog.create({
        userId,
        entityType: 'CUSTOMER',
        entityId: payment.customerId,
        actionType: 'PAYMENT_REVERSAL',
        amountDelta: roundMoney(payment.amount),
        previousValue: 0,
        newValue: roundMoney(payment.amount),
        referenceNumber: payment.paymentNumber,
        reason: `Customer Payment ${payment.paymentNumber} reversed: ${reason.trim()}`,
        performedById: reversedById || userId
      }, { transaction: t });

      return payment;
    });
  }

  async getPayments(userId, { page = 1, limit = 20, customerId = null, status = '', paymentMethod = '', startDate = null, endDate = null } = {}) {
    const offset = (Number(page) - 1) * Number(limit);
    const where = { userId };

    if (customerId) where.customerId = customerId;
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

    const { count, rows } = await CustomerPayment.findAndCountAll({
      where,
      limit: Number(limit),
      offset,
      order: [['paymentDate', 'DESC'], ['createdAt', 'DESC']],
      include: [
        { model: Customer, as: 'customer', attributes: ['id', 'customerName', 'mobileNumber'] },
        {
          model: CustomerPaymentAllocation,
          as: 'allocations',
          include: [{ model: Invoice, as: 'invoice', attributes: ['id', 'invoiceNumber', 'grandTotal', 'outstandingAmount', 'paymentStatus'] }]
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

export default new CustomerPaymentService();
