import {
  sequelize, Invoice, InvoiceItem, Product, Customer, StockMovement,
  BusinessProfile, CreditNote, CreditNoteItem, CreditNoteSequence,
  CustomerPayment, CustomerPaymentAllocation
} from '../models/index.js';
import gstService from './gstService.js';
import customerService from './customerService.js';
import { toPaise, fromPaise, roundMoney } from '../utils/money.js';

const mapPosPaymentMethod = (mode) => {
  if (!mode) return 'Cash';
  const clean = mode.trim();
  if (clean === 'Net Banking') return 'Bank Transfer';
  if (clean === 'Others' || clean === 'Credit') return 'Other';
  if (['Cash', 'UPI', 'Bank Transfer', 'Card', 'Cheque', 'Other'].includes(clean)) return clean;
  return 'Other';
};

class BillingService {
  async createInvoice(userId, data, createdById = null) {
    const {
      customerId,
      customerName,
      paymentMode = 'Cash',
      paidAmount,
      dueDate = null,
      idempotencyKey = null,
      discount = 0,
      notes = '',
      isGstInvoice,
      placeOfSupply,
      buyerGstin,
      items
    } = data;
    const customerMobile = data.customerMobile || data.customerPhone || '0000000000';

    // Start a managed transaction
    const result = await sequelize.transaction(async (t) => {
      // 0. Idempotency check
      if (idempotencyKey && idempotencyKey.trim()) {
        const existingInv = await Invoice.findOne({
          where: { userId, idempotencyKey: idempotencyKey.trim() },
          transaction: t
        });
        if (existingInv) {
          return existingInv;
        }
      }

      // 1. Fetch Business Profile for GST settings
      const businessProfile = await BusinessProfile.findOne({ where: { userId }, transaction: t });

      const shouldApplyGst = isGstInvoice !== undefined
        ? Boolean(isGstInvoice)
        : Boolean(businessProfile?.isGstEnabled && businessProfile?.gstRegistrationType === 'REGULAR');

      // 2. Resolve Customer ID if provided or match by mobile
      let resolvedCustomerId = customerId || null;
      let customerRecord = null;
      if (resolvedCustomerId) {
        customerRecord = await Customer.findOne({
          where: { id: resolvedCustomerId, userId },
          transaction: t,
          lock: t.LOCK.UPDATE
        });
        if (!customerRecord) {
          const err = new Error('Selected customer record not found');
          err.statusCode = 404;
          throw err;
        }
      } else if (customerMobile && customerMobile !== '0000000000') {
        customerRecord = await Customer.findOne({
          where: { userId, mobileNumber: customerMobile.trim() },
          transaction: t,
          lock: t.LOCK.UPDATE
        });
        if (customerRecord) {
          resolvedCustomerId = customerRecord.id;
        }
      }

      // 3. Process each item: validate product, check stock, and snapshot current cost
      const unitsByProduct = new Map();
      const quantities = new Map();
      const stockUpdates = [];
      const itemsForGst = [];
      const productCostMap = {};

      for (const item of items) {
        const product = await Product.findOne({
          where: { id: item.productId, userId },
          transaction: t,
          lock: t.LOCK.UPDATE
        });

        if (!product) {
          throw Object.assign(new Error(`Product with ID ${item.productId} not found`), { statusCode: 404 });
        }
        if (Number(product.stockQuantity) < item.quantity && product.itemType !== 'Service') {
          throw Object.assign(new Error(`Insufficient stock for product: ${product.productName}. Available: ${product.stockQuantity}`), { statusCode: 409 });
        }

        const unitPrice = item.unitPrice !== undefined ? parseFloat(item.unitPrice) : parseFloat(product.sellingPrice);
        const itemGstRate = item.gstRate !== undefined ? parseFloat(item.gstRate) : parseFloat(product.gstRate || 0);
        const itemTaxInclusive = item.taxInclusive !== undefined ? Boolean(item.taxInclusive) : Boolean(product.taxInclusive ?? true);
        const itemHsn = item.hsnCode || product.hsnCode || '';
        const unitCost = parseFloat(product.averageCost || product.purchasePrice || 0);
        productCostMap[product.id] = unitCost;

        const unit = product.unit || 'Pcs';
        if (item.unit && item.unit !== unit) {
          throw Object.assign(new Error(`Unit changed for ${product.productName}. Review the sale before retrying.`), { statusCode: 409 });
        }
        unitsByProduct.set(product.id, unit);
        quantities.set(unit, (quantities.get(unit) || 0) + Math.round(item.quantity * 100));

        itemsForGst.push({
          productId: product.id,
          productName: product.productName,
          quantity: item.quantity,
          unitPrice,
          discount: item.discount || 0,
          hsnCode: itemHsn,
          gstRate: shouldApplyGst ? itemGstRate : 0,
          taxInclusive: itemTaxInclusive
        });

        if (product.itemType !== 'Service') {
          const previousStock = parseFloat(product.stockQuantity);
          const newStock = Number((previousStock - item.quantity).toFixed(2));
          stockUpdates.push({
            product,
            previousStock,
            newStock,
            quantity: item.quantity,
            unitCost
          });
        }
      }

      // 4. Centralized Tax Calculation
      const taxCalc = gstService.calculateGST({
        sellerProfile: shouldApplyGst ? (businessProfile || {}) : { isGstEnabled: false },
        placeOfSupply: placeOfSupply || '',
        buyerGstin: buyerGstin || '',
        items: itemsForGst,
        invoiceDiscount: discount
      });

      const grandTotalPaise = toPaise(taxCalc.grandTotal);

      // 5. Authoritative Paid / Due Calculation & Credit Controls
      let actualPaidPaise;
      if (paidAmount !== undefined && paidAmount !== null) {
        actualPaidPaise = toPaise(paidAmount);
        if (actualPaidPaise < 0) {
          const err = new Error('Paid amount cannot be negative');
          err.statusCode = 400;
          throw err;
        }
        if (actualPaidPaise > grandTotalPaise) {
          const err = new Error('Paid amount at billing cannot exceed invoice grand total. Use Customer Payment for advance collection.');
          err.statusCode = 400;
          throw err;
        }
      } else if (paymentMode && paymentMode.trim().toLowerCase() === 'credit') {
        actualPaidPaise = 0;
      } else {
        actualPaidPaise = grandTotalPaise;
      }

      const outstandingPaise = Math.max(0, grandTotalPaise - actualPaidPaise);
      let paymentStatus = 'DUE';
      if (outstandingPaise === 0) {
        paymentStatus = 'PAID';
      } else if (actualPaidPaise > 0) {
        paymentStatus = 'PARTIALLY_PAID';
      }

      // Enforce customer requirement & credit limit for credit / partial-due sales
      if (outstandingPaise > 0) {
        if (!resolvedCustomerId || !customerRecord) {
          const err = new Error('Credit or partial-due billing requires selecting a valid registered customer.');
          err.statusCode = 400;
          throw err;
        }
        if (customerRecord.creditStatus && customerRecord.creditStatus !== 'ACTIVE') {
          const err = new Error(`Customer "${customerRecord.customerName}" credit status is ${customerRecord.creditStatus}. Credit sales are blocked.`);
          err.statusCode = 400;
          throw err;
        }
        if (customerRecord.creditLimit !== null && customerRecord.creditLimit !== undefined) {
          const fin = await customerService.computeCustomerFinancials(userId, resolvedCustomerId, t);
          const currentDuePaise = toPaise(fin?.outstandingBalance || 0);
          const creditLimitPaise = toPaise(customerRecord.creditLimit);
          const projectedDuePaise = currentDuePaise + outstandingPaise;
          if (projectedDuePaise > creditLimitPaise) {
            const err = new Error(
              `Credit limit exceeded for "${customerRecord.customerName}". Limit: ₹${fromPaise(creditLimitPaise)}, Current Due: ₹${fromPaise(currentDuePaise)}, Invoice Due: ₹${fromPaise(outstandingPaise)}`
            );
            err.statusCode = 400;
            throw err;
          }
        }
      }

      // 6. Generate Invoice Number using atomic tenant sequence
      const prefix = shouldApplyGst ? (businessProfile?.gstInvoicePrefix || 'GST') : 'TXB';
      const dateStr = new Date().toISOString().slice(2, 10).replace(/-/g, '');
      const [seqResult] = await sequelize.query(`
        INSERT INTO invoice_sequences ("id", "userId", "prefix", "lastNumber", "createdAt", "updatedAt")
        VALUES (gen_random_uuid(), :userId, :prefix, 1, NOW(), NOW())
        ON CONFLICT ("userId", "prefix")
        DO UPDATE SET "lastNumber" = invoice_sequences."lastNumber" + 1, "updatedAt" = NOW()
        RETURNING "lastNumber";
      `, {
        replacements: { userId, prefix },
        transaction: t
      });

      let nextSeq = seqResult[0].lastNumber;
      let invoiceNumber = `${prefix}-${dateStr}-${String(nextSeq).padStart(4, '0')}`;

      while (await Invoice.findOne({ where: { userId, invoiceNumber }, transaction: t })) {
        nextSeq += 1;
        invoiceNumber = `${prefix}-${dateStr}-${String(nextSeq).padStart(4, '0')}`;
        await sequelize.query(`
          UPDATE invoice_sequences 
          SET "lastNumber" = :nextSeq, "updatedAt" = NOW() 
          WHERE "userId" = :userId AND "prefix" = :prefix;
        `, { replacements: { nextSeq, userId, prefix }, transaction: t });
      }

      // 7. Create Invoice with complete tax snapshot & payment breakdown
      const invoice = await Invoice.create({
        userId,
        customerId: resolvedCustomerId,
        invoiceNumber,
        customerName: customerName || customerRecord?.customerName || 'Walk-in Customer',
        customerMobile,
        paymentMode,
        paidAmount: fromPaise(actualPaidPaise),
        outstandingAmount: fromPaise(outstandingPaise),
        paymentStatus,
        dueDate: dueDate || null,
        idempotencyKey: idempotencyKey ? idempotencyKey.trim() : null,
        createdById: createdById || userId,
        discount: Number(discount),
        notes,
        totalQuantity: quantities.size === 1 ? quantities.values().next().value / 100 : null,
        grandTotal: taxCalc.grandTotal,
        isGstInvoice: shouldApplyGst,
        placeOfSupply: taxCalc.placeOfSupply,
        sellerGstinSnapshot: shouldApplyGst ? (businessProfile?.gstin || null) : null,
        buyerGstinSnapshot: buyerGstin || null,
        taxableAmount: taxCalc.taxableAmount,
        cgstAmount: taxCalc.cgstAmount,
        sgstAmount: taxCalc.sgstAmount,
        igstAmount: taxCalc.igstAmount,
        totalTaxAmount: taxCalc.totalTaxAmount,
        taxCalculationSnapshot: taxCalc.taxCalculationSnapshot,
        status: 'ACTIVE'
      }, { transaction: t });

      // 8. Create Invoice Items with line-level tax breakdown and immutable COGS snapshots
      const invoiceItemsToCreate = taxCalc.items.map(it => {
        const itemUnitCost = productCostMap[it.productId] || 0.00;
        return {
          invoiceId: invoice.id,
          productId: it.productId,
          unit: unitsByProduct.get(it.productId),
          quantity: it.quantity,
          unitPrice: it.unitPrice,
          subTotal: it.subTotal,
          unitCost: itemUnitCost,
          totalCost: roundMoney(it.quantity * itemUnitCost),
          hsnCode: it.hsnCode,
          gstRate: it.gstRate,
          taxableAmount: it.taxableAmount,
          cgstRate: it.cgstRate,
          cgstAmount: it.cgstAmount,
          sgstRate: it.sgstRate,
          sgstAmount: it.sgstAmount,
          igstRate: it.igstRate,
          igstAmount: it.igstAmount,
          taxInclusive: it.taxInclusive
        };
      });

      await InvoiceItem.bulkCreate(invoiceItemsToCreate, { transaction: t });

      // 9. If linked to a Customer & initial payment > 0, record CustomerPayment & allocation
      if (resolvedCustomerId && actualPaidPaise > 0) {
        const [paySeqRes] = await sequelize.query(`
          INSERT INTO customer_payment_sequences ("id", "userId", "prefix", "lastNumber", "createdAt", "updatedAt")
          VALUES (gen_random_uuid(), :userId, 'CPAY', 1, NOW(), NOW())
          ON CONFLICT ("userId", "prefix")
          DO UPDATE SET "lastNumber" = customer_payment_sequences."lastNumber" + 1, "updatedAt" = NOW()
          RETURNING "lastNumber";
        `, { replacements: { userId }, transaction: t });

        let nextPaySeq = paySeqRes[0].lastNumber;
        let paymentNumber = `CPAY-${dateStr}-${String(nextPaySeq).padStart(4, '0')}`;
        while (await CustomerPayment.findOne({ where: { userId, paymentNumber }, transaction: t })) {
          nextPaySeq += 1;
          paymentNumber = `CPAY-${dateStr}-${String(nextPaySeq).padStart(4, '0')}`;
        }

        const custPay = await CustomerPayment.create({
          userId,
          customerId: resolvedCustomerId,
          invoiceId: invoice.id,
          paymentNumber,
          paymentDate: invoice.invoiceDate || new Date(),
          amount: fromPaise(actualPaidPaise),
          allocatedAmount: fromPaise(actualPaidPaise),
          unallocatedAmount: 0.00,
          paymentMethod: mapPosPaymentMethod(paymentMode),
          notes: `Payment collected at POS for Invoice #${invoiceNumber}`,
          status: 'COMPLETED',
          createdById: createdById || userId
        }, { transaction: t });

        await CustomerPaymentAllocation.create({
          userId,
          customerPaymentId: custPay.id,
          invoiceId: invoice.id,
          allocatedAmount: fromPaise(actualPaidPaise),
          status: 'ACTIVE'
        }, { transaction: t });

        await Customer.update(
          { lastPaymentDate: invoice.invoiceDate || new Date() },
          { where: { id: resolvedCustomerId, userId }, transaction: t }
        );
      }

      // 10. Update Product Stock and record Stock Movement audit records with cost
      const movementsToCreate = [];
      for (const update of stockUpdates) {
        await update.product.update({ stockQuantity: update.newStock }, { transaction: t });
        movementsToCreate.push({
          userId,
          productId: update.product.id,
          movementType: 'SALE_OUT',
          quantity: update.quantity,
          previousStock: update.previousStock,
          newStock: update.newStock,
          unitCost: update.unitCost,
          totalCost: roundMoney(update.quantity * update.unitCost),
          referenceId: invoice.id,
          referenceType: 'INVOICE',
          reason: `Sale via Invoice #${invoiceNumber}`
        });
      }

      if (movementsToCreate.length > 0) {
        await StockMovement.bulkCreate(movementsToCreate, { transaction: t });
      }

      return invoice;
    });

    // Re-fetch complete invoice with items and customer details
    return await Invoice.findByPk(result.id, {
      include: [
        {
          model: InvoiceItem,
          as: 'items',
          include: [{ model: Product, as: 'product', attributes: ['id', 'productName', 'productCode', 'unit', 'color', 'size', 'hsnCode'] }]
        },
        {
          model: Customer,
          as: 'customer',
          attributes: ['id', 'customerName', 'mobileNumber', 'email', 'address', 'city', 'state', 'gstin', 'creditLimit', 'creditStatus']
        }
      ]
    });
  }

  async getInvoices(userId, page = 1, limit = 10) {
    const offset = (page - 1) * limit;

    const { count, rows } = await Invoice.findAndCountAll({
      where: { userId },
      limit: Number(limit),
      offset: Number(offset),
      order: [['invoiceDate', 'DESC']],
      include: [
        {
          model: InvoiceItem,
          as: 'items',
          include: [{ model: Product, as: 'product', attributes: ['id', 'productName', 'productCode', 'unit', 'hsnCode'] }]
        },
        {
          model: Customer,
          as: 'customer',
          attributes: ['id', 'customerName', 'mobileNumber', 'email']
        }
      ]
    });

    const totalRevenue = await Invoice.sum('grandTotal', {
      where: {
        userId,
        status: 'ACTIVE'
      }
    }) || 0;

    return {
      invoices: rows,
      total: count,
      page: Number(page),
      totalPages: Math.ceil(count / limit) || 1,
      totalRevenue: parseFloat(totalRevenue)
    };
  }

  async getInvoiceById(userId, id) {
    const invoice = await Invoice.findOne({
      where: { id, userId },
      include: [
        {
          model: InvoiceItem,
          as: 'items',
          include: [{ model: Product, as: 'product', attributes: ['id', 'productName', 'productCode', 'unit', 'color', 'size', 'hsnCode'] }]
        },
        {
          model: Customer,
          as: 'customer',
          attributes: ['id', 'customerName', 'mobileNumber', 'email', 'address', 'city', 'state', 'gstin']
        }
      ]
    });

    if (!invoice) {
      const error = new Error('Invoice not found');
      error.statusCode = 404;
      throw error;
    }

    return invoice;
  }

  /**
   * Tax-aware Invoice Cancellation, Credit Note Generation, Stock Reversal & Payment Allocation Release
   */
  async cancelInvoice(userId, id, reason = 'Invoice Cancelled by merchant') {
    const reasonText = (typeof reason === 'object' && reason !== null)
      ? (reason.reason || 'Invoice Cancelled by merchant')
      : (reason || 'Invoice Cancelled by merchant');

    return await sequelize.transaction(async (t) => {
      const invoice = await Invoice.findOne({
        where: { id, userId },
        transaction: t,
        lock: t.LOCK.UPDATE
      });

      if (!invoice) {
        const error = new Error('Invoice not found');
        error.statusCode = 404;
        throw error;
      }

      if (invoice.status === 'CANCELLED') {
        const error = new Error('This invoice is already cancelled');
        error.statusCode = 400;
        throw error;
      }

      const invoiceItems = await InvoiceItem.findAll({
        where: { invoiceId: invoice.id },
        transaction: t
      });

      // 1. Generate atomic Credit Note sequence (e.g. CN-261130-0001)
      const dateStr = new Date().toISOString().slice(2, 10).replace(/-/g, '');
      const [seqResult] = await sequelize.query(`
        INSERT INTO credit_note_sequences ("id", "userId", "prefix", "lastNumber", "createdAt", "updatedAt")
        VALUES (gen_random_uuid(), :userId, 'CN', 1, NOW(), NOW())
        ON CONFLICT ("userId", "prefix")
        DO UPDATE SET "lastNumber" = credit_note_sequences."lastNumber" + 1, "updatedAt" = NOW()
        RETURNING "lastNumber";
      `, { replacements: { userId }, transaction: t });

      const nextSeq = seqResult[0].lastNumber;
      const creditNoteNumber = `CN-${dateStr}-${String(nextSeq).padStart(4, '0')}`;

      // 2. Create Credit Note record
      const creditNote = await CreditNote.create({
        userId,
        invoiceId: invoice.id,
        creditNoteNumber,
        creditNoteDate: new Date(),
        customerId: invoice.customerId,
        customerName: invoice.customerName,
        customerMobile: invoice.customerMobile,
        reason: reasonText,
        taxableAmount: invoice.taxableAmount,
        cgstAmount: invoice.cgstAmount,
        sgstAmount: invoice.sgstAmount,
        igstAmount: invoice.igstAmount,
        totalTaxAmount: invoice.totalTaxAmount,
        grandTotal: invoice.grandTotal,
        status: 'ISSUED'
      }, { transaction: t });

      // 3. Create Credit Note items & reverse product stock
      const creditNoteItems = [];
      const movementsToCreate = [];

      for (const item of invoiceItems) {
        creditNoteItems.push({
          creditNoteId: creditNote.id,
          productId: item.productId,
          quantity: item.quantity,
          unitPrice: item.unitPrice,
          hsnCode: item.hsnCode,
          gstRate: item.gstRate,
          taxableAmount: item.taxableAmount,
          cgstAmount: item.cgstAmount,
          sgstAmount: item.sgstAmount,
          igstAmount: item.igstAmount,
          totalAmount: item.subTotal
        });

        const product = await Product.findOne({ where: { id: item.productId, userId }, transaction: t, lock: t.LOCK.UPDATE });
        if (product && product.itemType !== 'Service') {
          const previousStock = parseFloat(product.stockQuantity);
          const newStock = Number((previousStock + parseFloat(item.quantity)).toFixed(2));
          await product.update({ stockQuantity: newStock }, { transaction: t });

          const itemUnitCost = parseFloat(item.unitCost || product.averageCost || product.purchasePrice || 0);
          movementsToCreate.push({
            userId,
            productId: product.id,
            movementType: 'CUSTOMER_RETURN',
            quantity: item.quantity,
            previousStock,
            newStock,
            unitCost: itemUnitCost,
            totalCost: roundMoney(parseFloat(item.quantity) * itemUnitCost),
            referenceId: creditNote.id,
            referenceType: 'CREDIT_NOTE',
            reason: `Stock returned via Credit Note #${creditNoteNumber} (Cancelled Invoice #${invoice.invoiceNumber})`
          });
        }
      }

      await CreditNoteItem.bulkCreate(creditNoteItems, { transaction: t });
      if (movementsToCreate.length > 0) {
        await StockMovement.bulkCreate(movementsToCreate, { transaction: t });
      }

      // 4. Release any active CustomerPaymentAllocations into unallocated advance credit
      const activeAllocations = await CustomerPaymentAllocation.findAll({
        where: { userId, invoiceId: invoice.id, status: 'ACTIVE' },
        transaction: t,
        lock: t.LOCK.UPDATE
      });

      for (const alloc of activeAllocations) {
        await alloc.update({ status: 'REVERSED' }, { transaction: t });
        const custPay = await CustomerPayment.findOne({
          where: { id: alloc.customerPaymentId, userId },
          transaction: t,
          lock: t.LOCK.UPDATE
        });
        if (custPay && custPay.status === 'COMPLETED') {
          const allocPaise = toPaise(alloc.allocatedAmount);
          const newAllocated = fromPaise(Math.max(0, toPaise(custPay.allocatedAmount) - allocPaise));
          const newUnallocated = fromPaise(toPaise(custPay.unallocatedAmount) + allocPaise);
          await custPay.update({
            allocatedAmount: newAllocated,
            unallocatedAmount: newUnallocated
          }, { transaction: t });
        }
      }

      // 5. Mark Invoice as CANCELLED & zero out outstanding
      invoice.status = 'CANCELLED';
      invoice.paymentStatus = 'CANCELLED';
      invoice.paidAmount = 0.00;
      invoice.outstandingAmount = 0.00;
      invoice.notes = invoice.notes ? `${invoice.notes} | CANCELLED: ${reasonText}` : `CANCELLED: ${reasonText}`;
      await invoice.save({ transaction: t });

      return {
        invoice,
        creditNote
      };
    });
  }
}

export default new BillingService();
