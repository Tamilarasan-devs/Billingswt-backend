import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import 'dotenv/config';
import { 
  sequelize, User, Product, Customer, Invoice, InvoiceItem, 
  Purchase, PurchaseItem, StockMovement, StockAdjustment, 
  InventoryAlert, BusinessProfile 
} from '../src/models/index.js';
import purchaseService from '../src/services/purchaseService.js';
import billingService from '../src/services/billingService.js';
import stockService from '../src/services/stockService.js';
import productService from '../src/services/productService.js';
import reportService from '../src/services/reportService.js';
import dashboardService from '../src/services/dashboardService.js';

describe('Phase 4 - Advanced Inventory Management Verification Suite', async () => {
  let tenant1;
  let tenant2;
  let testProduct;
  let lowStockProduct;
  let createdInvoice;

  before(async () => {
    // Cleanup prior test users
    await User.destroy({ 
      where: { email: ['phase4_tenant1@example.com', 'phase4_tenant2@example.com'] } 
    });

    tenant1 = await User.create({
      fullName: 'Inventory Lead Tenant 1',
      email: 'phase4_tenant1@example.com',
      mobileNumber: '9800011111',
      password: 'test_password',
      role: 'USER'
    });

    tenant2 = await User.create({
      fullName: 'Inventory Lead Tenant 2',
      email: 'phase4_tenant2@example.com',
      mobileNumber: '9800022222',
      password: 'test_password',
      role: 'USER'
    });

    await BusinessProfile.upsert({
      userId: tenant1.id,
      businessName: 'Phase 4 Inventory Hub',
      phone: '9800011111',
      state: 'Karnataka',
      stateCode: '29',
      isGstEnabled: false
    });

    await BusinessProfile.upsert({
      userId: tenant2.id,
      businessName: 'Phase 4 Branch 2 Hub',
      phone: '9800022222',
      state: 'Karnataka',
      stateCode: '29',
      isGstEnabled: false
    });
  });

  after(async () => {
    // Cleanup test data
    if (tenant1) {
      await Invoice.destroy({ where: { userId: tenant1.id } });
      await Purchase.destroy({ where: { userId: tenant1.id } });
      await StockAdjustment.destroy({ where: { userId: tenant1.id } });
      await StockMovement.destroy({ where: { userId: tenant1.id } });
      await Product.destroy({ where: { userId: tenant1.id } });
      await User.destroy({ where: { id: tenant1.id } });
    }
    if (tenant2) {
      await Product.destroy({ where: { userId: tenant2.id } });
      await User.destroy({ where: { id: tenant2.id } });
    }
  });

  test('1. Advanced Inventory Product Model fields and tenant-scoped barcodes', async () => {
    // Tenant 1 creates product with SKU, minimumStockLevel, reorderQuantity
    testProduct = await productService.createProduct(tenant1.id, {
      productName: 'Ultra Ergonomic Keyboard',
      productCode: 'KB-ERG-01',
      sku: 'SKU-KB-001',
      barcode: '890123456701',
      category: 'Electronics',
      price: 1500,
      sellingPrice: 1500,
      purchasePrice: 800,
      stockQuantity: 0,
      minimumStockLevel: 10,
      reorderQuantity: 25,
      maximumStockLevel: 100,
      unit: 'PIECES'
    });

    assert.equal(testProduct.sku, 'SKU-KB-001');
    assert.equal(Number(testProduct.minimumStockLevel), 10);
    assert.equal(Number(testProduct.reorderQuantity), 25);
    assert.equal(Number(testProduct.averageCost), 800);

    // Duplicate barcode in tenant 1 should fail
    await assert.rejects(
      async () => {
        await productService.createProduct(tenant1.id, {
          productName: 'Duplicate Barcode Keyboard',
          productCode: 'KB-DUP-01',
          barcode: '890123456701',
          price: 1600,
          sellingPrice: 1600,
          purchasePrice: 900
        });
      },
      /Barcode.*is already assigned/i
    );

    // Identical barcode in tenant 2 should SUCCEED (tenant isolation)
    const tenant2Product = await productService.createProduct(tenant2.id, {
      productName: 'Tenant 2 Keyboard',
      productCode: 'T2-KB-01',
      barcode: '890123456701',
      price: 1550,
      sellingPrice: 1550,
      purchasePrice: 820
    });
    assert.equal(tenant2Product.barcode, '890123456701');
  });

  test('2. Weighted Average Costing (WAC) calculation across inward purchases', async () => {
    // Initial State: Stock = 0, averageCost = 800
    // Purchase 1: 100 units @ ₹500
    await purchaseService.createPurchase(tenant1.id, {
      supplierName: 'Alpha Tech Wholesalers',
      items: [
        {
          productId: testProduct.id,
          quantity: 100,
          purchaseUnitCost: 500,
          taxPercent: 0
        }
      ]
    });

    let updatedProd = await Product.findByPk(testProduct.id);
    assert.equal(Number(updatedProd.stockQuantity), 100);
    assert.equal(Number(updatedProd.averageCost), 500);

    // Purchase 2: 100 units @ ₹700
    // Expected WAC: (100 * 500 + 100 * 700) / 200 = 120,000 / 200 = 600.00
    await purchaseService.createPurchase(tenant1.id, {
      supplierName: 'Beta Distributing Co',
      items: [
        {
          productId: testProduct.id,
          quantity: 100,
          purchaseUnitCost: 700,
          taxPercent: 0
        }
      ]
    });

    updatedProd = await Product.findByPk(testProduct.id);
    assert.equal(Number(updatedProd.stockQuantity), 200);
    assert.equal(Number(updatedProd.averageCost), 600);

    // Purchase 3: 50 units @ ₹800
    // Expected WAC: (200 * 600 + 50 * 800) / 250 = (120,000 + 40,000) / 250 = 160,000 / 250 = 640.00
    await purchaseService.createPurchase(tenant1.id, {
      supplierName: 'Gamma Suppliers',
      items: [
        {
          productId: testProduct.id,
          quantity: 50,
          purchaseUnitCost: 800,
          taxPercent: 0
        }
      ]
    });

    updatedProd = await Product.findByPk(testProduct.id);
    assert.equal(Number(updatedProd.stockQuantity), 250);
    assert.equal(Number(updatedProd.averageCost), 640);
  });

  test('3. COGS Snapshotting on Sales and Historical Immutability', async () => {
    // Current stock: 250 units, WAC: ₹640
    // Create Sale of 20 units @ selling price ₹1,500
    createdInvoice = await billingService.createInvoice(tenant1.id, {
      customerName: 'Retail Buyer Alpha',
      customerMobile: '9988776655',
      items: [
        {
          productId: testProduct.id,
          quantity: 20,
          unitPrice: 1500,
          taxRate: 0
        }
      ],
      paymentMode: 'CASH'
    });

    // Check invoice item has captured unitCost = 640 and totalCost = 20 * 640 = 12,800
    const invItems = await InvoiceItem.findAll({ where: { invoiceId: createdInvoice.id } });
    assert.equal(invItems.length, 1);
    assert.equal(Number(invItems[0].unitCost), 640);
    assert.equal(Number(invItems[0].totalCost), 12800);

    // Stock movement should also record unitCost and totalCost
    const stockMov = await StockMovement.findOne({
      where: {
        userId: tenant1.id,
        productId: testProduct.id,
        referenceId: createdInvoice.id
      }
    });
    assert.ok(stockMov);
    assert.equal(Number(stockMov.unitCost), 640);
    assert.equal(Number(stockMov.totalCost), 12800);

    // Remaining stock = 230 units @ WAC ₹640
    let prodCheck = await Product.findByPk(testProduct.id);
    assert.equal(Number(prodCheck.stockQuantity), 230);

    // Subsequent inward purchase at high price ₹1,200 (100 units)
    // New WAC will rise to: (230 * 640 + 100 * 1200) / 330 = (147,200 + 120,000) / 330 = 267,200 / 330 ≈ 809.70
    await purchaseService.createPurchase(tenant1.id, {
      supplierName: 'Delta Importers',
      items: [
        {
          productId: testProduct.id,
          quantity: 100,
          purchasePrice: 1200,
          taxPercent: 0
        }
      ]
    });

    const updatedProdAfterHighPurchase = await Product.findByPk(testProduct.id);
    assert.equal(Number(updatedProdAfterHighPurchase.stockQuantity), 330);
    assert.ok(Number(updatedProdAfterHighPurchase.averageCost) > 800);

    // Crucial check: verify that the PREVIOUS invoice item's COGS did NOT change
    const refetchedItem = await InvoiceItem.findByPk(invItems[0].id);
    assert.equal(Number(refetchedItem.unitCost), 640);
    assert.equal(Number(refetchedItem.totalCost), 12800);
  });

  test('4. Stock Adjustments with Atomic Sequencing and Ledger Audit', async () => {
    // Current stock: 330 units
    // 1. Adjustment: Damage 5 units
    const damageAdjResult = await stockService.adjustStock(tenant1.id, {
      productId: testProduct.id,
      adjustmentType: 'DAMAGE',
      quantity: 5,
      reason: 'Liquid spill in storeroom'
    });

    const damageAdj = damageAdjResult.adjustment;
    assert.ok(damageAdj.adjustmentNumber.startsWith('ADJ-'));
    assert.equal(Number(damageAdj.quantity), 5);
    assert.equal(damageAdj.adjustmentType, 'DAMAGE');

    let prod = await Product.findByPk(testProduct.id);
    assert.equal(Number(prod.stockQuantity), 325);

    // 2. Adjustment: Increase 10 units (Found during cycle count)
    const increaseAdjResult = await stockService.adjustStock(tenant1.id, {
      productId: testProduct.id,
      adjustmentType: 'INCREASE',
      quantity: 10,
      reason: 'Unrecorded box found on rack C'
    });

    const increaseAdj = increaseAdjResult.adjustment;
    assert.ok(increaseAdj.adjustmentNumber.startsWith('ADJ-'));
    assert.notEqual(increaseAdj.adjustmentNumber, damageAdj.adjustmentNumber);

    prod = await Product.findByPk(testProduct.id);
    assert.equal(Number(prod.stockQuantity), 335);

    // 3. Adjustment: Lost / Stolen 2 units
    await stockService.adjustStock(tenant1.id, {
      productId: testProduct.id,
      adjustmentType: 'LOST',
      quantity: 2,
      reason: 'Physical count discrepancy'
    });

    prod = await Product.findByPk(testProduct.id);
    assert.equal(Number(prod.stockQuantity), 333);

    // Verify StockAdjustments query
    const adjList = await stockService.getStockAdjustments(tenant1.id, { productId: testProduct.id });
    assert.ok(adjList.adjustments.length >= 3);
  });

  test('5. Low Stock Alerts & Threshold Detection', async () => {
    // Create product with minimumStockLevel = 15, current stock = 5 (triggers alert)
    lowStockProduct = await productService.createProduct(tenant1.id, {
      productName: 'Low Stock Cable Organizer',
      productCode: 'ORG-CBL-01',
      sku: 'SKU-ORG-001',
      barcode: '890123456799',
      price: 250,
      sellingPrice: 250,
      purchasePrice: 100,
      stockQuantity: 5,
      minimumStockLevel: 15,
      reorderQuantity: 30
    });

    const alertResult = await stockService.getInventoryAlerts(tenant1.id);
    assert.ok(alertResult.alerts.length > 0);
    const foundAlert = alertResult.alerts.find(a => a.productId === lowStockProduct.id);
    assert.ok(foundAlert, 'Expected low stock alert for ORG-CBL-01');
    assert.equal(foundAlert.alertType, 'LOW_STOCK');

    // Test dismiss alert
    const dismissed = await stockService.dismissAlert(tenant1.id, foundAlert.id);
    assert.equal(dismissed.isDismissed, true);
  });

  test('6. Inventory Reports Aggregation Endpoints', async () => {
    // 1. Current Stock Report
    const currentStockRep = await reportService.getCurrentStockReport(tenant1.id, {});
    assert.ok(currentStockRep.total >= 2);
    assert.ok(currentStockRep.products.length >= 2);

    // 2. Stock Valuation Report
    const valuationRep = await reportService.getStockValuationReport(tenant1.id);
    assert.ok(valuationRep.summary.totalCostValuation > 0);
    assert.ok(valuationRep.categories.length > 0);

    // 3. Low Stock Report
    const lowStockRep = await reportService.getLowStockReport(tenant1.id, {});
    assert.ok(lowStockRep.total > 0);
    const lowItem = lowStockRep.products.find(i => i.id === lowStockProduct.id);
    assert.ok(lowItem);
    assert.equal(lowItem.stockStatus, 'LOW_STOCK');

    // 4. Product Profitability Report
    const profitRep = await reportService.getProductProfitabilityReport(tenant1.id, {});
    assert.ok(profitRep.total > 0);
    assert.ok(profitRep.products.length > 0);
    const soldProd = profitRep.products.find(p => p.productId === testProduct.id);
    assert.ok(soldProd);
    assert.equal(soldProd.totalQuantitySold, 20);
    assert.equal(soldProd.totalRevenue, 30000);
    assert.equal(soldProd.totalCogs, 12800);
    assert.equal(soldProd.grossProfit, 17200);
    assert.ok(soldProd.grossMarginPercent > 50);
  });

  test('7. Dashboard Advanced Inventory KPI Integration', async () => {
    const statsResult = await dashboardService.getStats(tenant1.id);
    const { stats } = statsResult;

    assert.ok(Number(stats.totalInventoryUnits) > 0);
    assert.ok(Number(stats.totalInventoryValuation) > 0);
    assert.ok(stats.lowStockCount >= 1);
  });
});
