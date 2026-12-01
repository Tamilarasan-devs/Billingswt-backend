import {
  sequelize, Supplier, Purchase, PurchaseItem, SupplierPayment,
  SupplierPaymentAllocation, BusinessProfile, FinancialAuditLog
} from '../models/index.js';
import { Op } from 'sequelize';
import { toPaise, fromPaise, roundMoney, addMoney, subtractMoney } from '../utils/money.js';
import { getStateCode } from './gstService.js';

class SupplierService {
  /**
   * Authoritative computation of supplier balances from underlying purchases and completed payments
   */
  async computeSupplierFinancials(userId, supplierId, transaction = null) {
    const supplier = await Supplier.findOne({ where: { id: supplierId, userId }, transaction });
    if (!supplier) return null;

    const [totals] = await sequelize.query(`
      SELECT
        COALESCE((
          SELECT SUM("totalAmount")
          FROM purchases
          WHERE "userId" = :userId AND "supplierId" = :supplierId AND "paymentStatus" != 'CANCELLED'
        ), 0) AS "totalPurchases",
        COALESCE((
          SELECT COUNT(*)
          FROM purchases
          WHERE "userId" = :userId AND "supplierId" = :supplierId AND "paymentStatus" != 'CANCELLED'
        ), 0) AS "purchaseCount",
        COALESCE((
          SELECT SUM("amount")
          FROM supplier_payments
          WHERE "userId" = :userId AND "supplierId" = :supplierId AND "status" = 'COMPLETED'
        ), 0) AS "totalPaid",
        COALESCE((
          SELECT SUM("unallocatedAmount")
          FROM supplier_payments
          WHERE "userId" = :userId AND "supplierId" = :supplierId AND "status" = 'COMPLETED'
        ), 0) AS "unallocatedAdvance",
        (
          SELECT MAX("paymentDate")
          FROM supplier_payments
          WHERE "userId" = :userId AND "supplierId" = :supplierId AND "status" = 'COMPLETED'
        ) AS "lastPaymentDate"
    `, {
      replacements: { userId, supplierId },
      type: sequelize.QueryTypes.SELECT,
      transaction
    });

    const openingBalance = roundMoney(supplier.openingBalance || 0);
    const totalPurchases = roundMoney(totals.totalPurchases || 0);
    const totalPaid = roundMoney(totals.totalPaid || 0);
    const unallocatedAdvance = roundMoney(totals.unallocatedAdvance || 0);
    // Payable formula: openingBalance + totalPurchases - totalPaid
    const outstandingBalance = fromPaise(
      toPaise(openingBalance) + toPaise(totalPurchases) - toPaise(totalPaid)
    );

    return {
      openingBalance,
      totalPurchases,
      purchaseCount: parseInt(totals.purchaseCount || 0, 10),
      totalPaid,
      unallocatedAdvance,
      outstandingBalance,
      lastPaymentDate: totals.lastPaymentDate || null
    };
  }

  async getSuppliers(userId, { page = 1, limit = 10, search = '', status = '', outstandingOnly = false } = {}) {
    const offset = (Number(page) - 1) * Number(limit);

    let whereSql = `s."userId" = :userId`;
    const replacements = { userId, limit: Number(limit), offset };

    if (search && search.trim()) {
      whereSql += ` AND (s."supplierName" ILIKE :search OR COALESCE(s."businessName", '') ILIKE :search OR s."mobileNumber" ILIKE :search OR COALESCE(s."gstin", '') ILIKE :search)`;
      replacements.search = `%${search.trim()}%`;
    }

    if (status === 'ACTIVE') {
      whereSql += ` AND s."isActive" = true`;
    } else if (status === 'INACTIVE') {
      whereSql += ` AND s."isActive" = false`;
    }

    const baseCte = `
      WITH supplier_ledger AS (
        SELECT
          s.*,
          COALESCE((
            SELECT COUNT(*) FROM purchases p
            WHERE p."supplierId" = s.id AND p."userId" = :userId AND p."paymentStatus" != 'CANCELLED'
          ), 0)::int AS "purchaseCount",
          COALESCE((
            SELECT SUM(p."totalAmount") FROM purchases p
            WHERE p."supplierId" = s.id AND p."userId" = :userId AND p."paymentStatus" != 'CANCELLED'
          ), 0.00)::numeric(12,2) AS "totalPurchases",
          COALESCE((
            SELECT SUM(sp."amount") FROM supplier_payments sp
            WHERE sp."supplierId" = s.id AND sp."userId" = :userId AND sp."status" = 'COMPLETED'
          ), 0.00)::numeric(12,2) AS "totalPaid",
          COALESCE((
            SELECT SUM(sp."unallocatedAmount") FROM supplier_payments sp
            WHERE sp."supplierId" = s.id AND sp."userId" = :userId AND sp."status" = 'COMPLETED'
          ), 0.00)::numeric(12,2) AS "unallocatedAdvance",
          (
            SELECT MAX(sp."paymentDate") FROM supplier_payments sp
            WHERE sp."supplierId" = s.id AND sp."userId" = :userId AND sp."status" = 'COMPLETED'
          ) AS "lastPaymentDate"
        FROM suppliers s
        WHERE ${whereSql}
      ),
      enriched AS (
        SELECT *,
          (COALESCE("openingBalance", 0) + "totalPurchases" - "totalPaid")::numeric(12,2) AS "outstandingBalance"
        FROM supplier_ledger
      )
    `;

    const filterClause = outstandingOnly ? `WHERE "outstandingBalance" > 0` : '';

    const [countRes] = await sequelize.query(`
      ${baseCte}
      SELECT COUNT(*) AS total FROM enriched ${filterClause};
    `, { replacements, type: sequelize.QueryTypes.SELECT });

    const total = parseInt(countRes.total || 0, 10);

    const rows = await sequelize.query(`
      ${baseCte}
      SELECT * FROM enriched ${filterClause}
      ORDER BY "outstandingBalance" DESC, "createdAt" DESC
      LIMIT :limit OFFSET :offset;
    `, { replacements, type: sequelize.QueryTypes.SELECT });

    return {
      suppliers: rows.map(r => ({
        ...r,
        openingBalance: roundMoney(r.openingBalance),
        totalPurchases: roundMoney(r.totalPurchases),
        totalPaid: roundMoney(r.totalPaid),
        unallocatedAdvance: roundMoney(r.unallocatedAdvance),
        outstandingBalance: roundMoney(r.outstandingBalance)
      })),
      total,
      page: Number(page),
      totalPages: Math.ceil(total / Number(limit)) || 1
    };
  }

  async searchSuppliers(userId, query = '') {
    const searchClause = query && query.trim() ? {
      [Op.or]: [
        { supplierName: { [Op.iLike]: `%${query.trim()}%` } },
        { businessName: { [Op.iLike]: `%${query.trim()}%` } },
        { mobileNumber: { [Op.iLike]: `%${query.trim()}%` } }
      ]
    } : {};

    return await Supplier.findAll({
      where: {
        userId,
        isActive: true,
        ...searchClause
      },
      limit: 25,
      order: [['supplierName', 'ASC']]
    });
  }

  async getSupplierById(userId, id) {
    const supplier = await Supplier.findOne({ where: { id, userId } });
    if (!supplier) {
      const error = new Error('Supplier not found');
      error.statusCode = 404;
      throw error;
    }

    const metrics = await this.computeSupplierFinancials(userId, id);

    const purchases = await Purchase.findAll({
      where: { userId, supplierId: id },
      order: [['purchaseDate', 'DESC']],
      limit: 100,
      include: [{ model: PurchaseItem, as: 'items' }]
    });

    const payments = await SupplierPayment.findAll({
      where: { userId, supplierId: id },
      order: [['paymentDate', 'DESC']],
      limit: 100,
      include: [
        {
          model: SupplierPaymentAllocation,
          as: 'allocations',
          include: [{ model: Purchase, as: 'purchase', attributes: ['id', 'purchaseNumber', 'totalAmount', 'outstandingAmount'] }]
        }
      ]
    });

    const outstandingPurchases = purchases.filter(
      p => p.paymentStatus !== 'CANCELLED' && roundMoney(p.outstandingAmount) > 0
    );

    const auditLogs = await FinancialAuditLog.findAll({
      where: { userId, entityType: 'SUPPLIER', entityId: id },
      order: [['createdAt', 'DESC']],
      limit: 30
    });

    return {
      supplier,
      metrics,
      purchases,
      outstandingPurchases,
      payments,
      auditLogs
    };
  }

  async createSupplier(userId, data) {
    const mobile = data.mobileNumber.trim();
    const existing = await Supplier.findOne({ where: { userId, mobileNumber: mobile } });
    if (existing) {
      const error = new Error(`Supplier with mobile number ${mobile} already exists`);
      error.statusCode = 400;
      throw error;
    }

    const cleanGstin = data.gstin ? data.gstin.trim().toUpperCase() : null;
    const stateCode = data.stateCode || (cleanGstin ? getStateCode(cleanGstin) : (data.state ? getStateCode(data.state) : null));

    return await Supplier.create({
      ...data,
      mobileNumber: mobile,
      gstin: cleanGstin,
      stateCode,
      openingBalance: roundMoney(data.openingBalance || 0),
      userId
    });
  }

  async updateSupplier(userId, id, data) {
    const supplier = await Supplier.findOne({ where: { id, userId } });
    if (!supplier) {
      const error = new Error('Supplier not found');
      error.statusCode = 404;
      throw error;
    }

    if (data.mobileNumber && data.mobileNumber.trim() !== supplier.mobileNumber) {
      const duplicate = await Supplier.findOne({
        where: {
          userId,
          mobileNumber: data.mobileNumber.trim(),
          id: { [Op.ne]: id }
        }
      });
      if (duplicate) {
        const error = new Error(`Another supplier with mobile number ${data.mobileNumber} already exists`);
        error.statusCode = 400;
        throw error;
      }
    }

    const updatePayload = { ...data };
    if (updatePayload.gstin !== undefined) {
      updatePayload.gstin = updatePayload.gstin ? updatePayload.gstin.trim().toUpperCase() : null;
    }
    if (updatePayload.openingBalance !== undefined) {
      // Do not silently mutate opening balance without audit log if changed meaningfully
      delete updatePayload.openingBalance;
    }

    return await supplier.update(updatePayload);
  }

  async adjustOpeningBalance(userId, id, { newOpeningBalance, reason }, performedById = null) {
    if (!reason || !reason.trim()) {
      const error = new Error('Reason is required for adjusting opening balance');
      error.statusCode = 400;
      throw error;
    }

    return await sequelize.transaction(async (t) => {
      const supplier = await Supplier.findOne({
        where: { id, userId },
        transaction: t,
        lock: t.LOCK.UPDATE
      });
      if (!supplier) {
        const error = new Error('Supplier not found');
        error.statusCode = 404;
        throw error;
      }

      const previousValue = roundMoney(supplier.openingBalance);
      const newValue = roundMoney(newOpeningBalance);
      const delta = subtractMoney(newValue, previousValue);

      await supplier.update({ openingBalance: newValue }, { transaction: t });

      await FinancialAuditLog.create({
        userId,
        entityType: 'SUPPLIER',
        entityId: supplier.id,
        actionType: 'OPENING_BALANCE_ADJUSTMENT',
        amountDelta: delta,
        previousValue,
        newValue,
        reason: reason.trim(),
        performedById: performedById || userId
      }, { transaction: t });

      return supplier;
    });
  }

  async deleteOrDeactivateSupplier(userId, id) {
    const supplier = await Supplier.findOne({ where: { id, userId } });
    if (!supplier) {
      const error = new Error('Supplier not found');
      error.statusCode = 404;
      throw error;
    }

    const purchaseCount = await Purchase.count({ where: { userId, supplierId: id } });
    const paymentCount = await SupplierPayment.count({ where: { userId, supplierId: id } });

    if (purchaseCount > 0 || paymentCount > 0) {
      await supplier.update({ isActive: false });
      return {
        mode: 'DEACTIVATED',
        message: 'Supplier has financial records and was safely deactivated instead of deleted.',
        supplier
      };
    }

    await supplier.destroy();
    return {
      mode: 'DELETED',
      message: 'Supplier permanently deleted.'
    };
  }

  /**
   * Chronological Supplier Ledger
   * Convention (Payable Balance = Amount We Owe Supplier):
   * - Opening Balance > 0 increases payable
   * - Purchase increases payable (Credit / Payable Added -> debit/credit mapped clearly)
   *   Wait: Let's store credit (payable increased by purchase) & debit (payable reduced by payment), OR supply clear columns!
   *   In Supplier Statement/Ledger:
   *   - Purchase: Payable (+) [Credit / Purchase]
   *   - Payment Made: Payable (-) [Debit / Paid]
   *   - Cancelled Purchase / Return: Payable (-)
   *   - Reversed Payment: Payable (+)
   */
  async getSupplierLedger(userId, id, { startDate = null, endDate = null } = {}) {
    const supplier = await Supplier.findOne({ where: { id, userId } });
    if (!supplier) {
      const error = new Error('Supplier not found');
      error.statusCode = 404;
      throw error;
    }

    const purchases = await Purchase.findAll({
      where: { userId, supplierId: id },
      order: [['purchaseDate', 'ASC'], ['createdAt', 'ASC']]
    });

    const payments = await SupplierPayment.findAll({
      where: { userId, supplierId: id },
      order: [['paymentDate', 'ASC'], ['createdAt', 'ASC']]
    });

    const auditAdjustments = await FinancialAuditLog.findAll({
      where: { userId, entityType: 'SUPPLIER', entityId: id, actionType: 'OPENING_BALANCE_ADJUSTMENT' },
      order: [['createdAt', 'ASC']]
    });

    const events = [];

    // Initial Opening Balance entry if configured (or baseline 0)
    // Note: If there were opening balance adjustments, the earliest historical opening balance was (current - sum(deltas))
    const totalAdjustDeltaPaise = auditAdjustments.reduce((sum, a) => sum + toPaise(a.amountDelta), 0);
    const initialOpening = fromPaise(toPaise(supplier.openingBalance || 0) - totalAdjustDeltaPaise);

    if (toPaise(initialOpening) !== 0) {
      events.push({
        date: supplier.createdAt,
        type: 'OPENING_BALANCE',
        transactionNumber: 'OPENING',
        description: 'Opening Payable Balance',
        debit: toPaise(initialOpening) < 0 ? Math.abs(initialOpening) : 0, // Reduces payable
        credit: toPaise(initialOpening) > 0 ? initialOpening : 0,         // Increases payable
        payableDeltaPaise: toPaise(initialOpening)
      });
    }

    for (const adj of auditAdjustments) {
      const deltaPaise = toPaise(adj.amountDelta);
      events.push({
        date: adj.createdAt,
        type: 'ADJUSTMENT',
        transactionNumber: `ADJ-${adj.id.slice(0, 6).toUpperCase()}`,
        description: `Opening Balance Adjustment: ${adj.reason}`,
        debit: deltaPaise < 0 ? fromPaise(Math.abs(deltaPaise)) : 0,
        credit: deltaPaise > 0 ? fromPaise(deltaPaise) : 0,
        payableDeltaPaise: deltaPaise
      });
    }

    for (const pur of purchases) {
      const amtPaise = toPaise(pur.totalAmount);
      events.push({
        date: pur.purchaseDate || pur.createdAt,
        type: 'PURCHASE',
        transactionNumber: pur.purchaseNumber,
        referenceNumber: pur.supplierInvoiceNumber || null,
        description: `Inward Purchase #${pur.purchaseNumber}${pur.supplierInvoiceNumber ? ` (Ref: ${pur.supplierInvoiceNumber})` : ''}`,
        debit: 0,
        credit: roundMoney(pur.totalAmount),
        payableDeltaPaise: amtPaise
      });

      if (pur.paymentStatus === 'CANCELLED') {
        events.push({
          date: pur.updatedAt || pur.purchaseDate,
          type: 'PURCHASE_RETURN',
          transactionNumber: `${pur.purchaseNumber}-CAN`,
          description: `Purchase Cancelled / Reversed #${pur.purchaseNumber}`,
          debit: roundMoney(pur.totalAmount),
          credit: 0,
          payableDeltaPaise: -amtPaise
        });
      }
    }

    for (const pay of payments) {
      const amtPaise = toPaise(pay.amount);
      events.push({
        date: pay.paymentDate || pay.createdAt,
        type: 'PAYMENT_MADE',
        transactionNumber: pay.paymentNumber,
        description: `Payment (${pay.paymentMethod})${pay.transactionReference ? ` [Ref: ${pay.transactionReference}]` : ''}`,
        debit: roundMoney(pay.amount),
        credit: 0,
        payableDeltaPaise: -amtPaise
      });

      if (pay.status === 'REVERSED') {
        events.push({
          date: pay.reversedAt || pay.updatedAt,
          type: 'PAYMENT_REVERSAL',
          transactionNumber: `${pay.paymentNumber}-REV`,
          description: `Payment Reversed #${pay.paymentNumber}: ${pay.reversalReason || 'Reversed'}`,
          debit: 0,
          credit: roundMoney(pay.amount),
          payableDeltaPaise: amtPaise
        });
      }
    }

    // Sort chronologically
    events.sort((a, b) => new Date(a.date) - new Date(b.date));

    const startDt = startDate ? new Date(startDate) : null;
    if (startDt) startDt.setHours(0, 0, 0, 0);
    const endDt = endDate ? new Date(endDate) : null;
    if (endDt) endDt.setHours(23, 59, 59, 999);

    let runningPaise = 0;
    let periodOpeningPaise = 0;
    let periodPurchasesPaise = 0;
    let periodPaymentsPaise = 0;
    let periodReturnsPaise = 0;

    const filteredLedger = [];

    for (const ev of events) {
      const evDate = new Date(ev.date);
      runningPaise += ev.payableDeltaPaise;

      if (startDt && evDate < startDt) {
        periodOpeningPaise = runningPaise;
        continue;
      }
      if (endDt && evDate > endDt) {
        continue;
      }

      if (ev.type === 'PURCHASE') periodPurchasesPaise += toPaise(ev.credit);
      if (ev.type === 'PAYMENT_MADE') periodPaymentsPaise += toPaise(ev.debit);
      if (ev.type === 'PAYMENT_REVERSAL') periodPaymentsPaise -= toPaise(ev.credit);
      if (ev.type === 'PURCHASE_RETURN') periodReturnsPaise += toPaise(ev.debit);

      filteredLedger.push({
        ...ev,
        runningBalance: fromPaise(runningPaise)
      });
    }

    const closingPaise = filteredLedger.length > 0
      ? toPaise(filteredLedger[filteredLedger.length - 1].runningBalance)
      : periodOpeningPaise;

    return {
      supplier,
      summary: {
        periodOpeningBalance: fromPaise(periodOpeningPaise),
        totalPurchases: fromPaise(periodPurchasesPaise),
        totalPaymentsMade: fromPaise(Math.max(0, periodPaymentsPaise)),
        totalPurchaseReturns: fromPaise(periodReturnsPaise),
        closingBalance: fromPaise(closingPaise),
        currentOutstandingBalance: fromPaise(runningPaise)
      },
      ledger: filteredLedger
    };
  }

  async getSupplierStatement(userId, id, { startDate = null, endDate = null } = {}) {
    const businessProfile = await BusinessProfile.findOne({ where: { userId } });
    const ledgerData = await this.getSupplierLedger(userId, id, { startDate, endDate });
    return {
      businessProfile,
      period: { startDate, endDate },
      ...ledgerData
    };
  }
}

export default new SupplierService();
