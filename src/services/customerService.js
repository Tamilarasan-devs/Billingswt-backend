import {
  Customer, Invoice, CreditNote, CustomerPayment,
  CustomerPaymentAllocation, BusinessProfile, FinancialAuditLog, sequelize
} from '../models/index.js';
import { Op } from 'sequelize';
import { toPaise, fromPaise, roundMoney, subtractMoney } from '../utils/money.js';

class CustomerService {
  /**
   * Authoritative computation of Customer Khata financial metrics from invoices and completed payments
   */
  async computeCustomerFinancials(userId, customerId, transaction = null) {
    const customer = await Customer.findOne({ where: { id: customerId, userId }, transaction });
    if (!customer) return null;

    const [totals] = await sequelize.query(`
      SELECT
        COALESCE((
          SELECT COUNT(*)
          FROM invoices inv
          WHERE inv."userId" = :userId
            AND inv."customerId" = :customerId
            AND inv.status = 'ACTIVE'
        ), 0) AS "totalInvoices",
        COALESCE((
          SELECT SUM(inv."grandTotal")
          FROM invoices inv
          WHERE inv."userId" = :userId
            AND inv."customerId" = :customerId
            AND inv.status = 'ACTIVE'
        ), 0) AS "totalPurchases",
        COALESCE((
          SELECT SUM(inv."outstandingAmount")
          FROM invoices inv
          WHERE inv."userId" = :userId
            AND inv."customerId" = :customerId
            AND inv.status = 'ACTIVE'
        ), 0) AS "invoiceOutstanding",
        COALESCE((
          SELECT SUM(cp."amount")
          FROM customer_payments cp
          WHERE cp."userId" = :userId
            AND cp."customerId" = :customerId
            AND cp.status = 'COMPLETED'
        ), 0) AS "totalPaid",
        COALESCE((
          SELECT SUM(cp."unallocatedAmount")
          FROM customer_payments cp
          WHERE cp."userId" = :userId
            AND cp."customerId" = :customerId
            AND cp.status = 'COMPLETED'
        ), 0) AS "unallocatedAdvance",
        (
          SELECT MAX(inv."invoiceDate")
          FROM invoices inv
          WHERE inv."userId" = :userId
            AND inv."customerId" = :customerId
        ) AS "lastPurchaseDate",
        (
          SELECT MAX(cp."paymentDate")
          FROM customer_payments cp
          WHERE cp."userId" = :userId
            AND cp."customerId" = :customerId
            AND cp.status = 'COMPLETED'
        ) AS "lastPaymentDate"
    `, {
      replacements: { userId, customerId },
      type: sequelize.QueryTypes.SELECT,
      transaction
    });

    const openingBalance = roundMoney(customer.openingBalance || 0);
    const totalPurchases = roundMoney(totals.totalPurchases || 0);
    const totalPaid = roundMoney(totals.totalPaid || 0);
    const unallocatedAdvance = roundMoney(totals.unallocatedAdvance || 0);
    const invoiceOutstanding = roundMoney(totals.invoiceOutstanding || 0);

    // Authoritative Khata Outstanding = openingBalance + active invoices total - completed payments received
    const outstandingBalance = fromPaise(
      toPaise(openingBalance) + toPaise(totalPurchases) - toPaise(totalPaid)
    );

    return {
      openingBalance,
      totalInvoices: parseInt(totals.totalInvoices || 0, 10),
      totalPurchases,
      totalSpent: totalPurchases,
      totalPaid,
      unallocatedAdvance,
      invoiceOutstanding,
      outstandingBalance,
      creditLimit: customer.creditLimit !== null && customer.creditLimit !== undefined ? roundMoney(customer.creditLimit) : null,
      creditStatus: customer.creditStatus || 'ACTIVE',
      lastPurchaseDate: totals.lastPurchaseDate || null,
      lastPaymentDate: totals.lastPaymentDate || customer.lastPaymentDate || null
    };
  }

  async getCustomers(userId, page = 1, limit = 10, search = '', outstandingOnly = false, creditStatus = '') {
    const offset = (Number(page) - 1) * Number(limit);

    let whereSql = `c."userId" = :userId`;
    const replacements = { userId, limit: Number(limit), offset };

    if (search && search.trim()) {
      whereSql += ` AND (c."customerName" ILIKE :search OR c."mobileNumber" ILIKE :search OR COALESCE(c."email", '') ILIKE :search)`;
      replacements.search = `%${search.trim()}%`;
    }

    if (creditStatus) {
      whereSql += ` AND c."creditStatus" = :creditStatus`;
      replacements.creditStatus = creditStatus;
    }

    const baseCte = `
      WITH customer_ledger AS (
        SELECT
          c.*,
          COALESCE((
            SELECT COUNT(*)
            FROM invoices AS inv
            WHERE inv."customerId" = c.id AND inv."userId" = :userId AND inv.status = 'ACTIVE'
          ), 0)::int AS "invoiceCount",
          COALESCE((
            SELECT COUNT(*)
            FROM invoices AS inv
            WHERE inv."customerId" = c.id AND inv."userId" = :userId AND inv.status = 'ACTIVE'
          ), 0)::int AS "totalInvoices",
          COALESCE((
            SELECT SUM(inv."grandTotal")
            FROM invoices AS inv
            WHERE inv."customerId" = c.id AND inv."userId" = :userId AND inv.status = 'ACTIVE'
          ), 0.00)::numeric(12,2) AS "totalPurchases",
          COALESCE((
            SELECT SUM(inv."grandTotal")
            FROM invoices AS inv
            WHERE inv."customerId" = c.id AND inv."userId" = :userId AND inv.status = 'ACTIVE'
          ), 0.00)::numeric(12,2) AS "totalPurchased",
          COALESCE((
            SELECT SUM(cp."amount")
            FROM customer_payments AS cp
            WHERE cp."customerId" = c.id AND cp."userId" = :userId AND cp.status = 'COMPLETED'
          ), 0.00)::numeric(12,2) AS "totalPaid",
          COALESCE((
            SELECT SUM(cp."unallocatedAmount")
            FROM customer_payments AS cp
            WHERE cp."customerId" = c.id AND cp."userId" = :userId AND cp.status = 'COMPLETED'
          ), 0.00)::numeric(12,2) AS "unallocatedAdvance",
          (
            SELECT MAX(inv."invoiceDate")
            FROM invoices AS inv
            WHERE inv."customerId" = c.id AND inv."userId" = :userId
          ) AS "lastPurchaseDate"
        FROM customers c
        WHERE ${whereSql}
      ),
      enriched AS (
        SELECT *,
          (COALESCE("openingBalance", 0) + "totalPurchases" - "totalPaid")::numeric(12,2) AS "outstandingBalance"
        FROM customer_ledger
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
      ORDER BY "createdAt" DESC
      LIMIT :limit OFFSET :offset;
    `, { replacements, type: sequelize.QueryTypes.SELECT });

    return {
      customers: rows.map(r => ({
        ...r,
        openingBalance: roundMoney(r.openingBalance),
        creditLimit: r.creditLimit !== null && r.creditLimit !== undefined ? roundMoney(r.creditLimit) : null,
        totalPurchases: roundMoney(r.totalPurchases),
        totalPurchased: roundMoney(r.totalPurchased),
        totalPaid: roundMoney(r.totalPaid),
        unallocatedAdvance: roundMoney(r.unallocatedAdvance),
        outstandingBalance: roundMoney(r.outstandingBalance)
      })),
      total,
      page: Number(page),
      totalPages: Math.ceil(total / Number(limit)) || 1
    };
  }

  async searchCustomers(userId, query = '') {
    const searchClause = query ? {
      [Op.or]: [
        { customerName: { [Op.iLike]: `%${query}%` } },
        { mobileNumber: { [Op.iLike]: `%${query}%` } }
      ]
    } : {};

    const customers = await Customer.findAll({
      where: {
        userId,
        ...searchClause
      },
      limit: 20,
      order: [['customerName', 'ASC']]
    });

    // Attach lightweight outstanding balance for POS display
    const enriched = await Promise.all(customers.map(async (c) => {
      const fin = await this.computeCustomerFinancials(userId, c.id);
      return {
        ...c.toJSON(),
        outstandingBalance: fin?.outstandingBalance || 0
      };
    }));

    return enriched;
  }

  async getCustomerById(userId, id) {
    const customer = await Customer.findOne({
      where: { id, userId }
    });

    if (!customer) {
      const error = new Error('Customer not found');
      error.statusCode = 404;
      throw error;
    }

    const financials = await this.computeCustomerFinancials(userId, id);

    // Fetch customer's invoice history
    const invoices = await Invoice.findAll({
      where: {
        userId,
        [Op.or]: [
          { customerId: id },
          { customerMobile: customer.mobileNumber }
        ]
      },
      order: [['invoiceDate', 'DESC']],
      limit: 100,
      include: ['items']
    });

    const outstandingInvoices = invoices.filter(
      inv => inv.customerId === id && inv.status === 'ACTIVE' && roundMoney(inv.outstandingAmount) > 0
    );

    const payments = await CustomerPayment.findAll({
      where: { userId, customerId: id },
      order: [['paymentDate', 'DESC']],
      limit: 100,
      include: [
        {
          model: CustomerPaymentAllocation,
          as: 'allocations',
          include: [{ model: Invoice, as: 'invoice', attributes: ['id', 'invoiceNumber', 'grandTotal', 'outstandingAmount'] }]
        }
      ]
    });

    const auditLogs = await FinancialAuditLog.findAll({
      where: { userId, entityType: 'CUSTOMER', entityId: id },
      order: [['createdAt', 'DESC']],
      limit: 30
    });

    return {
      customer,
      metrics: financials,
      stats: financials,
      invoices,
      outstandingInvoices,
      payments,
      auditLogs
    };
  }

  async createCustomer(userId, data) {
    const { mobileNumber } = data;
    const existing = await Customer.findOne({ where: { userId, mobileNumber } });
    if (existing) {
      const error = new Error(`Customer with mobile number ${mobileNumber} already exists`);
      error.statusCode = 400;
      throw error;
    }

    return await Customer.create({
      ...data,
      openingBalance: roundMoney(data.openingBalance || 0),
      creditLimit: data.creditLimit !== undefined && data.creditLimit !== null && data.creditLimit !== '' ? roundMoney(data.creditLimit) : null,
      userId
    });
  }

  async updateCustomer(userId, id, data) {
    const customer = await Customer.findOne({ where: { id, userId } });
    if (!customer) {
      const error = new Error('Customer not found');
      error.statusCode = 404;
      throw error;
    }

    if (data.mobileNumber && data.mobileNumber !== customer.mobileNumber) {
      const duplicate = await Customer.findOne({
        where: {
          userId,
          mobileNumber: data.mobileNumber,
          id: { [Op.ne]: id }
        }
      });
      if (duplicate) {
        const error = new Error(`Another customer with mobile number ${data.mobileNumber} already exists`);
        error.statusCode = 400;
        throw error;
      }
    }

    const updatePayload = { ...data };
    // Preserve opening balance from accidental silent overwrite during general profile edit unless no transactions exist
    if (updatePayload.openingBalance !== undefined) {
      const existingOpening = roundMoney(customer.openingBalance);
      const incomingOpening = roundMoney(updatePayload.openingBalance);
      if (toPaise(existingOpening) !== toPaise(incomingOpening)) {
        const invCount = await Invoice.count({ where: { userId, customerId: id } });
        const payCount = await CustomerPayment.count({ where: { userId, customerId: id } });
        if (invCount > 0 || payCount > 0) {
          delete updatePayload.openingBalance;
        }
      }
    }

    return await customer.update(updatePayload);
  }

  async adjustOpeningBalance(userId, id, { newOpeningBalance, reason }, performedById = null) {
    if (!reason || !reason.trim()) {
      const error = new Error('Reason is required for adjusting opening balance');
      error.statusCode = 400;
      throw error;
    }

    return await sequelize.transaction(async (t) => {
      const customer = await Customer.findOne({
        where: { id, userId },
        transaction: t,
        lock: t.LOCK.UPDATE
      });
      if (!customer) {
        const error = new Error('Customer not found');
        error.statusCode = 404;
        throw error;
      }

      const previousValue = roundMoney(customer.openingBalance);
      const newValue = roundMoney(newOpeningBalance);
      const delta = subtractMoney(newValue, previousValue);

      await customer.update({ openingBalance: newValue }, { transaction: t });

      await FinancialAuditLog.create({
        userId,
        entityType: 'CUSTOMER',
        entityId: customer.id,
        actionType: 'OPENING_BALANCE_ADJUSTMENT',
        amountDelta: delta,
        previousValue,
        newValue,
        reason: reason.trim(),
        performedById: performedById || userId
      }, { transaction: t });

      return customer;
    });
  }

  async deleteCustomer(userId, id) {
    const customer = await Customer.findOne({ where: { id, userId } });
    if (!customer) {
      const error = new Error('Customer not found');
      error.statusCode = 404;
      throw error;
    }

    const associatedInvoicesCount = await Invoice.count({
      where: {
        userId,
        [Op.or]: [
          { customerId: id },
          { customerMobile: customer.mobileNumber }
        ]
      }
    });

    const associatedPaymentsCount = await CustomerPayment.count({
      where: { userId, customerId: id }
    });

    if (associatedInvoicesCount > 0 || associatedPaymentsCount > 0) {
      const error = new Error(`Cannot delete customer: ${associatedInvoicesCount} invoice(s) and ${associatedPaymentsCount} payment(s) are linked to this customer account.`);
      error.statusCode = 400;
      throw error;
    }

    await customer.destroy();
    return true;
  }

  /**
   * Chronological Customer Khata Ledger
   * Debit/Credit Convention:
   * - Debit (+) increases Customer Dues: OPENING_BALANCE (>0), CREDIT_SALE, PAYMENT_REVERSAL, positive ADJUSTMENT
   * - Credit (-) decreases Customer Dues: OPENING_BALANCE (<0), PAYMENT_RECEIVED, CREDIT_NOTE, negative ADJUSTMENT
   */
  async getCustomerLedger(userId, id, { startDate = null, endDate = null } = {}) {
    const customer = await Customer.findOne({ where: { id, userId } });
    if (!customer) {
      const error = new Error('Customer not found');
      error.statusCode = 404;
      throw error;
    }

    const invoices = await Invoice.findAll({
      where: { userId, customerId: id },
      order: [['invoiceDate', 'ASC'], ['createdAt', 'ASC']]
    });

    const creditNotes = await CreditNote.findAll({
      where: { userId, customerId: id, status: 'ISSUED' },
      order: [['creditNoteDate', 'ASC'], ['createdAt', 'ASC']]
    });

    const payments = await CustomerPayment.findAll({
      where: { userId, customerId: id },
      order: [['paymentDate', 'ASC'], ['createdAt', 'ASC']]
    });

    const auditAdjustments = await FinancialAuditLog.findAll({
      where: { userId, entityType: 'CUSTOMER', entityId: id, actionType: 'OPENING_BALANCE_ADJUSTMENT' },
      order: [['createdAt', 'ASC']]
    });

    const events = [];

    const totalAdjustDeltaPaise = auditAdjustments.reduce((sum, a) => sum + toPaise(a.amountDelta), 0);
    const initialOpening = fromPaise(toPaise(customer.openingBalance || 0) - totalAdjustDeltaPaise);

    if (toPaise(initialOpening) !== 0) {
      events.push({
        date: customer.createdAt,
        type: 'OPENING_BALANCE',
        transactionNumber: 'OPENING',
        description: 'Opening Receivable Balance',
        debit: toPaise(initialOpening) > 0 ? initialOpening : 0,
        credit: toPaise(initialOpening) < 0 ? Math.abs(initialOpening) : 0,
        dueDeltaPaise: toPaise(initialOpening)
      });
    }

    for (const adj of auditAdjustments) {
      const deltaPaise = toPaise(adj.amountDelta);
      events.push({
        date: adj.createdAt,
        type: 'ADJUSTMENT',
        transactionNumber: `ADJ-${adj.id.slice(0, 6).toUpperCase()}`,
        description: `Opening Balance Adjustment: ${adj.reason}`,
        debit: deltaPaise > 0 ? fromPaise(deltaPaise) : 0,
        credit: deltaPaise < 0 ? fromPaise(Math.abs(deltaPaise)) : 0,
        dueDeltaPaise: deltaPaise
      });
    }

    for (const inv of invoices) {
      const amtPaise = toPaise(inv.grandTotal);
      events.push({
        date: inv.invoiceDate || inv.createdAt,
        type: 'CREDIT_SALE',
        transactionNumber: inv.invoiceNumber,
        description: `Sale Invoice #${inv.invoiceNumber} (${inv.paymentStatus || 'PAID'})`,
        debit: roundMoney(inv.grandTotal),
        credit: 0,
        dueDeltaPaise: amtPaise
      });
    }

    for (const cn of creditNotes) {
      const amtPaise = toPaise(cn.grandTotal);
      events.push({
        date: cn.creditNoteDate || cn.createdAt,
        type: 'CREDIT_NOTE',
        transactionNumber: cn.creditNoteNumber,
        description: `Credit Note #${cn.creditNoteNumber}: ${cn.reason || 'Invoice Cancellation'}`,
        debit: 0,
        credit: roundMoney(cn.grandTotal),
        dueDeltaPaise: -amtPaise
      });
    }

    for (const pay of payments) {
      const amtPaise = toPaise(pay.amount);
      events.push({
        date: pay.paymentDate || pay.createdAt,
        type: 'PAYMENT_RECEIVED',
        transactionNumber: pay.paymentNumber,
        description: `Payment Received (${pay.paymentMethod})${pay.transactionReference ? ` [Ref: ${pay.transactionReference}]` : ''}`,
        debit: 0,
        credit: roundMoney(pay.amount),
        dueDeltaPaise: -amtPaise
      });

      if (pay.status === 'REVERSED') {
        events.push({
          date: pay.reversedAt || pay.updatedAt,
          type: 'PAYMENT_REVERSAL',
          transactionNumber: `${pay.paymentNumber}-REV`,
          description: `Payment Reversed #${pay.paymentNumber}: ${pay.reversalReason || 'Reversed'}`,
          debit: roundMoney(pay.amount),
          credit: 0,
          dueDeltaPaise: amtPaise
        });
      }
    }

    events.sort((a, b) => new Date(a.date) - new Date(b.date));

    const startDt = startDate ? new Date(startDate) : null;
    if (startDt) startDt.setHours(0, 0, 0, 0);
    const endDt = endDate ? new Date(endDate) : null;
    if (endDt) endDt.setHours(23, 59, 59, 999);

    let runningPaise = 0;
    let periodOpeningPaise = 0;
    let periodSalesPaise = 0;
    let periodPaymentsPaise = 0;
    let periodCreditNotesPaise = 0;

    const filteredLedger = [];

    for (const ev of events) {
      const evDate = new Date(ev.date);
      runningPaise += ev.dueDeltaPaise;

      if (startDt && evDate < startDt) {
        periodOpeningPaise = runningPaise;
        continue;
      }
      if (endDt && evDate > endDt) {
        continue;
      }

      if (ev.type === 'CREDIT_SALE') periodSalesPaise += toPaise(ev.debit);
      if (ev.type === 'PAYMENT_RECEIVED') periodPaymentsPaise += toPaise(ev.credit);
      if (ev.type === 'PAYMENT_REVERSAL') periodPaymentsPaise -= toPaise(ev.debit);
      if (ev.type === 'CREDIT_NOTE') periodCreditNotesPaise += toPaise(ev.credit);

      filteredLedger.push({
        ...ev,
        runningBalance: fromPaise(runningPaise)
      });
    }

    const closingPaise = filteredLedger.length > 0
      ? toPaise(filteredLedger[filteredLedger.length - 1].runningBalance)
      : periodOpeningPaise;

    return {
      customer,
      summary: {
        periodOpeningBalance: fromPaise(periodOpeningPaise),
        totalCreditSales: fromPaise(periodSalesPaise),
        totalPaymentsReceived: fromPaise(Math.max(0, periodPaymentsPaise)),
        totalCreditNotes: fromPaise(periodCreditNotesPaise),
        closingBalance: fromPaise(closingPaise),
        currentOutstandingBalance: fromPaise(runningPaise)
      },
      ledger: filteredLedger
    };
  }

  async getCustomerStatement(userId, id, { startDate = null, endDate = null } = {}) {
    const businessProfile = await BusinessProfile.findOne({ where: { userId } });
    const ledgerData = await this.getCustomerLedger(userId, id, { startDate, endDate });
    return {
      businessProfile,
      period: { startDate, endDate },
      ...ledgerData
    };
  }
}

export default new CustomerService();
