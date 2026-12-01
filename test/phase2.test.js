import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import 'dotenv/config';
import { 
  sequelize, User, Product, Customer, Purchase, PurchaseItem, 
  Invoice, InvoiceItem, StockMovement 
} from '../src/models/index.js';
import customerService from '../src/services/customerService.js';
import purchaseService from '../src/services/purchaseService.js';
import stockService from '../src/services/stockService.js';
import billingService from '../src/services/billingService.js';
import reportService from '../src/services/reportService.js';
import dashboardService from '../src/services/dashboardService.js';

describe('Phase 2 - Basic Plan Features Verification', async () => {
  let tenant1;
  let tenant2;
  let product1;
  let product2;
  let createdCustomer;
  let createdPurchase;

  before(async () => {
    // Clean up any test users from prior runs
    await User.destroy({ where: { email: ['phase2_tenant1@example.com', 'phase2_tenant2@example.com'] } });

    // Create 2 separate tenants for tenant isolation testing
    tenant1 = await User.create({
      fullName: 'Phase 2 Tenant 1',
      email: 'phase2_tenant1@example.com',
      mobileNumber: '9111100001',
      password: 'test_password',
      role: 'USER'
    });

    tenant2 = await User.create({
      fullName: 'Phase 2 Tenant 2',
      email: 'phase2_tenant2@example.com',
      mobileNumber: '9111100002',
      password: 'test_password',
      role: 'USER'
    });

    // Create test products for tenant1
    product1 = await Product.create({
      userId: tenant1.id,
      productName: 'Organic Linen Fabric',
      productCode: 'LINEN-001',
      unit: 'Meters',
      purchasePrice: 200.00,
      sellingPrice: 450.00,
      stockQuantity: 20.00
    });

    product2 = await Product.create({
      userId: tenant1.id,
      productName: 'Cotton Thread Spool',
      productCode: 'THREAD-002',
      unit: 'Pcs',
      purchasePrice: 15.00,
      sellingPrice: 35.00,
      stockQuantity: 5.00
    });
  });

  after(async () => {
    // Teardown
    if (tenant1) await User.destroy({ where: { id: tenant1.id } });
    if (tenant2) await User.destroy({ where: { id: tenant2.id } });
    await sequelize.close();
  });

  test('1. Customer Management: CRUD, Search, and Duplicate Prevention', async () => {
    // Create customer for tenant 1
    createdCustomer = await customerService.createCustomer(tenant1.id, {
      customerName: 'Ananya Sharma',
      mobileNumber: '9876543210',
      email: 'ananya@example.com',
      address: 'Indiranagar, Bangalore'
    });

    assert.ok(createdCustomer.id, 'Customer ID should be generated');
    assert.equal(createdCustomer.customerName, 'Ananya Sharma');
    assert.equal(createdCustomer.mobileNumber, '9876543210');

    // Attempt to create duplicate customer with same mobile under Tenant 1 -> Should fail
    await assert.rejects(
      async () => {
        await customerService.createCustomer(tenant1.id, {
          customerName: 'Duplicate Ananya',
          mobileNumber: '9876543210'
        });
      },
      (err) => {
        assert.ok(err.message.includes('already exists') || err.message.includes('duplicate') || err.statusCode === 400);
        return true;
      },
      'Should reject duplicate customer mobile for same tenant'
    );

    // Tenant 2 CAN create a customer with the same mobile number (tenant isolation)
    const tenant2Cust = await customerService.createCustomer(tenant2.id, {
      customerName: 'Tenant 2 Client',
      mobileNumber: '9876543210'
    });
    assert.ok(tenant2Cust.id, 'Tenant 2 can use same phone number for their own separate customer list');

    // Search customers
    const searchRes = await customerService.searchCustomers(tenant1.id, 'Ananya');
    assert.equal(searchRes.length, 1);
    assert.equal(searchRes[0].id, createdCustomer.id);

    // Tenant isolation on search: Tenant 2 search should not return Tenant 1 customer
    const tenant2Search = await customerService.searchCustomers(tenant2.id, 'Ananya');
    assert.equal(tenant2Search.length, 0);

    // Update customer
    const updated = await customerService.updateCustomer(tenant1.id, createdCustomer.id, {
      customerName: 'Ananya Verma',
      address: 'Koramangala, Bangalore'
    });
    assert.equal(updated.customerName, 'Ananya Verma');
    assert.equal(updated.address, 'Koramangala, Bangalore');
  });

  test('2. Inward Purchase Entry: Atomic sequence, Stock Auto-Increment & Movement Logging', async () => {
    const initialStock = parseFloat(product1.stockQuantity); // 20.00

    // Record purchase of 15.5 meters of Organic Linen Fabric
    createdPurchase = await purchaseService.createPurchase(tenant1.id, {
      supplierName: 'Raymond Textiles Wholesale',
      purchaseDate: new Date(),
      paymentStatus: 'PAID',
      paymentMethod: 'Bank Transfer',
      notes: 'Batch #B-2026',
      items: [
        {
          productId: product1.id,
          quantity: 15.50,
          purchasePrice: 210.00
        }
      ]
    });

    assert.ok(createdPurchase.id, 'Purchase ID generated');
    assert.ok(createdPurchase.purchaseNumber.startsWith('PUR-'), 'Purchase number format PUR-YYMMDD-XXXX');
    assert.equal(createdPurchase.supplierName, 'Raymond Textiles Wholesale');
    assert.equal(parseFloat(createdPurchase.totalAmount), 15.50 * 210.00);

    // Verify product stock incremented in DB
    await product1.reload();
    const expectedStock = Number((initialStock + 15.50).toFixed(2));
    assert.equal(parseFloat(product1.stockQuantity), expectedStock);

    // Verify StockMovement record created
    const movement = await StockMovement.findOne({
      where: {
        userId: tenant1.id,
        productId: product1.id,
        referenceId: createdPurchase.id,
        movementType: 'PURCHASE_IN'
      }
    });

    assert.ok(movement, 'StockMovement of type PURCHASE_IN must exist');
    assert.equal(parseFloat(movement.quantity), 15.50);
    assert.equal(parseFloat(movement.previousStock), initialStock);
    assert.equal(parseFloat(movement.newStock), expectedStock);
  });

  test('3. Stock Management: Manual Adjustments (IN, DAMAGE) and Summary', async () => {
    await product1.reload();
    const currentStock = parseFloat(product1.stockQuantity); // 35.50

    // Manual In: +4.5 units (adjustment/found)
    const inResult = await stockService.adjustStock(tenant1.id, {
      productId: product1.id,
      movementType: 'MANUAL_IN',
      quantity: 4.50,
      reason: 'Physical inventory audit adjustment'
    });

    assert.equal(parseFloat(inResult.product.newStock), Number((currentStock + 4.50).toFixed(2))); // 40.00

    // Manual Damage: -2.0 units
    const dmgResult = await stockService.adjustStock(tenant1.id, {
      productId: product1.id,
      movementType: 'DAMAGE',
      quantity: 2.00,
      reason: 'Water spill damage in warehouse'
    });

    assert.equal(parseFloat(dmgResult.product.newStock), 38.00);

    // Attempting to deduct more than available -> Must reject
    await assert.rejects(
      async () => {
        await stockService.adjustStock(tenant1.id, {
          productId: product1.id,
          movementType: 'MANUAL_OUT',
          quantity: 1000.00,
          reason: 'Excess deduction'
        });
      },
      (err) => {
        assert.ok(err.message.includes('Insufficient stock') || err.statusCode === 400);
        return true;
      }
    );

    // Verify Stock Summary API
    const summary = await stockService.getStockSummary(tenant1.id);
    assert.equal(summary.totalProducts, 2);
    assert.ok(summary.totalStockUnits > 0);
    assert.ok(summary.stockValueAtPurchase > 0);
  });

  test('4. Billing POS with Customer Linking & Sale Stock Movement', async () => {
    await product1.reload();
    const stockBeforeSale = parseFloat(product1.stockQuantity); // 38.00

    // Bill 3.0 meters to Ananya Verma (createdCustomer)
    const invoice = await billingService.createInvoice(tenant1.id, {
      customerId: createdCustomer.id,
      customerName: createdCustomer.customerName,
      customerMobile: createdCustomer.mobileNumber,
      paymentMode: 'UPI',
      discount: 50.00,
      notes: 'Festive shopping',
      items: [
        {
          productId: product1.id,
          quantity: 3.00
        }
      ]
    });

    assert.ok(invoice.id);
    assert.equal(invoice.customerId, createdCustomer.id);
    const expectedTotal = (3.00 * 450.00) - 50.00; // 1350 - 50 = 1300
    assert.equal(parseFloat(invoice.grandTotal), expectedTotal);

    // Verify product stock decremented
    await product1.reload();
    assert.equal(parseFloat(product1.stockQuantity), stockBeforeSale - 3.00);

    // Verify customer purchase history updated
    const customerProfile = await customerService.getCustomerById(tenant1.id, createdCustomer.id);
    assert.equal(customerProfile.stats.totalInvoices, 1);
    assert.equal(customerProfile.stats.totalPurchases, expectedTotal);
    assert.equal(customerProfile.invoices.length, 1);
    assert.equal(customerProfile.invoices[0].id, invoice.id);

    // Verify StockMovement of type SALE_OUT was logged
    const saleMovement = await StockMovement.findOne({
      where: {
        userId: tenant1.id,
        productId: product1.id,
        referenceId: invoice.id,
        movementType: 'SALE_OUT'
      }
    });
    assert.ok(saleMovement, 'StockMovement of type SALE_OUT must exist');
    assert.equal(parseFloat(saleMovement.quantity), 3.00);
    assert.equal(parseFloat(saleMovement.newStock), stockBeforeSale - 3.00);
  });

  test('5. Purchase Cancellation with Inventory Reversal', async () => {
    await product1.reload();
    const stockBeforeCancel = parseFloat(product1.stockQuantity); // 35.00

    // Cancel createdPurchase (which added 15.50 units)
    const cancelled = await purchaseService.cancelPurchase(
      tenant1.id, 
      createdPurchase.id, 
      'Defective batch returned to supplier'
    );

    assert.equal(cancelled.paymentStatus, 'CANCELLED');

    // Verify stock was reversed (deducted 15.50)
    await product1.reload();
    assert.equal(parseFloat(product1.stockQuantity), Number((stockBeforeCancel - 15.50).toFixed(2)));

    // Verify StockMovement logged for PURCHASE_RETURN
    const returnMovement = await StockMovement.findOne({
      where: {
        userId: tenant1.id,
        productId: product1.id,
        referenceId: createdPurchase.id,
        movementType: 'PURCHASE_RETURN'
      }
    });
    assert.ok(returnMovement, 'PURCHASE_RETURN movement logged');
    assert.equal(parseFloat(returnMovement.quantity), 15.50);
  });

  test('6. Daily Sales Report & Dashboard Aggregation', async () => {
    const todayStr = new Date().toISOString().slice(0, 10);

    // Query Daily Sales Report
    const report = await reportService.getDailySalesReport(tenant1.id, { date: todayStr });

    assert.ok(report.summary, 'Report summary exists');
    assert.equal(report.summary.totalInvoices, 1);
    assert.equal(report.summary.totalSales, 1300.00);
    assert.equal(report.summary.totalDiscount, 50.00);
    assert.equal(report.paymentBreakdown.length, 1);
    assert.equal(report.paymentBreakdown[0].paymentMode, 'UPI');
    assert.equal(report.topProducts.length, 1);
    assert.equal(report.topProducts[0].productName, 'Organic Linen Fabric');
    assert.equal(report.invoices.length, 1);

    // Query Dashboard Stats
    const dashboard = await dashboardService.getStats(tenant1.id);
    assert.equal(dashboard.stats.totalBills, 1);
    assert.equal(dashboard.stats.totalCustomers, 1);
    assert.equal(dashboard.stats.todaySales, 1300.00);
    assert.equal(dashboard.stats.totalRevenue, 1300.00);
    assert.ok(dashboard.stats.totalProducts >= 2);
  });
});
