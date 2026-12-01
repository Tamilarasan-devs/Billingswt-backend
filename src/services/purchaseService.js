import {
  sequelize, Purchase, PurchaseItem, Product, StockMovement,
  Supplier, SupplierPayment, SupplierPaymentAllocation
} from '../models/index.js';
import { Op } from 'sequelize';
import { toPaise, fromPaise, roundMoney } from '../utils/money.js';

class PurchaseService {
  async createPurchase(userId, data, createdById = null) {
    const {
      supplierId = null,
      supplierName = 'General Supplier',
      supplierInvoiceNumber = null,
      purchaseDate = new Date(),
      dueDate = null,
      discount = 0,
      taxAmount = 0,
      paidAmount,
      paymentStatus = 'PAID',
      paymentMethod = 'Cash',
      transactionReference = '',
      idempotencyKey = null,
      notes = '',
      items
    } = data;

    const result = await sequelize.transaction(async (t) => {
      // 0. Idempotency protection to avoid duplicate purchases & double stock/balance updates on retries
      if (idempotencyKey && idempotencyKey.trim()) {
        const existingPurchase = await Purchase.findOne({
          where: { userId, idempotencyKey: idempotencyKey.trim() },
          transaction: t
        });
        if (existingPurchase) {
          return existingPurchase;
        }
      }

      // Resolve supplier if supplierId is provided
      let resolvedSupplierId = supplierId || null;
      let resolvedSupplierName = supplierName || 'General Supplier';

      if (resolvedSupplierId) {
        const supplier = await Supplier.findOne({
          where: { id: resolvedSupplierId, userId },
          transaction: t,
          lock: t.LOCK.UPDATE
        });
        if (!supplier) {
          const err = new Error('Selected supplier not found');
          err.statusCode = 404;
          throw err;
        }
        resolvedSupplierName = supplier.businessName
          ? `${supplier.supplierName} (${supplier.businessName})`
          : supplier.supplierName;
      }

      let subtotalPaise = 0;
      const purchaseItemsToCreate = [];
      const stockUpdates = [];

      // 1. Process items and validate products
      for (const item of items) {
        const product = await Product.findOne({
          where: { id: item.productId, userId },
          transaction: t,
          lock: t.LOCK.UPDATE
        });
        if (!product) {
          const err = new Error(`Product with ID ${item.productId} not found`);
          err.statusCode = 404;
          throw err;
        }

        const itemPurchasePrice = parseFloat(item.purchasePrice !== undefined ? item.purchasePrice : (item.purchaseUnitCost || 0));
        const qtyNum = Number(item.quantity);
        const lineTotalPaise = Math.round(qtyNum * toPaise(itemPurchasePrice));
        const lineTotal = fromPaise(lineTotalPaise);
        subtotalPaise += lineTotalPaise;

        purchaseItemsToCreate.push({
          productId: product.id,
          quantity: qtyNum,
          purchasePrice: itemPurchasePrice,
          totalAmount: lineTotal
        });

        // Track stock increment
        const previousStock = parseFloat(product.stockQuantity || 0);
        const newStock = Number((previousStock + qtyNum).toFixed(2));
        stockUpdates.push({
          product,
          previousStock,
          newStock,
          quantity: qtyNum,
          purchasePrice: itemPurchasePrice
        });
      }

      const discountPaise = toPaise(discount);
      const taxPaise = toPaise(taxAmount);
      const totalPaise = Math.max(0, subtotalPaise - discountPaise + taxPaise);
      const totalAmount = fromPaise(totalPaise);

      // Authoritative calculation of paidAmount, outstandingAmount, and paymentStatus
      let actualPaidPaise;
      if (paidAmount !== undefined && paidAmount !== null) {
        actualPaidPaise = toPaise(paidAmount);
        if (actualPaidPaise < 0) {
          const err = new Error('Paid amount cannot be negative');
          err.statusCode = 400;
          throw err;
        }
        if (actualPaidPaise > totalPaise) {
          const err = new Error('Initial paid amount cannot exceed purchase total amount');
          err.statusCode = 400;
          throw err;
        }
      } else if (paymentStatus === 'PENDING' || paymentStatus === 'UNPAID') {
        actualPaidPaise = 0;
      } else {
        actualPaidPaise = totalPaise;
      }

      const outstandingPaise = Math.max(0, totalPaise - actualPaidPaise);
      let resolvedPaymentStatus = 'UNPAID';
      if (outstandingPaise === 0) {
        resolvedPaymentStatus = 'PAID';
      } else if (actualPaidPaise > 0) {
        resolvedPaymentStatus = 'PARTIALLY_PAID';
      }

      // 2. Generate atomic purchase number per tenant (e.g. PUR-261130-0001)
      const dateStr = new Date(purchaseDate).toISOString().slice(2, 10).replace(/-/g, '');
      const [seqResult] = await sequelize.query(`
        INSERT INTO purchase_sequences ("id", "userId", "prefix", "lastNumber", "createdAt", "updatedAt")
        VALUES (gen_random_uuid(), :userId, 'PUR', 1, NOW(), NOW())
        ON CONFLICT ("userId", "prefix")
        DO UPDATE SET "lastNumber" = purchase_sequences."lastNumber" + 1, "updatedAt" = NOW()
        RETURNING "lastNumber";
      `, { replacements: { userId }, transaction: t });

      let nextSeq = seqResult[0].lastNumber;
      let purchaseNumber = `PUR-${dateStr}-${String(nextSeq).padStart(4, '0')}`;

      while (await Purchase.findOne({ where: { userId, purchaseNumber }, transaction: t })) {
        nextSeq += 1;
        purchaseNumber = `PUR-${dateStr}-${String(nextSeq).padStart(4, '0')}`;
        await sequelize.query(`
          UPDATE purchase_sequences 
          SET "lastNumber" = :nextSeq, "updatedAt" = NOW() 
          WHERE "userId" = :userId AND "prefix" = 'PUR';
        `, { replacements: { nextSeq, userId }, transaction: t });
      }

      // 3. Create Purchase record
      const purchase = await Purchase.create({
        userId,
        supplierId: resolvedSupplierId,
        supplierName: resolvedSupplierName,
        supplierInvoiceNumber: supplierInvoiceNumber ? supplierInvoiceNumber.trim() : null,
        purchaseNumber,
        purchaseDate,
        dueDate: dueDate || null,
        subtotal: fromPaise(subtotalPaise),
        discount: fromPaise(discountPaise),
        taxAmount: fromPaise(taxPaise),
        totalAmount,
        paidAmount: fromPaise(actualPaidPaise),
        outstandingAmount: fromPaise(outstandingPaise),
        paymentStatus: resolvedPaymentStatus,
        paymentMethod,
        idempotencyKey: idempotencyKey ? idempotencyKey.trim() : null,
        createdById: createdById || userId,
        notes
      }, { transaction: t });

      // 4. Create Purchase Items
      const itemsWithPurchaseId = purchaseItemsToCreate.map(it => ({
        ...it,
        purchaseId: purchase.id
      }));
      await PurchaseItem.bulkCreate(itemsWithPurchaseId, { transaction: t });

      // 5. If linked to a Supplier & initial payment > 0, record SupplierPayment + allocation atomically
      if (resolvedSupplierId && actualPaidPaise > 0) {
        const [paySeqRes] = await sequelize.query(`
          INSERT INTO supplier_payment_sequences ("id", "userId", "prefix", "lastNumber", "createdAt", "updatedAt")
          VALUES (gen_random_uuid(), :userId, 'SPAY', 1, NOW(), NOW())
          ON CONFLICT ("userId", "prefix")
          DO UPDATE SET "lastNumber" = supplier_payment_sequences."lastNumber" + 1, "updatedAt" = NOW()
          RETURNING "lastNumber";
        `, { replacements: { userId }, transaction: t });

        let nextPaySeq = paySeqRes[0].lastNumber;
        let paymentNumber = `SPAY-${dateStr}-${String(nextPaySeq).padStart(4, '0')}`;
        while (await SupplierPayment.findOne({ where: { userId, paymentNumber }, transaction: t })) {
          nextPaySeq += 1;
          paymentNumber = `SPAY-${dateStr}-${String(nextPaySeq).padStart(4, '0')}`;
        }

        const validMethod = ['Cash', 'UPI', 'Bank Transfer', 'Card', 'Cheque', 'Other'].includes(paymentMethod)
          ? paymentMethod
          : 'Other';

        const supPayment = await SupplierPayment.create({
          userId,
          supplierId: resolvedSupplierId,
          purchaseId: purchase.id,
          paymentNumber,
          paymentDate: purchaseDate,
          amount: fromPaise(actualPaidPaise),
          allocatedAmount: fromPaise(actualPaidPaise),
          unallocatedAmount: 0.00,
          paymentMethod: validMethod,
          transactionReference: transactionReference || null,
          notes: `Payment during Purchase #${purchaseNumber}`,
          status: 'COMPLETED',
          createdById: createdById || userId
        }, { transaction: t });

        await SupplierPaymentAllocation.create({
          userId,
          supplierPaymentId: supPayment.id,
          purchaseId: purchase.id,
          allocatedAmount: fromPaise(actualPaidPaise),
          status: 'ACTIVE'
        }, { transaction: t });
      }

      // 6. Increase Product Stock, compute Weighted Average Cost (WAC) and log Stock Movement
      const movementsToCreate = [];
      for (const update of stockUpdates) {
        const currentStock = parseFloat(update.previousStock || 0);
        const purchasedQty = parseFloat(update.quantity || 0);
        const purchaseUnitCost = parseFloat(update.purchasePrice || 0);
        const existingAvgCost = parseFloat(update.product.averageCost || update.product.purchasePrice || 0);

        let newAverageCost = purchaseUnitCost;
        if (currentStock > 0 && existingAvgCost > 0) {
          const totalInventoryValue = (currentStock * existingAvgCost) + (purchasedQty * purchaseUnitCost);
          const totalStockQty = currentStock + purchasedQty;
          newAverageCost = totalStockQty > 0 ? Number((totalInventoryValue / totalStockQty).toFixed(2)) : purchaseUnitCost;
        } else {
          newAverageCost = purchaseUnitCost;
        }

        await update.product.update({
          stockQuantity: update.newStock,
          purchasePrice: purchaseUnitCost,
          averageCost: newAverageCost
        }, { transaction: t });

        movementsToCreate.push({
          userId,
          productId: update.product.id,
          movementType: 'PURCHASE_IN',
          quantity: update.quantity,
          previousStock: update.previousStock,
          newStock: update.newStock,
          unitCost: purchaseUnitCost,
          totalCost: roundMoney(update.quantity * purchaseUnitCost),
          referenceId: purchase.id,
          referenceType: 'PURCHASE',
          reason: `Stock-in from Purchase #${purchaseNumber} (${resolvedSupplierName})`
        });
      }

      if (movementsToCreate.length > 0) {
        await StockMovement.bulkCreate(movementsToCreate, { transaction: t });
      }

      return purchase;
    });

    return await Purchase.findByPk(result.id, {
      include: [
        {
          model: Supplier,
          as: 'supplier',
          attributes: ['id', 'supplierName', 'businessName', 'mobileNumber', 'gstin']
        },
        {
          model: PurchaseItem,
          as: 'items',
          include: [{ model: Product, as: 'product', attributes: ['id', 'productName', 'productCode', 'unit'] }]
        }
      ]
    });
  }

  async getPurchases(userId, page = 1, limit = 10, search = '', startDate = null, endDate = null, paymentStatus = '') {
    const offset = (page - 1) * limit;

    const whereClause = { userId };

    if (search) {
      whereClause[Op.or] = [
        { purchaseNumber: { [Op.iLike]: `%${search}%` } },
        { supplierName: { [Op.iLike]: `%${search}%` } },
        { supplierInvoiceNumber: { [Op.iLike]: `%${search}%` } }
      ];
    }

    if (paymentStatus) {
      whereClause.paymentStatus = paymentStatus;
    }

    if (startDate && endDate) {
      whereClause.purchaseDate = {
        [Op.between]: [new Date(startDate), new Date(new Date(endDate).setHours(23, 59, 59, 999))]
      };
    } else if (startDate) {
      whereClause.purchaseDate = { [Op.gte]: new Date(startDate) };
    } else if (endDate) {
      whereClause.purchaseDate = { [Op.lte]: new Date(new Date(endDate).setHours(23, 59, 59, 999)) };
    }

    const { count, rows } = await Purchase.findAndCountAll({
      where: whereClause,
      limit: Number(limit),
      offset: Number(offset),
      order: [['purchaseDate', 'DESC'], ['createdAt', 'DESC']],
      include: [
        {
          model: Supplier,
          as: 'supplier',
          attributes: ['id', 'supplierName', 'businessName', 'mobileNumber']
        },
        {
          model: PurchaseItem,
          as: 'items',
          include: [{ model: Product, as: 'product', attributes: ['id', 'productName', 'productCode', 'unit'] }]
        }
      ]
    });

    const totalSpent = await Purchase.sum('totalAmount', {
      where: {
        userId,
        paymentStatus: { [Op.ne]: 'CANCELLED' }
      }
    }) || 0;

    return {
      purchases: rows,
      total: count,
      page: Number(page),
      totalPages: Math.ceil(count / limit) || 1,
      totalSpent: parseFloat(totalSpent)
    };
  }

  async getPurchaseById(userId, id) {
    const purchase = await Purchase.findOne({
      where: { id, userId },
      include: [
        {
          model: Supplier,
          as: 'supplier',
          attributes: ['id', 'supplierName', 'businessName', 'mobileNumber', 'gstin', 'address']
        },
        {
          model: PurchaseItem,
          as: 'items',
          include: [{ model: Product, as: 'product', attributes: ['id', 'productName', 'productCode', 'unit', 'color', 'size'] }]
        },
        {
          model: SupplierPaymentAllocation,
          as: 'paymentAllocations',
          where: { status: 'ACTIVE' },
          required: false,
          include: [{ model: SupplierPayment, as: 'payment', attributes: ['id', 'paymentNumber', 'paymentDate', 'amount', 'paymentMethod'] }]
        }
      ]
    });

    if (!purchase) {
      const error = new Error('Purchase entry not found');
      error.statusCode = 404;
      throw error;
    }

    return purchase;
  }

  async cancelPurchase(userId, id, reason = 'Cancelled by merchant') {
    return await sequelize.transaction(async (t) => {
      const purchase = await Purchase.findOne({
        where: { id, userId },
        transaction: t,
        lock: t.LOCK.UPDATE
      });

      if (!purchase) {
        const error = new Error('Purchase not found');
        error.statusCode = 404;
        throw error;
      }

      if (purchase.paymentStatus === 'CANCELLED') {
        const error = new Error('This purchase entry has already been cancelled.');
        error.statusCode = 400;
        throw error;
      }

      const purchaseItems = await PurchaseItem.findAll({
        where: { purchaseId: purchase.id },
        transaction: t
      });

      // Reconcile and reverse stock
      for (const item of purchaseItems) {
        const product = await Product.findOne({ where: { id: item.productId, userId }, transaction: t, lock: t.LOCK.UPDATE });
        if (product) {
          const previousStock = parseFloat(product.stockQuantity || 0);
          const newStock = Number((previousStock - parseFloat(item.quantity)).toFixed(2));

          if (newStock < 0) {
            throw new Error(`Cannot cancel purchase: Stock for ${product.productName} would become negative (${newStock}). Units may have already been sold.`);
          }

          await product.update({ stockQuantity: newStock }, { transaction: t });

          const unitCost = parseFloat(item.purchasePrice || product.averageCost || product.purchasePrice || 0);
          await StockMovement.create({
            userId,
            productId: product.id,
            movementType: 'PURCHASE_RETURN',
            quantity: item.quantity,
            previousStock,
            newStock,
            unitCost,
            totalCost: roundMoney(item.quantity * unitCost),
            referenceId: purchase.id,
            referenceType: 'PURCHASE',
            reason: `Reversal: Cancelled Purchase #${purchase.purchaseNumber}. Reason: ${reason}`
          }, { transaction: t });
        }
      }

      // Release any active SupplierPaymentAllocations back into unallocated supplier advance
      const activeAllocations = await SupplierPaymentAllocation.findAll({
        where: { userId, purchaseId: purchase.id, status: 'ACTIVE' },
        transaction: t,
        lock: t.LOCK.UPDATE
      });

      for (const alloc of activeAllocations) {
        await alloc.update({ status: 'REVERSED' }, { transaction: t });
        const supPay = await SupplierPayment.findOne({
          where: { id: alloc.supplierPaymentId, userId },
          transaction: t,
          lock: t.LOCK.UPDATE
        });
        if (supPay && supPay.status === 'COMPLETED') {
          const allocPaise = toPaise(alloc.allocatedAmount);
          const newAllocated = fromPaise(Math.max(0, toPaise(supPay.allocatedAmount) - allocPaise));
          const newUnallocated = fromPaise(toPaise(supPay.unallocatedAmount) + allocPaise);
          await supPay.update({
            allocatedAmount: newAllocated,
            unallocatedAmount: newUnallocated
          }, { transaction: t });
        }
      }

      purchase.paymentStatus = 'CANCELLED';
      purchase.paidAmount = 0.00;
      purchase.outstandingAmount = 0.00;
      purchase.notes = purchase.notes ? `${purchase.notes} | CANCELLED: ${reason}` : `CANCELLED: ${reason}`;
      await purchase.save({ transaction: t });

      return purchase;
    });
  }
}

export default new PurchaseService();
