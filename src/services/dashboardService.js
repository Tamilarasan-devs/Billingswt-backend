import {
  Product, Invoice, Customer, Purchase, InvoiceItem, StockMovement,
  CustomerPayment, Supplier, SupplierPayment, sequelize
} from '../models/index.js';
import { Op } from 'sequelize';

class DashboardService {
  async getStats(userId) {
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    // 1. Inventory Aggregations via PostgreSQL Query
    const [invStats] = await sequelize.query(`
      SELECT 
        COUNT(id) AS "totalProducts",
        COALESCE(SUM("stockQuantity"), 0) AS "totalInventoryUnits",
        COALESCE(SUM("stockQuantity" * COALESCE("averageCost", "purchasePrice", 0)), 0) AS "totalInventoryValuation",
        COUNT(CASE WHEN "stockQuantity" <= 0 THEN 1 END) AS "outOfStockCount",
        COUNT(CASE WHEN "stockQuantity" > 0 AND "stockQuantity" <= COALESCE("minimumStockLevel", 5.00) THEN 1 END) AS "lowStockCount"
      FROM products
      WHERE "userId" = :userId;
    `, {
      replacements: { userId },
      type: sequelize.QueryTypes.SELECT
    });

    const totalProducts = parseInt(invStats.totalProducts || 0, 10);
    const totalInventoryUnits = parseFloat(invStats.totalInventoryUnits || 0);
    const totalInventoryValuation = parseFloat(invStats.totalInventoryValuation || 0);
    const outOfStockCount = parseInt(invStats.outOfStockCount || 0, 10);
    const lowStockCount = parseInt(invStats.lowStockCount || 0, 10);

    // 2. Total Bills & Customers Count
    const totalBills = await Invoice.count({ where: { userId } });
    const totalCustomers = await Customer.count({ where: { userId } });

    // 3. Sales Figures via SQL SUM
    const totalRevenue = parseFloat(await Invoice.sum('grandTotal', {
      where: {
        userId,
        status: { [Op.ne]: 'CANCELLED' }
      }
    }) || 0);

    const todaySales = parseFloat(await Invoice.sum('grandTotal', {
      where: {
        userId,
        status: { [Op.ne]: 'CANCELLED' },
        invoiceDate: { [Op.gte]: today }
      }
    }) || 0);

    // 4. Purchases Figures
    const totalPurchases = parseFloat(await Purchase.sum('totalAmount', {
      where: {
        userId,
        paymentStatus: { [Op.ne]: 'CANCELLED' }
      }
    }) || 0);

    const todayPurchases = parseFloat(await Purchase.sum('totalAmount', {
      where: {
        userId,
        paymentStatus: { [Op.ne]: 'CANCELLED' },
        purchaseDate: { [Op.gte]: today }
      }
    }) || 0);

    // 5. Last 7 Days Chart Data via SQL Aggregation
    const sevenDaysAgo = new Date();
    sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 6);
    sevenDaysAgo.setHours(0, 0, 0, 0);

    const dailyAggregates = await Invoice.findAll({
      where: {
        userId,
        status: { [Op.ne]: 'CANCELLED' },
        invoiceDate: { [Op.gte]: sevenDaysAgo }
      },
      attributes: [
        [sequelize.fn('date_trunc', 'day', sequelize.col('invoiceDate')), 'dayDate'],
        [sequelize.fn('sum', sequelize.col('grandTotal')), 'dayTotal']
      ],
      group: [sequelize.fn('date_trunc', 'day', sequelize.col('invoiceDate'))],
      raw: true
    });

    const chartDataMap = {};
    for (let i = 6; i >= 0; i--) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      const key = d.toISOString().slice(0, 10);
      const weekday = d.toLocaleDateString('en-US', { weekday: 'short' });
      chartDataMap[key] = { name: weekday, sales: 0 };
    }

    dailyAggregates.forEach(row => {
      if (row.dayDate) {
        const key = new Date(row.dayDate).toISOString().slice(0, 10);
        if (chartDataMap[key]) {
          chartDataMap[key].sales = parseFloat(row.dayTotal || 0);
        }
      }
    });

    const chartData = Object.values(chartDataMap);

    // 6. Recent 5 Invoices
    const recentBills = await Invoice.findAll({
      where: { userId },
      order: [['invoiceDate', 'DESC']],
      limit: 5,
      include: [
        {
          model: InvoiceItem,
          as: 'items',
          include: [{ model: Product, as: 'product', attributes: ['productName'] }]
        }
      ]
    });

    // 7. Recent 5 Purchases
    const recentPurchases = await Purchase.findAll({
      where: { userId },
      order: [['purchaseDate', 'DESC']],
      limit: 5,
      include: ['items']
    });

    // 8. Recent 5 Stock Movements
    const recentStockMovements = await StockMovement.findAll({
      where: { userId },
      order: [['createdAt', 'DESC']],
      limit: 5,
      include: [
        {
          model: Product,
          as: 'product',
          attributes: ['id', 'productName', 'productCode', 'sku', 'unit']
        }
      ]
    });

    // 9. Top 5 Selling Products
    const topProducts = await sequelize.query(`
      SELECT 
        p.id,
        p."productName",
        p."productCode",
        COALESCE(ii.unit, NULLIF(p.unit, ''), 'Pcs') AS unit,
        COALESCE(SUM(ii.quantity), 0) AS "totalQuantitySold",
        COALESCE(SUM(ii."subTotal"), 0) AS "totalRevenue"
      FROM invoice_items ii
      JOIN invoices inv ON ii."invoiceId" = inv.id
      JOIN products p ON ii."productId" = p.id
      WHERE inv."userId" = :userId
        AND inv.status != 'CANCELLED'
      GROUP BY p.id, p."productName", p."productCode", COALESCE(ii.unit, NULLIF(p.unit, ''), 'Pcs')
      ORDER BY "totalQuantitySold" DESC
      LIMIT 5;
    `, {
      replacements: { userId },
      type: sequelize.QueryTypes.SELECT
    });

    // 10. Customer Outstanding & Khata Summary (Authoritative SQL CTE)
    const customerOutstandingRows = await sequelize.query(`
      WITH cust_bal AS (
        SELECT
          c.id,
          c."customerName",
          c."mobileNumber",
          (
            COALESCE(c."openingBalance", 0)
            + COALESCE((SELECT SUM(inv."grandTotal") FROM invoices inv WHERE inv."customerId" = c.id AND inv."userId" = :userId AND inv.status = 'ACTIVE'), 0)
            - COALESCE((SELECT SUM(cp."amount") FROM customer_payments cp WHERE cp."customerId" = c.id AND cp."userId" = :userId AND cp.status = 'COMPLETED'), 0)
          )::numeric(12,2) AS "outstandingBalance",
          COALESCE((SELECT SUM(inv."outstandingAmount") FROM invoices inv WHERE inv."customerId" = c.id AND inv."userId" = :userId AND inv.status = 'ACTIVE' AND inv."dueDate" IS NOT NULL AND inv."dueDate" < NOW() AND inv."outstandingAmount" > 0), 0.00)::numeric(12,2) AS "overdueAmount"
        FROM customers c
        WHERE c."userId" = :userId
      )
      SELECT * FROM cust_bal WHERE "outstandingBalance" > 0 ORDER BY "outstandingBalance" DESC;
    `, {
      replacements: { userId },
      type: sequelize.QueryTypes.SELECT
    });

    const totalCustomerOutstanding = customerOutstandingRows.reduce((sum, r) => sum + parseFloat(r.outstandingBalance || 0), 0);
    const totalCustomerOverdue = customerOutstandingRows.reduce((sum, r) => sum + parseFloat(r.overdueAmount || 0), 0);
    const customersWithOutstandingCount = customerOutstandingRows.length;
    const topCustomersByOutstanding = customerOutstandingRows.slice(0, 5).map(r => ({
      id: r.id,
      customerName: r.customerName,
      mobileNumber: r.mobileNumber,
      outstandingBalance: parseFloat(r.outstandingBalance || 0)
    }));

    const recentCustomerPayments = await CustomerPayment.findAll({
      where: { userId, status: 'COMPLETED' },
      order: [['paymentDate', 'DESC'], ['createdAt', 'DESC']],
      limit: 5,
      include: [{ model: Customer, as: 'customer', attributes: ['id', 'customerName', 'mobileNumber'] }]
    });

    // 11. Supplier Outstanding & Payables Summary (Authoritative SQL CTE)
    const supplierOutstandingRows = await sequelize.query(`
      WITH sup_bal AS (
        SELECT
          s.id,
          s."supplierName",
          s."businessName",
          s."mobileNumber",
          (
            COALESCE(s."openingBalance", 0)
            + COALESCE((SELECT SUM(p."totalAmount") FROM purchases p WHERE p."supplierId" = s.id AND p."userId" = :userId AND p."paymentStatus" != 'CANCELLED'), 0)
            - COALESCE((SELECT SUM(sp."amount") FROM supplier_payments sp WHERE sp."supplierId" = s.id AND sp."userId" = :userId AND sp.status = 'COMPLETED'), 0)
          )::numeric(12,2) AS "outstandingBalance"
        FROM suppliers s
        WHERE s."userId" = :userId
      )
      SELECT * FROM sup_bal WHERE "outstandingBalance" > 0 ORDER BY "outstandingBalance" DESC;
    `, {
      replacements: { userId },
      type: sequelize.QueryTypes.SELECT
    });

    const totalSupplierOutstanding = supplierOutstandingRows.reduce((sum, r) => sum + parseFloat(r.outstandingBalance || 0), 0);
    const suppliersWithOutstandingCount = supplierOutstandingRows.length;
    const topSuppliersByOutstanding = supplierOutstandingRows.slice(0, 5).map(r => ({
      id: r.id,
      supplierName: r.supplierName,
      businessName: r.businessName,
      mobileNumber: r.mobileNumber,
      outstandingBalance: parseFloat(r.outstandingBalance || 0)
    }));

    const recentSupplierPayments = await SupplierPayment.findAll({
      where: { userId, status: 'COMPLETED' },
      order: [['paymentDate', 'DESC'], ['createdAt', 'DESC']],
      limit: 5,
      include: [{ model: Supplier, as: 'supplier', attributes: ['id', 'supplierName', 'businessName', 'mobileNumber'] }]
    });

    return {
      stats: {
        totalProducts,
        totalInventoryUnits,
        totalInventoryValuation,
        outOfStockCount,
        lowStockCount,
        totalBills,
        totalCustomers,
        todaySales,
        totalRevenue,
        todayPurchases,
        totalPurchases,
        totalCustomerOutstanding: Number(totalCustomerOutstanding.toFixed(2)),
        customersWithOutstandingCount,
        totalCustomerOverdue: Number(totalCustomerOverdue.toFixed(2)),
        totalSupplierOutstanding: Number(totalSupplierOutstanding.toFixed(2)),
        suppliersWithOutstandingCount
      },
      chartData,
      recentBills,
      recentPurchases,
      recentStockMovements,
      recentCustomerPayments,
      recentSupplierPayments,
      topCustomersByOutstanding,
      topSuppliersByOutstanding,
      topProducts: topProducts.map(tp => ({
        id: tp.id,
        productName: tp.productName,
        productCode: tp.productCode,
        unit: tp.unit,
        totalQuantitySold: parseFloat(tp.totalQuantitySold),
        totalRevenue: parseFloat(tp.totalRevenue)
      }))
    };
  }
}

export default new DashboardService();
