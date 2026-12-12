import test from 'node:test';
import assert from 'node:assert/strict';
import { sequelize, Product, Invoice, InvoiceItem, BusinessProfile, StockMovement } from '../src/models/index.js';
import billingService from '../src/services/billingService.js';
import reportService from '../src/services/reportService.js';
import { validateProduct } from '../src/validators/productValidator.js';

test('legacy product writes and material edits use the same column', () => {
  for (const material of [{ fabricType: 'Silk' }, { materialType: 'Steel' }, { materialType: null }]) {
    const req = { body: { productName: 'Item', productCode: 'A1', stockQuantity: 1, sellingPrice: 10, ...material } };
    validateProduct(req, {}, () => {});
    const product = Product.build(req.body);
    const expected = Object.values(material)[0];
    assert.equal(req.body.materialType, expected);
    assert.equal(product.toJSON().fabricType, expected);
    assert.equal(product.toJSON().materialType, expected);
    assert.equal(Product.rawAttributes.materialType.field, 'fabricType');
  }
});

test('checkout captures sale units and keeps unlike quantities separate', async t => {
  const products = ['kg', 'L', 'Pcs'].map((unit, i) => ({
    id: String(i), productName: ['Rice', 'Milk', 'Soap'][i], unit,
    sellingPrice: 10, stockQuantity: 100, update: async () => {},
  }));
  let invoice;
  t.mock.method(sequelize, 'transaction', fn => fn({ LOCK: { UPDATE: true } }));
  t.mock.method(sequelize, 'query', async () => [[{ lastNumber: 1 }]]);
  t.mock.method(BusinessProfile, 'findOne', async () => null);
  t.mock.method(Product, 'findOne', async ({ where }) => products[where.id]);
  t.mock.method(Invoice, 'findOne', async () => null);
  t.mock.method(Invoice, 'create', async data => (invoice = { ...data, id: 'sale' }));
  t.mock.method(InvoiceItem, 'bulkCreate', async rows => { invoice.items = rows; });
  t.mock.method(StockMovement, 'bulkCreate', async () => {});
  t.mock.method(Invoice, 'findByPk', async () => invoice);
  const sell = items => billingService.createInvoice('tenant', { items });
  const rice = { productId: '0', quantity: 2.75, unit: 'kg' };
  assert.equal((await sell([rice])).totalQuantity, 2.75);
  const sale = await sell([rice, { productId: '1', quantity: 2 }, { productId: '2', quantity: 3 }]);
  assert.equal(sale.totalQuantity, null);
  assert.equal(sale.grandTotal, 77.5);
  products[0].unit = 'g';
  assert.deepEqual(sale.items.map(item => item.unit), ['kg', 'L', 'Pcs']);
  await assert.rejects(sell([rice]), /Unit changed/);
});

test('daily totals exclude cancellations and use catalog fallback for legacy items', async t => {
  t.mock.method(sequelize, 'query', async () => [{}]);
  t.mock.method(Invoice, 'findAll', async () => [
    { status: 'CANCELLED', items: [{ unit: 'kg', quantity: 9 }] },
    { status: 'ACTIVE', items: [
      { unit: 'kg', quantity: '0.10', product: { unit: 'g' } },
      { unit: 'kg', quantity: '0.20' },
      { quantity: 2, product: { unit: 'L' } },
    ] },
  ]);
  const { summary } = await reportService.getDailySalesReport('tenant', {});
  assert.equal(summary.totalItemsSold, null);
  assert.deepEqual(summary.quantitiesByUnit, [{ unit: 'kg', quantity: 0.3 }, { unit: 'L', quantity: 2 }]);
});
