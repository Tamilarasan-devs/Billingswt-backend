import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import 'dotenv/config';
import {
  sequelize, User, Product, Customer, Supplier, Purchase, PurchaseItem,
  Invoice, InvoiceItem, SupplierPayment, SupplierPaymentAllocation,
  CustomerPayment, CustomerPaymentAllocation, CreditNote, FinancialAuditLog, BusinessProfile
} from '../src/models/index.js';
import supplierService from '../src/services/supplierService.js';
import supplierPaymentService from '../src/services/supplierPaymentService.js';
import purchaseService from '../src/services/purchaseService.js';
import customerService from '../src/services/customerService.js';
import customerPaymentService from '../src/services/customerPaymentService.js';
import billingService from '../src/services/billingService.js';
import reportService from '../src/services/reportService.js';
import dashboardService from '../src/services/dashboardService.js';
import { hasPermission, PERMISSIONS } from '../src/middlewares/permissionMiddleware.js';

describe('Phase 5 - Supplier Management, Customer Khata & Payment Collection Suite', async () => {
  let tenant1;
  let tenant2;
  let product1;
  let supplier1;
  let supplierClean;
  let purchaseUnpaid;
  let purchasePartial;
  let khataCustomer;

  before(async () => {
    await User.destroy({
      where: { email: ['phase5_tenant1@example.com', 'phase5_tenant2@example.com'] }
    });

    tenant1 = await User.create({
      fullName: 'Phase 5 Owner Tenant 1',
      email: 'phase5_tenant1@example.com',
      mobileNumber: '9700011111',
      password: 'test_password',
      role: 'USER'
    });

    tenant2 = await User.create({
      fullName: 'Phase 5 Owner Tenant 2',
      email: 'phase5_tenant2@example.com',
      mobileNumber: '9700022222',
      password: 'test_password',
      role: 'USER'
    });

    await BusinessProfile.upsert({
      userId: tenant1.id,
      businessName: 'Phase 5 Fabrics & Khata Store',
      phone: '9700011111',
      state: 'Karnataka',
      stateCode: '29',
      isGstEnabled: false
    });

    product1 = await Product.create({
      userId: tenant1.id,
      productName: 'Silk Saree Wholesale',
      productCode: 'SILK-001',
      sku: 'SKU-SILK-001',
      price: 1000,
      sellingPrice: 1000,
      purchasePrice: 500,
      averageCost: 500,
      stockQuantity: 100,
      unit: 'PIECES'
    });
  });

  after(async () => {
    if (tenant1) {
      await CustomerPaymentAllocation.destroy({ where: { userId: tenant1.id } });
      await CustomerPayment.destroy({ where: { userId: tenant1.id } });
      await SupplierPaymentAllocation.destroy({ where: { userId: tenant1.id } });
      await SupplierPayment.destroy({ where: { userId: tenant1.id } });
      await CreditNote.destroy({ where: { userId: tenant1.id } });
      await Invoice.destroy({ where: { userId: tenant1.id } });
      await Purchase.destroy({ where: { userId: tenant1.id } });
      await Supplier.destroy({ where: { userId: tenant1.id } });
      await Customer.destroy({ where: { userId: tenant1.id } });
      await Product.destroy({ where: { userId: tenant1.id } });
      await FinancialAuditLog.destroy({ where: { userId: tenant1.id } });
      await User.destroy({ where: { id: tenant1.id } });
    }
    if (tenant2) {
      await Supplier.destroy({ where: { userId: tenant2.id } });
      await Customer.destroy({ where: { userId: tenant2.id } });
      await User.destroy({ where: { id: tenant2.id } });
    }
  });

  test('1. Supplier CRUD, Duplicate Guard, Tenant Isolation & Safe Deactivation', async () => {
    supplier1 = await supplierService.createSupplier(tenant1.id, {
      supplierName: 'Ramesh Mills',
      businessName: 'Ramesh Textiles Co',
      mobileNumber: '9988001122',
      gstin: '29ABCDE1234F1Z5',
      state: 'Karnataka',
      openingBalance: 1000.00
    });

    assert.equal(supplier1.supplierName, 'Ramesh Mills');
    assert.equal(Number(supplier1.openingBalance), 1000);
    assert.equal(supplier1.stateCode, '29');

    // Duplicate mobile under same tenant blocked
    await assert.rejects(
      () => supplierService.createSupplier(tenant1.id, {
        supplierName: 'Duplicate Ramesh',
        mobileNumber: '9988001122'
      }),
      /already exists/i
    );

    // Identical mobile under Tenant 2 succeeds (tenant isolation)
    const t2Sup = await supplierService.createSupplier(tenant2.id, {
      supplierName: 'Tenant 2 Vendor',
      mobileNumber: '9988001122'
    });
    assert.ok(t2Sup.id);

    // Update supplier (note: openingBalance is protected from silent edit)
    const updated = await supplierService.updateSupplier(tenant1.id, supplier1.id, {
      city: 'Surat',
      openingBalance: 99999 // must be ignored during regular profile update
    });
    assert.equal(updated.city, 'Surat');
    assert.equal(Number(updated.openingBalance), 1000);

    // Supplier without purchases/payments deletes permanently
    supplierClean = await supplierService.createSupplier(tenant1.id, {
      supplierName: 'Temp Unused Vendor',
      mobileNumber: '9988009999'
    });
    const delRes = await supplierService.deleteOrDeactivateSupplier(tenant1.id, supplierClean.id);
    assert.equal(delRes.mode, 'DELETED');
  });

  test('2. Purchase + Supplier Integration, Partial Payment, Idempotency & Outstanding Calculation', async () => {
    // Purchase 1: ₹5,000 UNPAID (10 qty @ ₹500)
    purchaseUnpaid = await purchaseService.createPurchase(tenant1.id, {
      supplierId: supplier1.id,
      supplierInvoiceNumber: 'RM-INV-101',
      paymentStatus: 'UNPAID',
      paidAmount: 0,
      idempotencyKey: 'pur-idemp-001',
      items: [{ productId: product1.id, quantity: 10, purchasePrice: 500 }]
    });

    assert.equal(purchaseUnpaid.paymentStatus, 'UNPAID');
    assert.equal(Number(purchaseUnpaid.totalAmount), 5000);
    assert.equal(Number(purchaseUnpaid.paidAmount), 0);
    assert.equal(Number(purchaseUnpaid.outstandingAmount), 5000);

    // Duplicate retry with same idempotencyKey returns existing record without doubling stock/balance
    const retriedPur = await purchaseService.createPurchase(tenant1.id, {
      supplierId: supplier1.id,
      supplierInvoiceNumber: 'RM-INV-101',
      paymentStatus: 'UNPAID',
      paidAmount: 0,
      idempotencyKey: 'pur-idemp-001',
      items: [{ productId: product1.id, quantity: 10, purchasePrice: 500 }]
    });
    assert.equal(retriedPur.id, purchaseUnpaid.id);

    // Purchase 2: ₹3,000 PARTIALLY_PAID with ₹1,000 paid immediately
    purchasePartial = await purchaseService.createPurchase(tenant1.id, {
      supplierId: supplier1.id,
      supplierInvoiceNumber: 'RM-INV-102',
      paidAmount: 1000,
      paymentMethod: 'UPI',
      items: [{ productId: product1.id, quantity: 6, purchasePrice: 500 }]
    });

    assert.equal(purchasePartial.paymentStatus, 'PARTIALLY_PAID');
    assert.equal(Number(purchasePartial.totalAmount), 3000);
    assert.equal(Number(purchasePartial.paidAmount), 1000);
    assert.equal(Number(purchasePartial.outstandingAmount), 2000);

    // Supplier Outstanding = Opening(1000) + PUR1(5000) + PUR2(3000) - PAY_INIT(1000) = 8000
    const detail = await supplierService.getSupplierById(tenant1.id, supplier1.id);
    assert.equal(detail.metrics.openingBalance, 1000);
    assert.equal(detail.metrics.totalPurchases, 8000);
    assert.equal(detail.metrics.totalPaid, 1000);
    assert.equal(detail.metrics.outstandingBalance, 8000);

    // Deleting a supplier with financial history only deactivates safely
    const deactRes = await supplierService.deleteOrDeactivateSupplier(tenant1.id, supplier1.id);
    assert.equal(deactRes.mode, 'DEACTIVATED');
    assert.equal(deactRes.supplier.isActive, false);
  });

  test('3. Supplier Payment Allocation, Idempotency, Overpayment Guard & Reversal', async () => {
    // Pay ₹4,500 allocated ₹2,500 to purchaseUnpaid (due 5000 -> 2500 PARTIALLY_PAID) and ₹2,000 to purchasePartial (due 2000 -> 0 PAID)
    const pay = await supplierPaymentService.recordPayment(tenant1.id, {
      supplierId: supplier1.id,
      amount: 4500,
      paymentMethod: 'Bank Transfer',
      transactionReference: 'UTR998877',
      idempotencyKey: 'spay-idemp-001',
      allocations: [
        { purchaseId: purchaseUnpaid.id, amount: 2500 },
        { purchaseId: purchasePartial.id, amount: 2000 }
      ]
    });

    assert.ok(pay.paymentNumber.startsWith('SPAY-'));
    assert.equal(Number(pay.allocatedAmount), 4500);
    assert.equal(Number(pay.unallocatedAmount), 0);

    // Idempotent retry returns exact same payment
    const retryPay = await supplierPaymentService.recordPayment(tenant1.id, {
      supplierId: supplier1.id,
      amount: 4500,
      idempotencyKey: 'spay-idemp-001',
      allocations: [{ purchaseId: purchaseUnpaid.id, amount: 2500 }]
    });
    assert.equal(retryPay.id, pay.id);

    const refreshedUnpaid = await Purchase.findByPk(purchaseUnpaid.id);
    const refreshedPartial = await Purchase.findByPk(purchasePartial.id);
    assert.equal(refreshedUnpaid.paymentStatus, 'PARTIALLY_PAID');
    assert.equal(Number(refreshedUnpaid.outstandingAmount), 2500);
    assert.equal(refreshedPartial.paymentStatus, 'PAID');
    assert.equal(Number(refreshedPartial.outstandingAmount), 0);

    // Over-allocation guard: trying to allocate ₹3000 to purchaseUnpaid (remaining 2500) must fail
    await assert.rejects(
      () => supplierPaymentService.recordPayment(tenant1.id, {
        supplierId: supplier1.id,
        amount: 3000,
        allocations: [{ purchaseId: purchaseUnpaid.id, amount: 3000 }]
      }),
      /exceeds purchase.*remaining balance/i
    );

    // Payment Reversal preserves record and restores balances
    const reversed = await supplierPaymentService.reversePayment(tenant1.id, pay.id, { reason: 'NEFT returned' });
    assert.equal(reversed.status, 'REVERSED');

    const postRevUnpaid = await Purchase.findByPk(purchaseUnpaid.id);
    const postRevPartial = await Purchase.findByPk(purchasePartial.id);
    assert.equal(postRevUnpaid.paymentStatus, 'UNPAID');
    assert.equal(Number(postRevUnpaid.outstandingAmount), 5000);
    assert.equal(postRevPartial.paymentStatus, 'PARTIALLY_PAID');
    assert.equal(Number(postRevPartial.outstandingAmount), 2000);

    // Supplier Outstanding is back to ₹8,000
    const detail = await supplierService.getSupplierById(tenant1.id, supplier1.id);
    assert.equal(detail.metrics.outstandingBalance, 8000);

    // Supplier Statement reconciles
    const stmt = await supplierService.getSupplierStatement(tenant1.id, supplier1.id);
    assert.equal(stmt.summary.closingBalance, 8000);
    assert.ok(stmt.ledger.some(e => e.type === 'PAYMENT_REVERSAL'));
  });

  test('4. Customer Credit Sales, Walk-in Guard, Credit Limit & Payment Status', async () => {
    khataCustomer = await customerService.createCustomer(tenant1.id, {
      customerName: 'Sita Boutique',
      mobileNumber: '9811122233',
      openingBalance: 500,
      creditLimit: 8000,
      creditStatus: 'ACTIVE'
    });

    // 1. Walk-in billing continues working normally
    const walkInBill = await billingService.createInvoice(tenant1.id, {
      customerName: 'Walk-in Guest',
      customerMobile: '9999999999',
      paymentMode: 'Cash',
      items: [{ productId: product1.id, quantity: 1, unitPrice: 1000 }]
    });
    assert.equal(walkInBill.paymentStatus, 'PAID');
    assert.equal(Number(walkInBill.outstandingAmount), 0);

    // 2. Credit sale without valid customer MUST fail
    await assert.rejects(
      () => billingService.createInvoice(tenant1.id, {
        customerName: 'Unknown Person',
        customerMobile: '9000000001',
        paymentMode: 'Credit',
        paidAmount: 0,
        items: [{ productId: product1.id, quantity: 2, unitPrice: 1000 }]
      }),
      /requires selecting a valid registered customer/i
    );

    // 3. Invoice A: ₹2,000 DUE (paid 0)
    const invA = await billingService.createInvoice(tenant1.id, {
      customerId: khataCustomer.id,
      customerName: khataCustomer.customerName,
      customerMobile: khataCustomer.mobileNumber,
      paymentMode: 'Credit',
      paidAmount: 0,
      items: [{ productId: product1.id, quantity: 2, unitPrice: 1000 }]
    });
    assert.equal(invA.paymentStatus, 'DUE');
    assert.equal(Number(invA.outstandingAmount), 2000);

    // 4. Invoice B: ₹3,000 DUE (paid 0)
    const invB = await billingService.createInvoice(tenant1.id, {
      customerId: khataCustomer.id,
      customerName: khataCustomer.customerName,
      customerMobile: khataCustomer.mobileNumber,
      paymentMode: 'Credit',
      paidAmount: 0,
      items: [{ productId: product1.id, quantity: 3, unitPrice: 1000 }]
    });
    assert.equal(invB.paymentStatus, 'DUE');

    // 5. Invoice C: ₹1,000 DUE (paid 0)
    const invC = await billingService.createInvoice(tenant1.id, {
      customerId: khataCustomer.id,
      customerName: khataCustomer.customerName,
      customerMobile: khataCustomer.mobileNumber,
      paymentMode: 'Credit',
      paidAmount: 0,
      items: [{ productId: product1.id, quantity: 1, unitPrice: 1000 }]
    });
    assert.equal(invC.paymentStatus, 'DUE');

    // Current Khata balance: Opening(500) + A(2000) + B(3000) + C(1000) = 6,500; Credit Limit = 8,000
    // Trying another credit sale of ₹2,000 (projected 8,500 > 8,000) MUST fail!
    await assert.rejects(
      () => billingService.createInvoice(tenant1.id, {
        customerId: khataCustomer.id,
        customerName: khataCustomer.customerName,
        customerMobile: khataCustomer.mobileNumber,
        paymentMode: 'Credit',
        paidAmount: 0,
        items: [{ productId: product1.id, quantity: 2, unitPrice: 1000 }]
      }),
      /Credit limit exceeded/i
    );

    // Partial Sale Test: Total ₹2,000, Paid ₹1,000 -> PARTIALLY_PAID (projected balance 7,500 <= 8,000 succeeds)
    const invD = await billingService.createInvoice(tenant1.id, {
      customerId: khataCustomer.id,
      customerName: khataCustomer.customerName,
      customerMobile: khataCustomer.mobileNumber,
      paymentMode: 'Cash',
      paidAmount: 1000,
      items: [{ productId: product1.id, quantity: 2, unitPrice: 1000 }]
    });
    assert.equal(invD.paymentStatus, 'PARTIALLY_PAID');
    assert.equal(Number(invD.paidAmount), 1000);
    assert.equal(Number(invD.outstandingAmount), 1000);

    // Multi-Invoice Allocation Example from Spec:
    // Pay ₹4,000: allocate ₹2,000 to Invoice A and ₹2,000 to Invoice B
    const multiPay = await customerPaymentService.recordPayment(tenant1.id, {
      customerId: khataCustomer.id,
      amount: 4000,
      paymentMethod: 'UPI',
      allocations: [
        { invoiceId: invA.id, amount: 2000 },
        { invoiceId: invB.id, amount: 2000 }
      ]
    });

    assert.equal(Number(multiPay.allocatedAmount), 4000);
    const checkA = await Invoice.findByPk(invA.id);
    const checkB = await Invoice.findByPk(invB.id);
    const checkC = await Invoice.findByPk(invC.id);
    assert.equal(checkA.paymentStatus, 'PAID');
    assert.equal(Number(checkA.outstandingAmount), 0);
    assert.equal(checkB.paymentStatus, 'PARTIALLY_PAID');
    assert.equal(Number(checkB.outstandingAmount), 1000);
    assert.equal(checkC.paymentStatus, 'DUE');
    assert.equal(Number(checkC.outstandingAmount), 1000);

    // Customer Advance Payment & Later Allocation:
    const advPay = await customerPaymentService.recordPayment(tenant1.id, {
      customerId: khataCustomer.id,
      amount: 1500,
      paymentMethod: 'Cash',
      notes: 'Advance deposit'
    });
    assert.equal(Number(advPay.allocatedAmount), 0);
    assert.equal(Number(advPay.unallocatedAmount), 1500);

    // Apply ₹1,000 of advance to Invoice C
    const appliedAdv = await customerPaymentService.allocateAdvance(tenant1.id, advPay.id, [
      { invoiceId: invC.id, amount: 1000 }
    ]);
    assert.equal(Number(appliedAdv.allocatedAmount), 1000);
    assert.equal(Number(appliedAdv.unallocatedAmount), 500);
    const checkCAfter = await Invoice.findByPk(invC.id);
    assert.equal(checkCAfter.paymentStatus, 'PAID');
    assert.equal(Number(checkCAfter.outstandingAmount), 0);

    // Cancel Invoice D (which had ₹1,000 paid) -> Credit Note + ₹1,000 released as unallocated advance
    await billingService.cancelInvoice(tenant1.id, invD.id, 'Customer changed order');
    const checkDAfter = await Invoice.findByPk(invD.id);
    assert.equal(checkDAfter.paymentStatus, 'CANCELLED');
    assert.equal(Number(checkDAfter.outstandingAmount), 0);

    // Reverse multiPay -> Inv A returns to DUE (2000), Inv B returns to DUE (3000)
    await customerPaymentService.reversePayment(tenant1.id, multiPay.id, { reason: 'Wrong customer credit' });
    const postRevA = await Invoice.findByPk(invA.id);
    assert.equal(postRevA.paymentStatus, 'DUE');
    assert.equal(Number(postRevA.outstandingAmount), 2000);

    // Verify Khata Ledger Summary matches Detail Summary identically!
    const custDetail = await customerService.getCustomerById(tenant1.id, khataCustomer.id);
    const khataLedger = await customerService.getCustomerLedger(tenant1.id, khataCustomer.id);
    assert.equal(custDetail.metrics.outstandingBalance, khataLedger.summary.currentOutstandingBalance);
    // Expected Balance: Opening(500) + Active Inv A(2000) + Inv B(3000) + Inv C(1000) - Inv D Cash(1000) - AdvPay(1500) = 4000
    assert.equal(custDetail.metrics.outstandingBalance, 4000);
  });

  test('5. Decimal Precision, Concurrent Payment Safety, Permissions & Reports', async () => {
    const decimalCust = await customerService.createCustomer(tenant1.id, {
      customerName: 'Decimal Precision Buyer',
      mobileNumber: '9822233344'
    });

    const decInv = await billingService.createInvoice(tenant1.id, {
      customerId: decimalCust.id,
      customerName: decimalCust.customerName,
      customerMobile: decimalCust.mobileNumber,
      paymentMode: 'Credit',
      paidAmount: 0,
      items: [{ productId: product1.id, quantity: 0.1, unitPrice: 1000 }] // ₹100.00
    });

    // Two concurrent payments of ₹60.00 on a ₹100.00 invoice: one MUST succeed and one MUST be blocked by lock + remaining due guard
    const concurrentResults = await Promise.allSettled([
      customerPaymentService.recordPayment(tenant1.id, {
        customerId: decimalCust.id,
        invoiceId: decInv.id,
        amount: 60.00
      }),
      customerPaymentService.recordPayment(tenant1.id, {
        customerId: decimalCust.id,
        invoiceId: decInv.id,
        amount: 60.00
      })
    ]);

    const fulfilled = concurrentResults.filter(r => r.status === 'fulfilled');
    const rejected = concurrentResults.filter(r => r.status === 'rejected');
    assert.equal(fulfilled.length, 1);
    assert.equal(rejected.length, 1);

    // Exact decimal final settlement ₹33.33 + ₹6.67 = ₹40.00
    await customerPaymentService.recordPayment(tenant1.id, {
      customerId: decimalCust.id,
      invoiceId: decInv.id,
      amount: 33.33
    });
    await customerPaymentService.recordPayment(tenant1.id, {
      customerId: decimalCust.id,
      invoiceId: decInv.id,
      amount: 6.67
    });

    const settledInv = await Invoice.findByPk(decInv.id);
    assert.equal(settledInv.paymentStatus, 'PAID');
    assert.equal(Number(settledInv.paidAmount), 100);
    assert.equal(Number(settledInv.outstandingAmount), 0);

    // Financial Permissions Check
    const restrictedCashier = { role: 'CASHIER', permissions: [PERMISSIONS.VIEW_CUSTOMERS, PERMISSIONS.RECORD_CUSTOMER_PAYMENT] };
    assert.equal(hasPermission(restrictedCashier, PERMISSIONS.RECORD_CUSTOMER_PAYMENT), true);
    assert.equal(hasPermission(restrictedCashier, PERMISSIONS.REVERSE_PAYMENT), false);
    assert.equal(hasPermission(restrictedCashier, PERMISSIONS.ADJUST_OPENING_BALANCE), false);
    assert.equal(hasPermission(tenant1, PERMISSIONS.REVERSE_PAYMENT), true);

    // Reports & Dashboard Consistency
    const custOut = await reportService.getCustomerOutstandingReport(tenant1.id, {});
    assert.ok(custOut.summary.totalOutstanding >= 4000);
    const supOut = await reportService.getSupplierOutstandingReport(tenant1.id, {});
    assert.ok(supOut.summary.totalOutstanding >= 8000);

    const dash = await dashboardService.getStats(tenant1.id);
    assert.equal(dash.stats.totalCustomerOutstanding, custOut.summary.totalOutstanding);
    assert.equal(dash.stats.totalSupplierOutstanding, supOut.summary.totalOutstanding);

    // Tenant 2 Isolation
    const t2Dash = await dashboardService.getStats(tenant2.id);
    assert.equal(t2Dash.stats.totalCustomerOutstanding, 0);
    assert.equal(t2Dash.stats.totalSupplierOutstanding, 0);
  });
});
