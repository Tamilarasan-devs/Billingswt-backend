import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import 'dotenv/config';
import { 
  sequelize, User, Product, Customer, Invoice, InvoiceItem, 
  CreditNote, CreditNoteItem, BusinessProfile, StockMovement 
} from '../src/models/index.js';
import gstService from '../src/services/gstService.js';
import billingService from '../src/services/billingService.js';
import businessService from '../src/services/businessService.js';
import reportService from '../src/services/reportService.js';

describe('Phase 3 - GST Billing & Tax Management Verification', async () => {
  let tenant;
  let customer;
  let productCloth;
  let productYarn;
  let createdGstInvoice;
  let createdNonGstInvoice;

  before(async () => {
    // Clean up test user
    await User.destroy({ where: { email: 'phase3_gst_tester@example.com' } });

    tenant = await User.create({
      fullName: 'GST Master Tenant',
      email: 'phase3_gst_tester@example.com',
      mobileNumber: '9900088000',
      password: 'test_password',
      role: 'USER'
    });

    // Configure tenant business profile with GST
    await BusinessProfile.upsert({
      userId: tenant.id,
      businessName: 'Apex Textiles & Fabrics Ltd',
      phone: '9900088000',
      email: 'billing@apextextiles.com',
      address: '12 Commercial Street, Bangalore',
      city: 'Bangalore',
      state: 'Karnataka',
      stateCode: '29',
      pincode: '560001',
      isGstEnabled: true,
      gstin: '29ABCDE1234F1Z5',
      gstRegistrationType: 'REGULAR',
      defaultTaxRate: 5.0,
      gstInvoicePrefix: 'GST'
    });

    // Create customer
    customer = await Customer.create({
      userId: tenant.id,
      customerName: 'Chennai Garments Wholesaler',
      mobileNumber: '9844455555',
      email: 'chennaigarments@example.com',
      address: 'Anna Salai, Chennai, Tamil Nadu'
    });

    // Create products with HSN & GST rates
    productCloth = await Product.create({
      userId: tenant.id,
      productName: 'Mercerized Cotton Fabric',
      productCode: 'FAB-COTTON-01',
      hsnCode: '5208',
      gstRate: 5.0,
      taxInclusive: true,
      unit: 'Meters',
      purchasePrice: 120.00,
      sellingPrice: 210.00,
      stockQuantity: 100.00
    });

    productYarn = await Product.create({
      userId: tenant.id,
      productName: 'Premium Silk Yarn Spool',
      productCode: 'YARN-SILK-01',
      hsnCode: '5004',
      gstRate: 18.0,
      taxInclusive: false,
      unit: 'Spools',
      purchasePrice: 400.00,
      sellingPrice: 600.00,
      stockQuantity: 50.00
    });
  });

  after(async () => {
    if (tenant) {
      await User.destroy({ where: { id: tenant.id } });
    }
  });

  // 1. GST Calculation Engine Tests
  await test('1. gstService: GSTIN format and state code validation', () => {
    assert.equal(gstService.isValidGSTIN('29ABCDE1234F1Z5'), true);
    assert.equal(gstService.isValidGSTIN('33AAAAA0000A1Z5'), true);
    assert.equal(gstService.isValidGSTIN('INVALID_GSTIN'), false);
    assert.equal(gstService.isValidGSTIN('29ABCDE1234F1Z'), false);

    assert.equal(gstService.getStateCode('29ABCDE1234F1Z5'), '29');
    assert.equal(gstService.getStateName('29'), 'Karnataka');
    assert.equal(gstService.getStateName('33'), 'Tamil Nadu');
  });

  await test('2. gstService: Intra-state 50/50 CGST+SGST split with penny rounding', () => {
    const calc = gstService.calculateGST({
      sellerProfile: {
        isGstEnabled: true,
        gstRegistrationType: 'REGULAR',
        state: 'Karnataka',
        stateCode: '29'
      },
      placeOfSupply: 'Karnataka',
      items: [
        {
          quantity: 2,
          unitPrice: 1000.00, // Gross 2000
          discount: 0,
          gstRate: 18,
          taxInclusive: false
        }
      ],
      invoiceDiscount: 0
    });

    assert.equal(calc.isInterState, false);
    assert.equal(calc.taxableAmount, 2000.00);
    assert.equal(calc.cgstAmount, 180.00);
    assert.equal(calc.sgstAmount, 180.00);
    assert.equal(calc.igstAmount, 0.00);
    assert.equal(calc.totalTaxAmount, 360.00);
    assert.equal(calc.grandTotal, 2360.00);
  });

  await test('3. gstService: Inter-state IGST calculation and tax-inclusive math', () => {
    // 1 item @ 105.00 tax-inclusive with 5% GST
    // Taxable = 105 / 1.05 = 100.00, Tax = 5.00
    const calc = gstService.calculateGST({
      sellerProfile: {
        isGstEnabled: true,
        gstRegistrationType: 'REGULAR',
        state: 'Karnataka',
        stateCode: '29'
      },
      placeOfSupply: 'Tamil Nadu',
      items: [
        {
          quantity: 1,
          unitPrice: 105.00,
          discount: 0,
          gstRate: 5,
          taxInclusive: true
        }
      ],
      invoiceDiscount: 0
    });

    assert.equal(calc.isInterState, true);
    assert.equal(calc.taxableAmount, 100.00);
    assert.equal(calc.cgstAmount, 0.00);
    assert.equal(calc.sgstAmount, 0.00);
    assert.equal(calc.igstAmount, 5.00);
    assert.equal(calc.totalTaxAmount, 5.00);
    assert.equal(calc.grandTotal, 105.00);
  });

  await test('4. gstService: Prorated bill discount distribution across items', () => {
    const calc = gstService.calculateGST({
      sellerProfile: {
        isGstEnabled: true,
        gstRegistrationType: 'REGULAR',
        state: 'Karnataka',
        stateCode: '29'
      },
      placeOfSupply: 'Karnataka',
      items: [
        {
          quantity: 1,
          unitPrice: 1000.00,
          discount: 0,
          gstRate: 18,
          taxInclusive: false
        },
        {
          quantity: 1,
          unitPrice: 1000.00,
          discount: 0,
          gstRate: 5,
          taxInclusive: false
        }
      ],
      invoiceDiscount: 200.00 // 200 distributed evenly 100 each
    });

    // Net gross: Item 1 = 900 (18% GST -> 162 tax), Item 2 = 900 (5% GST -> 45 tax)
    assert.equal(calc.taxableAmount, 1800.00);
    assert.equal(calc.totalTaxAmount, 207.00);
    assert.equal(calc.grandTotal, 2007.00);
  });

  await test('5. gstService: Composition dealer charges 0 separate GST', () => {
    const calc = gstService.calculateGST({
      sellerProfile: {
        isGstEnabled: true,
        gstRegistrationType: 'COMPOSITION',
        state: 'Karnataka',
        stateCode: '29'
      },
      placeOfSupply: 'Karnataka',
      items: [
        {
          quantity: 1,
          unitPrice: 500.00,
          discount: 0,
          gstRate: 18,
          taxInclusive: false
        }
      ],
      invoiceDiscount: 0
    });

    assert.equal(calc.totalTaxAmount, 0.00);
    assert.equal(calc.grandTotal, 500.00);
  });

  // 2. Invoice Creation & Statutory Database Verification
  await test('6. billingService: Create GST Invoice with full statutory tax snapshot', async () => {
    const invoicePayload = {
      customerId: customer.id,
      customerName: customer.customerName,
      customerMobile: customer.mobileNumber,
      paymentMode: 'UPI',
      discount: 20.00,
      notes: 'GST Tax Invoice Verification',
      isGstInvoice: true,
      placeOfSupply: 'Tamil Nadu', // Inter-state IGST test
      buyerGstin: '33AAAAA0000A1Z5',
      items: [
        {
          productId: productCloth.id,
          quantity: 10, // 10 * 210 = 2100 inclusive of 5% GST
          unitPrice: 210.00,
          hsnCode: '5208',
          gstRate: 5.0,
          taxInclusive: true
        },
        {
          productId: productYarn.id,
          quantity: 2, // 2 * 600 = 1200 exclusive of 18% GST
          unitPrice: 600.00,
          hsnCode: '5004',
          gstRate: 18.0,
          taxInclusive: false
        }
      ]
    };

    createdGstInvoice = await billingService.createInvoice(tenant.id, invoicePayload);

    assert.ok(createdGstInvoice.id);
    assert.match(createdGstInvoice.invoiceNumber, /^GST-\d{6}-\d{4}$/);
    assert.equal(createdGstInvoice.isGstInvoice, true);
    assert.equal(createdGstInvoice.sellerGstinSnapshot, '29ABCDE1234F1Z5');
    assert.equal(createdGstInvoice.buyerGstinSnapshot, '33AAAAA0000A1Z5');
    assert.equal(createdGstInvoice.placeOfSupply, 'Tamil Nadu');
    assert.equal(createdGstInvoice.status, 'ACTIVE');
    assert.ok(parseFloat(createdGstInvoice.taxableAmount) > 0);
    assert.ok(parseFloat(createdGstInvoice.igstAmount) > 0);
    assert.equal(parseFloat(createdGstInvoice.cgstAmount), 0); // Inter-state: CGST = 0
    assert.equal(parseFloat(createdGstInvoice.sgstAmount), 0); // Inter-state: SGST = 0
    assert.ok(createdGstInvoice.taxCalculationSnapshot);
    assert.equal(createdGstInvoice.taxCalculationSnapshot.isInterState, true);

    // Verify stock decrease
    const reloadedCloth = await Product.findByPk(productCloth.id);
    assert.equal(parseFloat(reloadedCloth.stockQuantity), 90.00); // 100 - 10
  });

  await test('7. billingService: Non-GST Invoice uses regular prefix and 0 tax', async () => {
    const nonGstPayload = {
      customerName: 'Walk-in Cash Customer',
      customerMobile: '9999999999',
      paymentMode: 'Cash',
      discount: 0,
      isGstInvoice: false,
      items: [
        {
          productId: productCloth.id,
          quantity: 2,
          unitPrice: 210.00,
          gstRate: 5.0,
          taxInclusive: true
        }
      ]
    };

    createdNonGstInvoice = await billingService.createInvoice(tenant.id, nonGstPayload);

    assert.ok(createdNonGstInvoice.id);
    assert.match(createdNonGstInvoice.invoiceNumber, /^TXB-\d{6}-\d{4}$/);
    assert.equal(createdNonGstInvoice.isGstInvoice, false);
    assert.equal(parseFloat(createdNonGstInvoice.totalTaxAmount), 0.00);
    assert.equal(parseFloat(createdNonGstInvoice.grandTotal), 420.00);
  });

  await test('8. Immutability: Product price/tax changes do not affect historical invoice snapshot', async () => {
    // Modify productCloth tax and price
    await productCloth.update({
      sellingPrice: 999.00,
      gstRate: 28.0
    });

    const historicalInvoice = await Invoice.findByPk(createdGstInvoice.id, {
      include: [{ model: InvoiceItem, as: 'items' }]
    });

    // The historical invoice items and tax snapshots must remain exact
    const itemCloth = historicalInvoice.items.find(i => i.productId === productCloth.id);
    assert.equal(parseFloat(itemCloth.gstRate), 5.0); // Kept 5% snapshot
    assert.equal(parseFloat(historicalInvoice.taxableAmount), parseFloat(createdGstInvoice.taxableAmount));
    assert.equal(parseFloat(historicalInvoice.totalTaxAmount), parseFloat(createdGstInvoice.totalTaxAmount));
  });

  // 3. Credit Note, Cancellation & Stock Reversal Verification
  await test('9. billingService: Cancel invoice, generate Credit Note CN-YYMMDD-XXXX and reverse stock', async () => {
    const clothStockBefore = (await Product.findByPk(productCloth.id)).stockQuantity;
    const yarnStockBefore = (await Product.findByPk(productYarn.id)).stockQuantity;

    const cancelResult = await billingService.cancelInvoice(tenant.id, createdGstInvoice.id, {
      reason: 'Quality defect return by Chennai Wholesaler'
    });

    assert.equal(cancelResult.invoice.status, 'CANCELLED');
    assert.ok(cancelResult.creditNote);
    assert.match(cancelResult.creditNote.creditNoteNumber, /^CN-\d{6}-\d{4}$/);
    assert.equal(cancelResult.creditNote.invoiceId, createdGstInvoice.id);
    assert.equal(parseFloat(cancelResult.creditNote.totalTaxAmount), parseFloat(createdGstInvoice.totalTaxAmount));
    assert.equal(parseFloat(cancelResult.creditNote.grandTotal), parseFloat(createdGstInvoice.grandTotal));

    // Verify stock restored
    const clothStockAfter = (await Product.findByPk(productCloth.id)).stockQuantity;
    const yarnStockAfter = (await Product.findByPk(productYarn.id)).stockQuantity;
    assert.equal(parseFloat(clothStockAfter), parseFloat(clothStockBefore) + 10);
    assert.equal(parseFloat(yarnStockAfter), parseFloat(yarnStockBefore) + 2);

    // Verify stock movement logged for credit note restock
    const movement = await StockMovement.findOne({
      where: {
        userId: tenant.id,
        productId: productCloth.id,
        referenceType: 'CREDIT_NOTE'
      }
    });
    assert.ok(movement);
    assert.equal(parseFloat(movement.quantity), 10.00);
  });

  // 4. GST Statutory Reports Verification
  await test('10. reportService: GST Tax Summary accurately accounts for gross tax and credit note reversals', async () => {
    // Create another active GST invoice so we have active sales + credit notes
    await billingService.createInvoice(tenant.id, {
      customerId: customer.id,
      customerName: customer.customerName,
      customerMobile: customer.mobileNumber,
      paymentMode: 'Card',
      discount: 0,
      isGstInvoice: true,
      placeOfSupply: 'Karnataka', // Intra-state
      items: [
        {
          productId: productYarn.id,
          quantity: 1, // 600 + 18% tax = 708
          unitPrice: 600.00,
          hsnCode: '5004',
          gstRate: 18.0,
          taxInclusive: false
        }
      ]
    });

    const taxSummary = await reportService.getGstTaxSummary(tenant.id, {});

    assert.ok(taxSummary.grossSalesTax.totalGstInvoices >= 1);
    assert.ok(taxSummary.creditNoteReversals.totalCreditNotes >= 1);
    assert.ok(taxSummary.netTaxLiability);

    // Net tax = Gross tax - Credit note reversal tax
    const expectedNetTax = Number((taxSummary.grossSalesTax.totalTax - taxSummary.creditNoteReversals.totalTax).toFixed(2));
    assert.equal(taxSummary.netTaxLiability.totalTax, expectedNetTax);
  });

  await test('11. reportService: Rate-wise, HSN-wise, and Invoice-wise GST details', async () => {
    const rateWise = await reportService.getGstRateWiseSummary(tenant.id, {});
    assert.ok(Array.isArray(rateWise.rateWise));

    const hsnSummary = await reportService.getHsnWiseSummary(tenant.id, {});
    assert.ok(Array.isArray(hsnSummary.hsnSummary));

    const invoiceWise = await reportService.getGstInvoiceWiseDetails(tenant.id, { page: 1, limit: 10 });
    assert.ok(invoiceWise.invoices.length >= 1);
    assert.ok(invoiceWise.total >= 1);

    const creditNotes = await reportService.getCreditNotesReport(tenant.id, { page: 1, limit: 10 });
    assert.ok(creditNotes.creditNotes.length >= 1);
  });
});
