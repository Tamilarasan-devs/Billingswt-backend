import { sequelize, Invoice, InvoiceItem, Product, Customer, CreditNote, CreditNoteItem } from '../models/index.js';
import { Op } from 'sequelize';

class ReportService {
  async getDailySalesReport(userId, { date, startDate, endDate }) {
    let start, end;

    if (startDate && endDate) {
      start = new Date(startDate);
      start.setHours(0, 0, 0, 0);
      end = new Date(endDate);
      end.setHours(23, 59, 59, 999);
    } else {
      const targetDate = date ? new Date(date) : new Date();
      start = new Date(targetDate);
      start.setHours(0, 0, 0, 0);
      end = new Date(targetDate);
      end.setHours(23, 59, 59, 999);
    }

    // 1. Overall Summary (Active invoices only)
    const [summary] = await sequelize.query(`
      SELECT 
        COUNT(id) AS "totalInvoices",
        COALESCE(SUM("grandTotal"), 0) AS "totalSales",
        COALESCE(SUM("grandTotal" + COALESCE("discount", 0)), 0) AS "totalSubtotal",
        COALESCE(SUM("discount"), 0) AS "totalDiscount",
        COALESCE(AVG("grandTotal"), 0) AS "averageInvoiceValue"
      FROM invoices
      WHERE "userId" = :userId
        AND "status" = 'ACTIVE'
        AND "invoiceDate" BETWEEN :start AND :end;
    `, {
      replacements: { userId, start, end },
      type: sequelize.QueryTypes.SELECT
    });

    // 2. Payment Mode Breakdown
    const paymentBreakdown = await sequelize.query(`
      SELECT 
        COALESCE("paymentMode", 'Cash') AS "paymentMode",
        COUNT(id) AS "count",
        COALESCE(SUM("grandTotal"), 0) AS "total"
      FROM invoices
      WHERE "userId" = :userId
        AND "status" = 'ACTIVE'
        AND "invoiceDate" BETWEEN :start AND :end
      GROUP BY "paymentMode"
      ORDER BY "total" DESC;
    `, {
      replacements: { userId, start, end },
      type: sequelize.QueryTypes.SELECT
    });

    // 3. Top Products Sold during this period
    const topProducts = await sequelize.query(`
      SELECT 
        p.id AS "productId",
        p."productName",
        p."productCode",
        COALESCE(ii.unit, NULLIF(p.unit, ''), 'Pcs') AS unit,
        COALESCE(SUM(ii.quantity), 0) AS "totalQuantitySold",
        COALESCE(SUM(ii."subTotal"), 0) AS "totalRevenue"
      FROM invoice_items ii
      JOIN invoices inv ON ii."invoiceId" = inv.id
      JOIN products p ON ii."productId" = p.id
      WHERE inv."userId" = :userId
        AND inv."status" = 'ACTIVE'
        AND inv."invoiceDate" BETWEEN :start AND :end
      GROUP BY p.id, p."productName", p."productCode", COALESCE(ii.unit, NULLIF(p.unit, ''), 'Pcs')
      ORDER BY "totalRevenue" DESC
      LIMIT 15;
    `, {
      replacements: { userId, start, end },
      type: sequelize.QueryTypes.SELECT
    });

    // 4. Invoices List for the period
    const invoices = await Invoice.findAll({
      where: {
        userId,
        invoiceDate: {
          [Op.between]: [start, end]
        }
      },
      order: [['invoiceDate', 'DESC']],
      attributes: [
        'id', 'invoiceNumber', 'customerId', 'customerName', 'customerMobile', 
        'paymentMode', 'discount', 'totalQuantity', 'grandTotal', 'status',
        'isGstInvoice', 'taxableAmount', 'totalTaxAmount', 'invoiceDate'
      ],
      include: [
        {
          model: InvoiceItem,
          as: 'items',
          attributes: ['id', 'quantity', 'unit', 'unitPrice', 'subTotal', 'hsnCode', 'gstRate'],
          include: [{ model: Product, as: 'product', attributes: ['id', 'productName', 'productCode', 'unit'] }]
        }
      ]
    });

    const totals = new Map();
    for (const invoice of invoices) {
      if (invoice.status !== 'ACTIVE') continue;
      for (const item of invoice.items) {
        const unit = item.unit || item.product?.unit || 'Pcs';
        totals.set(unit, (totals.get(unit) || 0) + Math.round(Number(item.quantity) * 100));
      }
    }
    const quantitiesByUnit = Array.from(totals, ([unit, value]) => ({ unit, quantity: value / 100 }));

    return {
      period: {
        startDate: start.toISOString(),
        endDate: end.toISOString()
      },
      summary: {
        totalInvoices: parseInt(summary.totalInvoices || 0, 10),
        totalSales: parseFloat(summary.totalSales || 0),
        totalSubtotal: parseFloat(summary.totalSubtotal || 0),
        totalDiscount: parseFloat(summary.totalDiscount || 0),
        averageInvoiceValue: parseFloat(summary.averageInvoiceValue || 0),
        quantitiesByUnit,
        totalItemsSold: quantitiesByUnit.length > 1 ? null : quantitiesByUnit[0]?.quantity ?? 0
      },
      paymentBreakdown: paymentBreakdown.map(p => ({
        paymentMode: p.paymentMode || 'Cash',
        count: parseInt(p.count, 10),
        total: parseFloat(p.total)
      })),
      topProducts: topProducts.map(tp => ({
        productId: tp.productId,
        productName: tp.productName,
        productCode: tp.productCode,
        unit: tp.unit,
        totalQuantitySold: parseFloat(tp.totalQuantitySold),
        totalRevenue: parseFloat(tp.totalRevenue)
      })),
      invoices
    };
  }

  // ==========================================
  // GST TAX REPORTS SECTION
  // ==========================================

  /**
   * 1. Sales Tax Summary
   */
  async getGstTaxSummary(userId, { startDate, endDate }) {
    const start = startDate ? new Date(startDate) : new Date(new Date().setDate(1)); // 1st of current month
    start.setHours(0, 0, 0, 0);
    const end = endDate ? new Date(endDate) : new Date();
    end.setHours(23, 59, 59, 999);

    // Active invoices tax aggregate
    const [salesTax] = await sequelize.query(`
      SELECT 
        COUNT(id) AS "totalGstInvoices",
        COALESCE(SUM("taxableAmount"), 0) AS "totalTaxableAmount",
        COALESCE(SUM("cgstAmount"), 0) AS "totalCgst",
        COALESCE(SUM("sgstAmount"), 0) AS "totalSgst",
        COALESCE(SUM("igstAmount"), 0) AS "totalIgst",
        COALESCE(SUM("totalTaxAmount"), 0) AS "totalTax",
        COALESCE(SUM("grandTotal"), 0) AS "totalInvoiceValue"
      FROM invoices
      WHERE "userId" = :userId
        AND "isGstInvoice" = TRUE
        AND "status" = 'ACTIVE'
        AND "invoiceDate" BETWEEN :start AND :end;
    `, {
      replacements: { userId, start, end },
      type: sequelize.QueryTypes.SELECT
    });

    // Credit notes / Returns tax reversal aggregate
    const [reversals] = await sequelize.query(`
      SELECT 
        COUNT(id) AS "totalCreditNotes",
        COALESCE(SUM("taxableAmount"), 0) AS "reversedTaxableAmount",
        COALESCE(SUM("cgstAmount"), 0) AS "reversedCgst",
        COALESCE(SUM("sgstAmount"), 0) AS "reversedSgst",
        COALESCE(SUM("igstAmount"), 0) AS "reversedIgst",
        COALESCE(SUM("totalTaxAmount"), 0) AS "reversedTax",
        COALESCE(SUM("grandTotal"), 0) AS "reversedGrandTotal"
      FROM credit_notes
      WHERE "userId" = :userId
        AND "status" = 'ISSUED'
        AND "creditNoteDate" BETWEEN :start AND :end;
    `, {
      replacements: { userId, start, end },
      type: sequelize.QueryTypes.SELECT
    });

    const netTaxable = parseFloat(salesTax.totalTaxableAmount || 0) - parseFloat(reversals.reversedTaxableAmount || 0);
    const netCgst = parseFloat(salesTax.totalCgst || 0) - parseFloat(reversals.reversedCgst || 0);
    const netSgst = parseFloat(salesTax.totalSgst || 0) - parseFloat(reversals.reversedSgst || 0);
    const netIgst = parseFloat(salesTax.totalIgst || 0) - parseFloat(reversals.reversedIgst || 0);
    const netTotalTax = parseFloat(salesTax.totalTax || 0) - parseFloat(reversals.reversedTax || 0);

    return {
      period: {
        startDate: start.toISOString(),
        endDate: end.toISOString()
      },
      grossSalesTax: {
        totalGstInvoices: parseInt(salesTax.totalGstInvoices || 0, 10),
        taxableAmount: parseFloat(salesTax.totalTaxableAmount || 0),
        cgst: parseFloat(salesTax.totalCgst || 0),
        sgst: parseFloat(salesTax.totalSgst || 0),
        igst: parseFloat(salesTax.totalIgst || 0),
        totalTax: parseFloat(salesTax.totalTax || 0),
        invoiceValue: parseFloat(salesTax.totalInvoiceValue || 0)
      },
      creditNoteReversals: {
        totalCreditNotes: parseInt(reversals.totalCreditNotes || 0, 10),
        taxableAmount: parseFloat(reversals.reversedTaxableAmount || 0),
        cgst: parseFloat(reversals.reversedCgst || 0),
        sgst: parseFloat(reversals.reversedSgst || 0),
        igst: parseFloat(reversals.reversedIgst || 0),
        totalTax: parseFloat(reversals.reversedTax || 0),
        creditNoteValue: parseFloat(reversals.reversedGrandTotal || 0)
      },
      netTaxLiability: {
        taxableAmount: Number(netTaxable.toFixed(2)),
        cgst: Number(netCgst.toFixed(2)),
        sgst: Number(netSgst.toFixed(2)),
        igst: Number(netIgst.toFixed(2)),
        totalTax: Number(netTotalTax.toFixed(2))
      }
    };
  }

  /**
   * 2. GST Rate-wise Summary
   */
  async getGstRateWiseSummary(userId, { startDate, endDate }) {
    const start = startDate ? new Date(startDate) : new Date(new Date().setDate(1));
    start.setHours(0, 0, 0, 0);
    const end = endDate ? new Date(endDate) : new Date();
    end.setHours(23, 59, 59, 999);

    const rows = await sequelize.query(`
      SELECT 
        ii."gstRate",
        COUNT(DISTINCT inv.id) AS "invoiceCount",
        COALESCE(SUM(ii."taxableAmount"), 0) AS "taxableAmount",
        COALESCE(SUM(ii."cgstAmount"), 0) AS "cgstAmount",
        COALESCE(SUM(ii."sgstAmount"), 0) AS "sgstAmount",
        COALESCE(SUM(ii."igstAmount"), 0) AS "igstAmount",
        COALESCE(SUM(ii."cgstAmount" + ii."sgstAmount" + ii."igstAmount"), 0) AS "totalTax",
        COALESCE(SUM(ii."subTotal"), 0) AS "totalValue"
      FROM invoice_items ii
      JOIN invoices inv ON ii."invoiceId" = inv.id
      WHERE inv."userId" = :userId
        AND inv."isGstInvoice" = TRUE
        AND inv."status" = 'ACTIVE'
        AND inv."invoiceDate" BETWEEN :start AND :end
      GROUP BY ii."gstRate"
      ORDER BY ii."gstRate" ASC;
    `, {
      replacements: { userId, start, end },
      type: sequelize.QueryTypes.SELECT
    });

    return {
      period: { startDate: start.toISOString(), endDate: end.toISOString() },
      rateWise: rows.map(r => ({
        gstRate: parseFloat(r.gstRate),
        invoiceCount: parseInt(r.invoiceCount, 10),
        taxableAmount: parseFloat(r.taxableAmount),
        cgstAmount: parseFloat(r.cgstAmount),
        sgstAmount: parseFloat(r.sgstAmount),
        igstAmount: parseFloat(r.igstAmount),
        totalTax: parseFloat(r.totalTax),
        totalValue: parseFloat(r.totalValue)
      }))
    };
  }

  /**
   * 3. HSN-wise Sales Summary
   */
  async getHsnWiseSummary(userId, { startDate, endDate }) {
    const start = startDate ? new Date(startDate) : new Date(new Date().setDate(1));
    start.setHours(0, 0, 0, 0);
    const end = endDate ? new Date(endDate) : new Date();
    end.setHours(23, 59, 59, 999);

    const rows = await sequelize.query(`
      SELECT 
        COALESCE(NULLIF(ii."hsnCode", ''), p."hsnCode", 'N/A') AS "hsnCode",
        p."productName",
        COALESCE(ii.unit, NULLIF(p.unit, ''), 'Pcs') AS unit,
        ii."gstRate",
        COALESCE(SUM(ii.quantity), 0) AS "totalQuantity",
        COALESCE(SUM(ii."taxableAmount"), 0) AS "taxableAmount",
        COALESCE(SUM(ii."cgstAmount"), 0) AS "cgstAmount",
        COALESCE(SUM(ii."sgstAmount"), 0) AS "sgstAmount",
        COALESCE(SUM(ii."igstAmount"), 0) AS "igstAmount",
        COALESCE(SUM(ii."cgstAmount" + ii."sgstAmount" + ii."igstAmount"), 0) AS "totalTax",
        COALESCE(SUM(ii."subTotal"), 0) AS "totalValue"
      FROM invoice_items ii
      JOIN invoices inv ON ii."invoiceId" = inv.id
      JOIN products p ON ii."productId" = p.id
      WHERE inv."userId" = :userId
        AND inv."isGstInvoice" = TRUE
        AND inv."status" = 'ACTIVE'
        AND inv."invoiceDate" BETWEEN :start AND :end
      GROUP BY COALESCE(NULLIF(ii."hsnCode", ''), p."hsnCode", 'N/A'), p."productName", COALESCE(ii.unit, NULLIF(p.unit, ''), 'Pcs'), ii."gstRate"
      ORDER BY "totalValue" DESC;
    `, {
      replacements: { userId, start, end },
      type: sequelize.QueryTypes.SELECT
    });

    return {
      period: { startDate: start.toISOString(), endDate: end.toISOString() },
      hsnSummary: rows.map(r => ({
        hsnCode: r.hsnCode,
        productName: r.productName,
        unit: r.unit,
        gstRate: parseFloat(r.gstRate),
        totalQuantity: parseFloat(r.totalQuantity),
        taxableAmount: parseFloat(r.taxableAmount),
        cgstAmount: parseFloat(r.cgstAmount),
        sgstAmount: parseFloat(r.sgstAmount),
        igstAmount: parseFloat(r.igstAmount),
        totalTax: parseFloat(r.totalTax),
        totalValue: parseFloat(r.totalValue)
      }))
    };
  }

  /**
   * 4. Invoice-wise GST Details
   */
  async getGstInvoiceWiseDetails(userId, { startDate, endDate, page = 1, limit = 20 }) {
    const start = startDate ? new Date(startDate) : new Date(new Date().setDate(1));
    start.setHours(0, 0, 0, 0);
    const end = endDate ? new Date(endDate) : new Date();
    end.setHours(23, 59, 59, 999);

    const offset = (Number(page) - 1) * Number(limit);

    const { count, rows } = await Invoice.findAndCountAll({
      where: {
        userId,
        isGstInvoice: true,
        invoiceDate: { [Op.between]: [start, end] }
      },
      order: [['invoiceDate', 'DESC']],
      limit: Number(limit),
      offset: Number(offset),
      attributes: [
        'id', 'invoiceNumber', 'invoiceDate', 'customerName', 'customerMobile',
        'buyerGstinSnapshot', 'placeOfSupply', 'taxableAmount', 'cgstAmount',
        'sgstAmount', 'igstAmount', 'totalTaxAmount', 'grandTotal', 'status'
      ]
    });

    return {
      period: { startDate: start.toISOString(), endDate: end.toISOString() },
      total: count,
      page: Number(page),
      totalPages: Math.ceil(count / Number(limit)),
      invoices: rows
    };
  }

  /**
   * 5. Credit Notes Report
   */
  async getCreditNotesReport(userId, { startDate, endDate, page = 1, limit = 20 }) {
    const start = startDate ? new Date(startDate) : new Date(new Date().setDate(1));
    start.setHours(0, 0, 0, 0);
    const end = endDate ? new Date(endDate) : new Date();
    end.setHours(23, 59, 59, 999);

    const offset = (Number(page) - 1) * Number(limit);

    const { count, rows } = await CreditNote.findAndCountAll({
      where: {
        userId,
        creditNoteDate: { [Op.between]: [start, end] }
      },
      order: [['creditNoteDate', 'DESC']],
      limit: Number(limit),
      offset: Number(offset),
      include: [
        {
          model: Invoice,
          as: 'invoice',
          attributes: ['id', 'invoiceNumber', 'invoiceDate']
        },
        {
          model: CreditNoteItem,
          as: 'items',
          include: [{ model: Product, as: 'product', attributes: ['id', 'productName', 'productCode'] }]
        }
      ]
    });

    return {
      period: { startDate: start.toISOString(), endDate: end.toISOString() },
      total: count,
      page: Number(page),
      totalPages: Math.ceil(count / Number(limit)),
      creditNotes: rows
    };
  }

  /**
   * 6. Current Stock Report
   */
  async getCurrentStockReport(userId, { category, search, page = 1, limit = 20 }) {
    const offset = (Number(page) - 1) * Number(limit);
    let whereClause = `WHERE p."userId" = :userId`;
    const replacements = { userId, limit: Number(limit), offset: Number(offset) };

    if (category && category.trim()) {
      whereClause += ` AND p.category = :category`;
      replacements.category = category.trim();
    }

    if (search && search.trim()) {
      whereClause += ` AND (p."productName" ILIKE :search OR p."productCode" ILIKE :search OR p.sku ILIKE :search OR p.barcode ILIKE :search)`;
      replacements.search = `%${search.trim()}%`;
    }

    const [countResult] = await sequelize.query(`
      SELECT COUNT(p.id) AS total
      FROM products p
      ${whereClause};
    `, { replacements, type: sequelize.QueryTypes.SELECT });

    const total = parseInt(countResult.total || 0, 10);

    const rows = await sequelize.query(`
      SELECT 
        p.id,
        p."productName",
        p."productCode",
        COALESCE(p.sku, p."productCode") AS sku,
        COALESCE(p.category, 'Uncategorized') AS category,
        p.unit,
        p."stockQuantity",
        p."purchasePrice",
        COALESCE(p."averageCost", p."purchasePrice", 0.00) AS "averageCost",
        p."sellingPrice",
        COALESCE(p."minimumStockLevel", 5.00) AS "minimumStockLevel",
        COALESCE(p."reorderQuantity", 10.00) AS "reorderQuantity",
        ROUND(p."stockQuantity" * COALESCE(p."averageCost", p."purchasePrice", 0.00), 2) AS "inventoryValueAtCost",
        ROUND(p."stockQuantity" * p."sellingPrice", 2) AS "inventoryValueAtSelling",
        CASE 
          WHEN p."stockQuantity" <= 0 THEN 'OUT_OF_STOCK'
          WHEN p."stockQuantity" <= COALESCE(p."minimumStockLevel", 5.00) THEN 'LOW_STOCK'
          ELSE 'IN_STOCK'
        END AS "stockStatus"
      FROM products p
      ${whereClause}
      ORDER BY p."productName" ASC
      LIMIT :limit OFFSET :offset;
    `, { replacements, type: sequelize.QueryTypes.SELECT });

    return {
      total,
      page: Number(page),
      totalPages: Math.ceil(total / Number(limit)),
      products: rows
    };
  }

  /**
   * 7. Stock Valuation Report (Overall & Category-wise WAC)
   */
  async getStockValuationReport(userId) {
    // Overall valuation
    const [overall] = await sequelize.query(`
      SELECT 
        COUNT(id) AS "totalProducts",
        COALESCE(SUM("stockQuantity"), 0) AS "totalUnits",
        COALESCE(SUM("stockQuantity" * COALESCE("averageCost", "purchasePrice", 0)), 0) AS "totalCostValuation",
        COALESCE(SUM("stockQuantity" * "sellingPrice"), 0) AS "totalRetailValuation"
      FROM products
      WHERE "userId" = :userId;
    `, { replacements: { userId }, type: sequelize.QueryTypes.SELECT });

    const totalCostVal = parseFloat(overall.totalCostValuation || 0);
    const totalRetailVal = parseFloat(overall.totalRetailValuation || 0);
    const potentialProfit = Math.max(0, totalRetailVal - totalCostVal);
    const potentialMargin = totalRetailVal > 0 ? Number(((potentialProfit / totalRetailVal) * 100).toFixed(2)) : 0;

    // Category breakdown
    const categoryRows = await sequelize.query(`
      SELECT 
        COALESCE(category, 'Uncategorized') AS category,
        COUNT(id) AS "productCount",
        COALESCE(SUM("stockQuantity"), 0) AS "totalUnits",
        COALESCE(SUM("stockQuantity" * COALESCE("averageCost", "purchasePrice", 0)), 0) AS "costValuation",
        COALESCE(SUM("stockQuantity" * "sellingPrice"), 0) AS "retailValuation"
      FROM products
      WHERE "userId" = :userId
      GROUP BY category
      ORDER BY "costValuation" DESC;
    `, { replacements: { userId }, type: sequelize.QueryTypes.SELECT });

    const categories = categoryRows.map(c => {
      const costVal = parseFloat(c.costValuation || 0);
      const retailVal = parseFloat(c.retailValuation || 0);
      const profit = Math.max(0, retailVal - costVal);
      const margin = retailVal > 0 ? Number(((profit / retailVal) * 100).toFixed(2)) : 0;
      return {
        category: c.category,
        productCount: parseInt(c.productCount, 10),
        totalUnits: parseFloat(c.totalUnits || 0),
        costValuation: costVal,
        retailValuation: retailVal,
        potentialProfit: profit,
        potentialMargin: margin
      };
    });

    return {
      summary: {
        totalProducts: parseInt(overall.totalProducts || 0, 10),
        totalUnits: parseFloat(overall.totalUnits || 0),
        totalCostValuation: totalCostVal,
        totalRetailValuation: totalRetailVal,
        potentialProfit,
        potentialMargin
      },
      categories
    };
  }

  /**
   * 8. Low Stock & Reorder Report
   */
  async getLowStockReport(userId, { page = 1, limit = 20 }) {
    const offset = (Number(page) - 1) * Number(limit);

    const [countResult] = await sequelize.query(`
      SELECT COUNT(id) AS total
      FROM products
      WHERE "userId" = :userId
        AND "stockQuantity" <= COALESCE("minimumStockLevel", 5.00);
    `, { replacements: { userId }, type: sequelize.QueryTypes.SELECT });

    const total = parseInt(countResult.total || 0, 10);

    const rows = await sequelize.query(`
      SELECT 
        id,
        "productName",
        "productCode",
        COALESCE(sku, "productCode") AS sku,
        COALESCE(category, 'Uncategorized') AS category,
        unit,
        "stockQuantity",
        COALESCE("minimumStockLevel", 5.00) AS "minimumStockLevel",
        COALESCE("reorderQuantity", 10.00) AS "reorderQuantity",
        "purchasePrice",
        COALESCE("averageCost", "purchasePrice", 0.00) AS "averageCost",
        "sellingPrice",
        CASE 
          WHEN "stockQuantity" <= 0 THEN 'OUT_OF_STOCK'
          ELSE 'LOW_STOCK'
        END AS "alertType",
        CASE 
          WHEN "stockQuantity" <= 0 THEN 'OUT_OF_STOCK'
          ELSE 'LOW_STOCK'
        END AS "stockStatus",
        ROUND(COALESCE("reorderQuantity", 10.00) * COALESCE("averageCost", "purchasePrice", 0.00), 2) AS "estimatedReorderCost"
      FROM products
      WHERE "userId" = :userId
        AND "stockQuantity" <= COALESCE("minimumStockLevel", 5.00)
      ORDER BY "stockQuantity" ASC
      LIMIT :limit OFFSET :offset;
    `, { replacements: { userId, limit: Number(limit), offset: Number(offset) }, type: sequelize.QueryTypes.SELECT });

    return {
      total,
      page: Number(page),
      totalPages: Math.ceil(total / Number(limit)),
      products: rows
    };
  }

  /**
   * 9. Product Profitability Report (Sales Revenue vs. Captured Historical COGS)
   */
  async getProductProfitabilityReport(userId, { startDate, endDate, page = 1, limit = 20 }) {
    const start = startDate ? new Date(startDate) : new Date(new Date().setDate(1));
    start.setHours(0, 0, 0, 0);
    const end = endDate ? new Date(endDate) : new Date();
    end.setHours(23, 59, 59, 999);

    const offset = (Number(page) - 1) * Number(limit);

    const [countResult] = await sequelize.query(`
      SELECT COUNT(DISTINCT (ii."productId", COALESCE(ii.unit, NULLIF(p.unit, ''), 'Pcs'))) AS total
      FROM invoice_items ii
      JOIN products p ON ii."productId" = p.id
      JOIN invoices inv ON ii."invoiceId" = inv.id
      WHERE inv."userId" = :userId
        AND inv.status = 'ACTIVE'
        AND inv."invoiceDate" BETWEEN :start AND :end;
    `, { replacements: { userId, start, end }, type: sequelize.QueryTypes.SELECT });

    const total = parseInt(countResult.total || 0, 10);

    const rows = await sequelize.query(`
      SELECT 
        p.id AS "productId",
        p."productName",
        p."productCode",
        COALESCE(p.sku, p."productCode") AS sku,
        COALESCE(p.category, 'Uncategorized') AS category,
        COALESCE(ii.unit, NULLIF(p.unit, ''), 'Pcs') AS unit,
        COALESCE(SUM(ii.quantity), 0) AS "totalQuantitySold",
        COALESCE(SUM(ii."subTotal"), 0) AS "totalRevenue",
        COALESCE(SUM(ii."totalCost"), 0) AS "totalCogs",
        COALESCE(SUM(ii."subTotal" - ii."totalCost"), 0) AS "grossProfit",
        CASE 
          WHEN SUM(ii."subTotal") > 0 THEN 
            ROUND(((SUM(ii."subTotal" - ii."totalCost") / SUM(ii."subTotal")) * 100), 2)
          ELSE 0 
        END AS "grossMarginPercent"
      FROM invoice_items ii
      JOIN invoices inv ON ii."invoiceId" = inv.id
      JOIN products p ON ii."productId" = p.id
      WHERE inv."userId" = :userId
        AND inv.status = 'ACTIVE'
        AND inv."invoiceDate" BETWEEN :start AND :end
      GROUP BY p.id, p."productName", p."productCode", p.sku, p.category, COALESCE(ii.unit, NULLIF(p.unit, ''), 'Pcs')
      ORDER BY "grossProfit" DESC
      LIMIT :limit OFFSET :offset;
    `, { replacements: { userId, start, end, limit: Number(limit), offset: Number(offset) }, type: sequelize.QueryTypes.SELECT });

    return {
      period: { startDate: start.toISOString(), endDate: end.toISOString() },
      total,
      page: Number(page),
      totalPages: Math.ceil(total / Number(limit)),
      products: rows.map(r => ({
        productId: r.productId,
        productName: r.productName,
        productCode: r.productCode,
        sku: r.sku,
        category: r.category,
        unit: r.unit,
        totalQuantitySold: parseFloat(r.totalQuantitySold || 0),
        totalRevenue: parseFloat(r.totalRevenue || 0),
        totalCogs: parseFloat(r.totalCogs || 0),
        grossProfit: parseFloat(r.grossProfit || 0),
        grossMarginPercent: parseFloat(r.grossMarginPercent || 0)
      }))
    };
  }

  /**
   * 10. Customer Outstanding Report (Khata Balances & Credit Filters)
   */
  async getCustomerOutstandingReport(userId, {
    search = '',
    minAmount = null,
    maxAmount = null,
    paymentStatus = '',
    startDate = null,
    endDate = null,
    sortBy = 'outstanding_desc',
    page = 1,
    limit = 20
  } = {}) {
    const offset = (Number(page) - 1) * Number(limit);
    const replacements = { userId, limit: Number(limit), offset };

    let outerWhere = `e."outstandingBalance" > 0`;

    if (search && search.trim()) {
      outerWhere += ` AND (e."customerName" ILIKE :search OR e."mobileNumber" ILIKE :search)`;
      replacements.search = `%${search.trim()}%`;
    }
    if (minAmount !== null && minAmount !== '') {
      outerWhere += ` AND e."outstandingBalance" >= :minAmount`;
      replacements.minAmount = Number(minAmount);
    }
    if (maxAmount !== null && maxAmount !== '') {
      outerWhere += ` AND e."outstandingBalance" <= :maxAmount`;
      replacements.maxAmount = Number(maxAmount);
    }
    if (paymentStatus === 'DUE') {
      outerWhere += ` AND e."dueInvoicesCount" > 0`;
    } else if (paymentStatus === 'PARTIALLY_PAID') {
      outerWhere += ` AND e."partiallyPaidInvoicesCount" > 0`;
    } else if (paymentStatus === 'OVERDUE') {
      outerWhere += ` AND e."overdueAmount" > 0`;
    }
    if (startDate) {
      outerWhere += ` AND COALESCE(e."lastPurchaseDate", e."createdAt") >= :startDate`;
      replacements.startDate = new Date(startDate);
    }
    if (endDate) {
      const endDt = new Date(endDate);
      endDt.setHours(23, 59, 59, 999);
      outerWhere += ` AND COALESCE(e."lastPurchaseDate", e."createdAt") <= :endDate`;
      replacements.endDate = endDt;
    }

    let orderBySql = `e."outstandingBalance" DESC`;
    if (sortBy === 'outstanding_asc') orderBySql = `e."outstandingBalance" ASC`;
    else if (sortBy === 'name_asc') orderBySql = `e."customerName" ASC`;
    else if (sortBy === 'recent_payment') orderBySql = `e."lastPaymentDate" DESC NULLS LAST`;

    const cte = `
      WITH ledger AS (
        SELECT
          c.id,
          c."customerName",
          c."mobileNumber",
          c."email",
          c."openingBalance",
          c."creditLimit",
          c."creditStatus",
          c."lastPaymentDate",
          c."createdAt",
          COALESCE((SELECT SUM(inv."grandTotal") FROM invoices inv WHERE inv."customerId" = c.id AND inv."userId" = :userId AND inv.status = 'ACTIVE'), 0.00)::numeric(12,2) AS "totalPurchases",
          COALESCE((SELECT SUM(cp."amount") FROM customer_payments cp WHERE cp."customerId" = c.id AND cp."userId" = :userId AND cp.status = 'COMPLETED'), 0.00)::numeric(12,2) AS "totalPaid",
          COALESCE((SELECT COUNT(*) FROM invoices inv WHERE inv."customerId" = c.id AND inv."userId" = :userId AND inv.status = 'ACTIVE' AND inv."paymentStatus" = 'DUE'), 0)::int AS "dueInvoicesCount",
          COALESCE((SELECT COUNT(*) FROM invoices inv WHERE inv."customerId" = c.id AND inv."userId" = :userId AND inv.status = 'ACTIVE' AND inv."paymentStatus" = 'PARTIALLY_PAID'), 0)::int AS "partiallyPaidInvoicesCount",
          COALESCE((SELECT SUM(inv."outstandingAmount") FROM invoices inv WHERE inv."customerId" = c.id AND inv."userId" = :userId AND inv.status = 'ACTIVE' AND inv."dueDate" IS NOT NULL AND inv."dueDate" < NOW() AND inv."outstandingAmount" > 0), 0.00)::numeric(12,2) AS "overdueAmount",
          (SELECT MAX(inv."invoiceDate") FROM invoices inv WHERE inv."customerId" = c.id AND inv."userId" = :userId AND inv.status = 'ACTIVE') AS "lastPurchaseDate"
        FROM customers c
        WHERE c."userId" = :userId
      ),
      e AS (
        SELECT *,
          (COALESCE("openingBalance", 0) + "totalPurchases" - "totalPaid")::numeric(12,2) AS "outstandingBalance"
        FROM ledger
      )
    `;

    const [summaryRes] = await sequelize.query(`
      ${cte}
      SELECT
        COUNT(*) AS "total",
        COALESCE(SUM(e."outstandingBalance"), 0.00)::numeric(12,2) AS "totalOutstanding",
        COALESCE(SUM(e."overdueAmount"), 0.00)::numeric(12,2) AS "totalOverdue"
      FROM e
      WHERE ${outerWhere};
    `, { replacements, type: sequelize.QueryTypes.SELECT });

    const total = parseInt(summaryRes.total || 0, 10);

    const rows = await sequelize.query(`
      ${cte}
      SELECT * FROM e
      WHERE ${outerWhere}
      ORDER BY ${orderBySql}
      LIMIT :limit OFFSET :offset;
    `, { replacements, type: sequelize.QueryTypes.SELECT });

    return {
      summary: {
        totalCustomersWithDue: total,
        totalOutstanding: parseFloat(summaryRes.totalOutstanding || 0),
        totalOverdue: parseFloat(summaryRes.totalOverdue || 0)
      },
      total,
      page: Number(page),
      totalPages: Math.ceil(total / Number(limit)) || 1,
      customers: rows.map(r => ({
        ...r,
        openingBalance: parseFloat(r.openingBalance || 0),
        creditLimit: r.creditLimit !== null ? parseFloat(r.creditLimit) : null,
        totalPurchases: parseFloat(r.totalPurchases || 0),
        totalPaid: parseFloat(r.totalPaid || 0),
        overdueAmount: parseFloat(r.overdueAmount || 0),
        outstandingBalance: parseFloat(r.outstandingBalance || 0)
      }))
    };
  }

  /**
   * 11. Supplier Outstanding Report (Accounts Payable & Credit Filters)
   */
  async getSupplierOutstandingReport(userId, {
    search = '',
    minAmount = null,
    maxAmount = null,
    paymentStatus = '',
    startDate = null,
    endDate = null,
    sortBy = 'outstanding_desc',
    page = 1,
    limit = 20
  } = {}) {
    const offset = (Number(page) - 1) * Number(limit);
    const replacements = { userId, limit: Number(limit), offset };

    let outerWhere = `e."outstandingBalance" > 0`;

    if (search && search.trim()) {
      outerWhere += ` AND (e."supplierName" ILIKE :search OR COALESCE(e."businessName", '') ILIKE :search OR e."mobileNumber" ILIKE :search)`;
      replacements.search = `%${search.trim()}%`;
    }
    if (minAmount !== null && minAmount !== '') {
      outerWhere += ` AND e."outstandingBalance" >= :minAmount`;
      replacements.minAmount = Number(minAmount);
    }
    if (maxAmount !== null && maxAmount !== '') {
      outerWhere += ` AND e."outstandingBalance" <= :maxAmount`;
      replacements.maxAmount = Number(maxAmount);
    }
    if (paymentStatus === 'UNPAID') {
      outerWhere += ` AND e."unpaidPurchasesCount" > 0`;
    } else if (paymentStatus === 'PARTIALLY_PAID') {
      outerWhere += ` AND e."partiallyPaidPurchasesCount" > 0`;
    }
    if (startDate) {
      outerWhere += ` AND COALESCE(e."lastPurchaseDate", e."createdAt") >= :startDate`;
      replacements.startDate = new Date(startDate);
    }
    if (endDate) {
      const endDt = new Date(endDate);
      endDt.setHours(23, 59, 59, 999);
      outerWhere += ` AND COALESCE(e."lastPurchaseDate", e."createdAt") <= :endDate`;
      replacements.endDate = endDt;
    }

    let orderBySql = `e."outstandingBalance" DESC`;
    if (sortBy === 'outstanding_asc') orderBySql = `e."outstandingBalance" ASC`;
    else if (sortBy === 'name_asc') orderBySql = `e."supplierName" ASC`;
    else if (sortBy === 'recent_payment') orderBySql = `e."lastPaymentDate" DESC NULLS LAST`;

    const cte = `
      WITH ledger AS (
        SELECT
          s.id,
          s."supplierName",
          s."businessName",
          s."mobileNumber",
          s."gstin",
          s."openingBalance",
          s."isActive",
          s."createdAt",
          COALESCE((SELECT SUM(p."totalAmount") FROM purchases p WHERE p."supplierId" = s.id AND p."userId" = :userId AND p."paymentStatus" != 'CANCELLED'), 0.00)::numeric(12,2) AS "totalPurchases",
          COALESCE((SELECT SUM(sp."amount") FROM supplier_payments sp WHERE sp."supplierId" = s.id AND sp."userId" = :userId AND sp.status = 'COMPLETED'), 0.00)::numeric(12,2) AS "totalPaid",
          COALESCE((SELECT COUNT(*) FROM purchases p WHERE p."supplierId" = s.id AND p."userId" = :userId AND p."paymentStatus" IN ('UNPAID', 'PENDING')), 0)::int AS "unpaidPurchasesCount",
          COALESCE((SELECT COUNT(*) FROM purchases p WHERE p."supplierId" = s.id AND p."userId" = :userId AND p."paymentStatus" = 'PARTIALLY_PAID'), 0)::int AS "partiallyPaidPurchasesCount",
          (SELECT MAX(p."purchaseDate") FROM purchases p WHERE p."supplierId" = s.id AND p."userId" = :userId AND p."paymentStatus" != 'CANCELLED') AS "lastPurchaseDate",
          (SELECT MAX(sp."paymentDate") FROM supplier_payments sp WHERE sp."supplierId" = s.id AND sp."userId" = :userId AND sp.status = 'COMPLETED') AS "lastPaymentDate"
        FROM suppliers s
        WHERE s."userId" = :userId
      ),
      e AS (
        SELECT *,
          (COALESCE("openingBalance", 0) + "totalPurchases" - "totalPaid")::numeric(12,2) AS "outstandingBalance"
        FROM ledger
      )
    `;

    const [summaryRes] = await sequelize.query(`
      ${cte}
      SELECT
        COUNT(*) AS "total",
        COALESCE(SUM(e."outstandingBalance"), 0.00)::numeric(12,2) AS "totalOutstanding"
      FROM e
      WHERE ${outerWhere};
    `, { replacements, type: sequelize.QueryTypes.SELECT });

    const total = parseInt(summaryRes.total || 0, 10);

    const rows = await sequelize.query(`
      ${cte}
      SELECT * FROM e
      WHERE ${outerWhere}
      ORDER BY ${orderBySql}
      LIMIT :limit OFFSET :offset;
    `, { replacements, type: sequelize.QueryTypes.SELECT });

    return {
      summary: {
        totalSuppliersWithDue: total,
        totalOutstanding: parseFloat(summaryRes.totalOutstanding || 0)
      },
      total,
      page: Number(page),
      totalPages: Math.ceil(total / Number(limit)) || 1,
      suppliers: rows.map(r => ({
        ...r,
        openingBalance: parseFloat(r.openingBalance || 0),
        totalPurchases: parseFloat(r.totalPurchases || 0),
        totalPaid: parseFloat(r.totalPaid || 0),
        outstandingBalance: parseFloat(r.outstandingBalance || 0)
      }))
    };
  }
}

export default new ReportService();
