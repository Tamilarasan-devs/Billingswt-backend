import { sequelize, Product, StockMovement, StockAdjustment, StockAdjustmentSequence, InventoryAlert } from '../models/index.js';
import { Op } from 'sequelize';

class StockService {
  /**
   * Universal Stock Adjustment
   * Supports both Phase 4 adjustment types ('INCREASE', 'DECREASE', 'DAMAGE', 'LOST', 'EXPIRED', 'OPENING_CORRECTION')
   * and legacy Phase 2 movement types ('MANUAL_IN', 'MANUAL_OUT', 'DAMAGE').
   */
  async adjustStock(userId, { productId, movementType, adjustmentType, quantity, reason, notes, createdById, idempotencyKey }) {
    // Map adjustment type to standard values
    let adjType = (adjustmentType || '').toUpperCase();
    if (!adjType && movementType) {
      if (movementType === 'MANUAL_IN') adjType = 'INCREASE';
      else if (movementType === 'MANUAL_OUT') adjType = 'DECREASE';
      else if (movementType === 'DAMAGE') adjType = 'DAMAGE';
    }

    const validAdjustmentTypes = ['INCREASE', 'DECREASE', 'DAMAGE', 'LOST', 'EXPIRED', 'OPENING_CORRECTION'];
    if (!validAdjustmentTypes.includes(adjType)) {
      const error = new Error(`Invalid adjustment type. Allowed: ${validAdjustmentTypes.join(', ')}`);
      error.statusCode = 400;
      throw error;
    }

    const qty = parseFloat(quantity);
    if (isNaN(qty) || qty <= 0) {
      const error = new Error('Adjustment quantity must be a positive number');
      error.statusCode = 400;
      throw error;
    }

    return await sequelize.transaction(async (t) => {
      // 1. Fetch product with pessimistic write lock
      const product = await Product.findOne({
        where: { id: productId, userId },
        transaction: t,
        lock: t.LOCK.UPDATE
      });

      if (!product) {
        const error = new Error('Product not found');
        error.statusCode = 404;
        throw error;
      }

      const previousStock = parseFloat(product.stockQuantity || 0);
      let newStock = previousStock;

      const isIncrease = ['INCREASE', 'OPENING_CORRECTION'].includes(adjType);
      if (isIncrease) {
        newStock = Number((previousStock + qty).toFixed(2));
      } else {
        newStock = Number((previousStock - qty).toFixed(2));
        if (newStock < 0) {
          const error = new Error(`Insufficient stock. Current stock is ${previousStock}, cannot deduct ${qty}`);
          error.statusCode = 400;
          throw error;
        }
      }

      const unitCost = parseFloat(product.averageCost || product.purchasePrice || 0);
      const totalCost = Number((qty * unitCost).toFixed(2));

      // 2. Generate atomic adjustment sequence (ADJ-YYMMDD-XXXX)
      const dateStr = new Date().toISOString().slice(2, 10).replace(/-/g, '');
      const [seqResult] = await sequelize.query(`
        INSERT INTO stock_adjustment_sequences ("id", "userId", "prefix", "lastNumber", "createdAt", "updatedAt")
        VALUES (gen_random_uuid(), :userId, 'ADJ', 1, NOW(), NOW())
        ON CONFLICT ("userId", "prefix")
        DO UPDATE SET "lastNumber" = stock_adjustment_sequences."lastNumber" + 1, "updatedAt" = NOW()
        RETURNING "lastNumber";
      `, { replacements: { userId }, transaction: t });

      let nextSeq = seqResult[0].lastNumber;
      const adjustmentNumber = `ADJ-${dateStr}-${String(nextSeq).padStart(4, '0')}`;

      // 3. Create StockAdjustment record
      const adjustment = await StockAdjustment.create({
        userId,
        adjustmentNumber,
        adjustmentDate: new Date(),
        adjustmentType: adjType,
        productId,
        quantity: qty,
        previousStock,
        newStock,
        unitCost,
        totalCost,
        reason: reason || `Stock adjustment: ${adjType}`,
        notes: notes || null,
        createdById: createdById || null
      }, { transaction: t });

      // 4. Map to StockMovement type for the unified audit ledger
      let auditMovementType = 'ADJUSTMENT';
      if (adjType === 'INCREASE') auditMovementType = 'MANUAL_IN';
      else if (adjType === 'DECREASE') auditMovementType = 'MANUAL_OUT';
      else if (adjType === 'DAMAGE') auditMovementType = 'DAMAGE';
      else if (adjType === 'LOST') auditMovementType = 'LOST';
      else if (adjType === 'EXPIRED') auditMovementType = 'EXPIRED';
      else if (adjType === 'OPENING_CORRECTION') auditMovementType = 'OPENING_STOCK';

      const movement = await StockMovement.create({
        userId,
        productId,
        movementType: auditMovementType,
        quantity: qty,
        previousStock,
        newStock,
        unitCost,
        totalCost,
        referenceId: adjustment.id,
        referenceType: 'STOCK_ADJUSTMENT',
        reason: reason || `Adjustment #${adjustmentNumber} (${adjType})`,
        notes: notes || null,
        createdById: createdById || null
      }, { transaction: t });

      // 5. Update Product stock
      await product.update({ stockQuantity: newStock }, { transaction: t });

      // 6. Manage Inventory Alert sync if stock triggers thresholds
      const minStock = parseFloat(product.minimumStockLevel || 5);
      if (newStock <= 0) {
        await InventoryAlert.upsert({
          userId,
          productId: product.id,
          alertType: 'OUT_OF_STOCK',
          currentStock: newStock,
          threshold: 0,
          isDismissed: false,
          lastTriggeredAt: new Date()
        }, { transaction: t });
      } else if (newStock <= minStock) {
        await InventoryAlert.upsert({
          userId,
          productId: product.id,
          alertType: 'LOW_STOCK',
          currentStock: newStock,
          threshold: minStock,
          isDismissed: false,
          lastTriggeredAt: new Date()
        }, { transaction: t });
      }

      return {
        product: {
          id: product.id,
          productName: product.productName,
          productCode: product.productCode,
          sku: product.sku || product.productCode,
          unit: product.unit,
          previousStock,
          newStock,
          averageCost: unitCost
        },
        adjustment,
        movement
      };
    });
  }

  /**
   * Query Stock Adjustments History
   */
  async getStockAdjustments(userId, { productId, adjustmentType, page = 1, limit = 20, startDate, endDate }) {
    const offset = (Number(page) - 1) * Number(limit);
    const where = { userId };

    if (productId) where.productId = productId;
    if (adjustmentType) where.adjustmentType = adjustmentType.toUpperCase();

    if (startDate && endDate) {
      where.adjustmentDate = {
        [Op.between]: [new Date(startDate), new Date(new Date(endDate).setHours(23, 59, 59, 999))]
      };
    } else if (startDate) {
      where.adjustmentDate = { [Op.gte]: new Date(startDate) };
    } else if (endDate) {
      where.adjustmentDate = { [Op.lte]: new Date(new Date(endDate).setHours(23, 59, 59, 999)) };
    }

    const { count, rows } = await StockAdjustment.findAndCountAll({
      where,
      limit: Number(limit),
      offset: Number(offset),
      order: [['adjustmentDate', 'DESC']],
      include: [
        {
          model: Product,
          as: 'product',
          attributes: ['id', 'productName', 'productCode', 'sku', 'unit', 'sellingPrice', 'purchasePrice', 'averageCost']
        }
      ]
    });

    return {
      adjustments: rows,
      total: count,
      page: Number(page),
      totalPages: Math.ceil(count / Number(limit))
    };
  }

  /**
   * Unified Stock Movement Ledger
   */
  async getStockMovements(userId, { productId, movementType, page = 1, limit = 20, startDate, endDate }) {
    const offset = (Number(page) - 1) * Number(limit);
    const where = { userId };

    if (productId) where.productId = productId;
    if (movementType) where.movementType = movementType;

    if (startDate && endDate) {
      where.createdAt = {
        [Op.between]: [new Date(startDate), new Date(new Date(endDate).setHours(23, 59, 59, 999))]
      };
    } else if (startDate) {
      where.createdAt = { [Op.gte]: new Date(startDate) };
    } else if (endDate) {
      where.createdAt = { [Op.lte]: new Date(new Date(endDate).setHours(23, 59, 59, 999)) };
    }

    const { count, rows } = await StockMovement.findAndCountAll({
      where,
      limit: Number(limit),
      offset: Number(offset),
      order: [['createdAt', 'DESC']],
      include: [
        {
          model: Product,
          as: 'product',
          attributes: ['id', 'productName', 'productCode', 'sku', 'unit', 'sellingPrice', 'purchasePrice', 'averageCost']
        }
      ]
    });

    return {
      movements: rows,
      total: count,
      page: Number(page),
      totalPages: Math.ceil(count / Number(limit))
    };
  }

  /**
   * Inventory Summary & Valuation KPI Aggregates
   */
  async getStockSummary(userId) {
    const [summary] = await sequelize.query(`
      SELECT 
        COUNT(id) AS "totalProducts",
        COALESCE(SUM("stockQuantity"), 0) AS "totalStockUnits",
        COALESCE(SUM("stockQuantity" * COALESCE("averageCost", "purchasePrice", 0)), 0) AS "stockValueAtAverageCost",
        COALESCE(SUM("stockQuantity" * "purchasePrice"), 0) AS "stockValueAtPurchase",
        COALESCE(SUM("stockQuantity" * "sellingPrice"), 0) AS "stockValueAtSelling",
        COUNT(CASE WHEN "stockQuantity" <= 0 THEN 1 END) AS "outOfStockCount",
        COUNT(CASE WHEN "stockQuantity" > 0 AND "stockQuantity" <= COALESCE("minimumStockLevel", 5.00) THEN 1 END) AS "lowStockCount"
      FROM products
      WHERE "userId" = :userId;
    `, {
      replacements: { userId },
      type: sequelize.QueryTypes.SELECT
    });

    return {
      totalProducts: parseInt(summary.totalProducts || 0, 10),
      totalStockUnits: parseFloat(summary.totalStockUnits || 0),
      stockValueAtAverageCost: parseFloat(summary.stockValueAtAverageCost || 0),
      stockValueAtPurchase: parseFloat(summary.stockValueAtPurchase || 0),
      stockValueAtSelling: parseFloat(summary.stockValueAtSelling || 0),
      outOfStockCount: parseInt(summary.outOfStockCount || 0, 10),
      lowStockCount: parseInt(summary.lowStockCount || 0, 10)
    };
  }

  /**
   * Active Inventory Alerts (Low Stock & Out of Stock)
   */
  async getInventoryAlerts(userId, { page = 1, limit = 20, includeDismissed = false } = {}) {
    const offset = (Number(page) - 1) * Number(limit);

    // Sync any current low stock products into inventory_alerts
    const lowStockProducts = await sequelize.query(`
      SELECT 
        id AS "productId",
        "stockQuantity",
        COALESCE("minimumStockLevel", 5.00) AS "minimumStockLevel",
        CASE 
          WHEN "stockQuantity" <= 0 THEN 'OUT_OF_STOCK'
          ELSE 'LOW_STOCK'
        END AS "alertType"
      FROM products
      WHERE "userId" = :userId
        AND "stockQuantity" <= COALESCE("minimumStockLevel", 5.00);
    `, {
      replacements: { userId },
      type: sequelize.QueryTypes.SELECT
    });

    for (const p of lowStockProducts) {
      const existing = await InventoryAlert.findOne({ where: { userId, productId: p.productId } });
      if (!existing) {
        await InventoryAlert.create({
          userId,
          productId: p.productId,
          alertType: p.alertType,
          currentStock: p.stockQuantity,
          threshold: p.alertType === 'OUT_OF_STOCK' ? 0 : p.minimumStockLevel,
          isDismissed: false,
          lastTriggeredAt: new Date()
        });
      } else {
        await existing.update({
          alertType: p.alertType,
          currentStock: p.stockQuantity,
          threshold: p.alertType === 'OUT_OF_STOCK' ? 0 : p.minimumStockLevel,
          lastTriggeredAt: new Date()
        });
      }
    }

    const where = { userId };
    if (!includeDismissed) {
      where.isDismissed = false;
    }

    const { count: total, rows: alerts } = await InventoryAlert.findAndCountAll({
      where,
      include: [
        {
          model: Product,
          as: 'product',
          attributes: ['id', 'productName', 'productCode', 'sku', 'unit', 'stockQuantity', 'minimumStockLevel', 'reorderQuantity', 'averageCost', 'sellingPrice']
        }
      ],
      order: [['lastTriggeredAt', 'DESC']],
      limit: Number(limit),
      offset
    });

    return {
      alerts,
      total,
      page: Number(page),
      totalPages: Math.ceil(total / Number(limit))
    };
  }

  async dismissAlert(userId, alertId) {
    const alert = await InventoryAlert.findOne({ where: { id: alertId, userId } });
    if (!alert) {
      const error = new Error('Alert not found');
      error.statusCode = 404;
      throw error;
    }
    alert.isDismissed = true;
    await alert.save();
    return alert;
  }
}

export default new StockService();
