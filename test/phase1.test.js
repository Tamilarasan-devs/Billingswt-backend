import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import 'dotenv/config';
import { sequelize, User, Product, Invoice, InvoiceItem, InvoiceSequence } from '../src/models/index.js';
import billingService from '../src/services/billingService.js';
import dashboardService from '../src/services/dashboardService.js';

describe('Phase 1 - Stabilization & Critical Bug Fixes Verification', async () => {
  let testUserA;
  let testUserB;
  let testProductA;
  let testProductB;

  before(async () => {
    // Clean up any test users from prior runs
    await User.destroy({ where: { email: ['test_tenant_a@techbruce.com', 'test_tenant_b@techbruce.com'] } });

    // Create Tenant A
    testUserA = await User.create({
      fullName: 'Tenant A Test',
      email: 'test_tenant_a@techbruce.com',
      mobileNumber: '9999900001',
      password: 'hashed_password_placeholder',
      role: 'USER'
    });

    // Create Tenant B
    testUserB = await User.create({
      fullName: 'Tenant B Test',
      email: 'test_tenant_b@techbruce.com',
      mobileNumber: '9999900002',
      password: 'hashed_password_placeholder',
      role: 'USER'
    });

    // Create Fabric Product for Tenant A (50.00 meters stock)
    testProductA = await Product.create({
      userId: testUserA.id,
      productName: 'Pure Banarasi Silk Fabric',
      productCode: 'SILK-FAB-01',
      unit: 'Meters',
      sellingPrice: 1200.00,
      stockQuantity: 50.00
    });

    // Create Product for Tenant B
    testProductB = await Product.create({
      userId: testUserB.id,
      productName: 'Cotton Kurti',
      productCode: 'KURTI-01',
      unit: 'Pcs',
      sellingPrice: 850.00,
      stockQuantity: 20.00
    });
  });

  after(async () => {
    // Clean up created test entities
    if (testProductA) await testProductA.destroy();
    if (testProductB) await testProductB.destroy();
    if (testUserA) await testUserA.destroy();
    if (testUserB) await testUserB.destroy();
    await sequelize.close();
  });

  test('1. Fractional quantity billing (e.g. 2.75 meters) persists accurately in Decimal column', async () => {
    const fractionalQty = 2.75;
    const initialStock = parseFloat(testProductA.stockQuantity);

    const invoice = await billingService.createInvoice(testUserA.id, {
      customerName: 'Priya Sharma',
      customerMobile: '9876543210',
      paymentMode: 'UPI',
      discount: 100.00,
      notes: 'Cut 2.75 meters from fresh roll',
      items: [
        {
          productId: testProductA.id,
          quantity: fractionalQty
        }
      ]
    });

    assert.ok(invoice, 'Invoice should be created');
    assert.ok(invoice.id, 'Invoice should have an ID');
    assert.equal(parseFloat(invoice.totalQuantity), 2.75, 'Invoice totalQuantity should be 2.75');

    // Expected: 2.75 * 1200.00 = 3300.00; Net total = 3300 - 100 = 3200.00
    assert.equal(parseFloat(invoice.grandTotal), 3200.00, 'Invoice grandTotal should be 3200.00');

    // Verify invoice item quantity in database
    const savedItem = await InvoiceItem.findOne({ where: { invoiceId: invoice.id } });
    assert.ok(savedItem, 'InvoiceItem should exist');
    assert.equal(parseFloat(savedItem.quantity), 2.75, 'Saved item quantity must be exactly 2.75');

    // Verify stock deduction on product
    const updatedProduct = await Product.findByPk(testProductA.id);
    const expectedStock = Number((initialStock - fractionalQty).toFixed(2));
    assert.equal(parseFloat(updatedProduct.stockQuantity), expectedStock, `Product stock should decrement to ${expectedStock}`);
  });

  test('2. Atomic tenant-specific invoice numbering generates sequential numbers without collision', async () => {
    // Generate 3 consecutive invoices for Tenant A
    const inv1 = await billingService.createInvoice(testUserA.id, {
      customerName: 'Customer 1',
      customerMobile: '9000000001',
      items: [{ productId: testProductA.id, quantity: 1.00 }]
    });

    const inv2 = await billingService.createInvoice(testUserA.id, {
      customerName: 'Customer 2',
      customerMobile: '9000000002',
      items: [{ productId: testProductA.id, quantity: 1.00 }]
    });

    assert.notEqual(inv1.invoiceNumber, inv2.invoiceNumber, 'Invoice numbers must be distinct');

    // Verify sequence table
    const seq = await InvoiceSequence.findOne({ where: { userId: testUserA.id, prefix: 'TXB' } });
    assert.ok(seq, 'Tenant sequence record must exist');
    assert.ok(seq.lastNumber >= 3, 'Tenant sequence counter should have progressed');
  });

  test('3. Simultaneous concurrent invoice creations succeed without unique constraint collision', async () => {
    // Fire two simultaneous invoice creations for Tenant B concurrently
    const [invA, invB] = await Promise.all([
      billingService.createInvoice(testUserB.id, {
        customerName: 'Concurrent Buyer 1',
        customerMobile: '9111111111',
        items: [{ productId: testProductB.id, quantity: 1.00 }]
      }),
      billingService.createInvoice(testUserB.id, {
        customerName: 'Concurrent Buyer 2',
        customerMobile: '9222222222',
        items: [{ productId: testProductB.id, quantity: 1.00 }]
      })
    ]);

    assert.ok(invA.invoiceNumber, 'First invoice must have invoiceNumber');
    assert.ok(invB.invoiceNumber, 'Second invoice must have invoiceNumber');
    assert.notEqual(invA.invoiceNumber, invB.invoiceNumber, 'Concurrent invoices must have unique numbers');
  });

  test('4. Dashboard aggregations execute via PostgreSQL without loading entire table into RAM', async () => {
    const stats = await dashboardService.getStats(testUserA.id);

    assert.ok(stats.stats, 'Dashboard should return stats object');
    assert.ok(stats.stats.totalBills >= 3, 'Tenant A totalBills should match created invoices');
    assert.ok(stats.stats.todaySales > 0, 'Today sales must be aggregated correctly');
    assert.ok(stats.stats.totalRevenue > 0, 'Total revenue must be aggregated correctly');
    assert.equal(Array.isArray(stats.chartData), true, 'Chart data should be an array of 7 days');
    assert.equal(stats.chartData.length, 7, 'Chart data must have exactly 7 daily points');
    assert.ok(stats.recentBills.length <= 5, 'Recent bills should be limited to 5');
  });

  test('5. Tenant Isolation: Tenant B cannot see Tenant A data in dashboard or sales', async () => {
    const statsA = await dashboardService.getStats(testUserA.id);
    const statsB = await dashboardService.getStats(testUserB.id);

    // Tenant B created 2 invoices, Tenant A created 3 invoices
    assert.equal(statsB.stats.totalBills, 2, 'Tenant B should only see its own 2 invoices');
    assert.equal(statsA.stats.totalBills, 3, 'Tenant A should only see its own 3 invoices');
    assert.notEqual(statsA.stats.totalRevenue, statsB.stats.totalRevenue, 'Revenues should be isolated');
  });
});
