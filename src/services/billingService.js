import { sequelize, Invoice, InvoiceItem, Product } from '../models/index.js';

class BillingService {
  async createInvoice(userId, data) {
    const { customerName, customerMobile, paymentMode = 'Cash', discount = 0, notes = '', items } = data;

    // Start a managed transaction
    const result = await sequelize.transaction(async (t) => {
      let totalQuantity = 0;
      let grandTotal = 0;
      const invoiceItemsToCreate = [];

      // 1. Process each item: validate product, check stock, calculate totals
      for (const item of items) {
        const product = await Product.findOne({ where: { id: item.productId, userId }, transaction: t });
        
        if (!product) {
          throw new Error(`Product with ID ${item.productId} not found`);
        }
        if (Number(product.stockQuantity) < item.quantity && product.itemType !== 'Service') {
          throw new Error(`Insufficient stock for product: ${product.productName}. Available: ${product.stockQuantity}`);
        }

        const unitPrice = parseFloat(product.sellingPrice);
        const subTotal = Number((unitPrice * item.quantity).toFixed(2));
        
        totalQuantity += item.quantity;
        grandTotal += subTotal;

        invoiceItemsToCreate.push({
          productId: product.id,
          quantity: item.quantity,
          unitPrice,
          subTotal
        });

        // 2. Decrement stock if physical product
        if (product.itemType !== 'Service') {
          await product.decrement('stockQuantity', { 
            by: item.quantity,
            transaction: t 
          });
        }
      }

      const finalGrandTotal = Math.max(0, Number((grandTotal - Number(discount)).toFixed(2)));

      // 3. Generate Invoice Number (e.g. TXB-20260803-0001)
      const dateStr = new Date().toISOString().slice(2,10).replace(/-/g, '');
      const count = await Invoice.count({ transaction: t });
      const invoiceNumber = `TXB-${dateStr}-${String(count + 1).padStart(4, '0')}`;

      // 4. Create Invoice
      const invoice = await Invoice.create({
        userId,
        invoiceNumber,
        customerName: customerName || 'Walk-in Customer',
        customerMobile,
        paymentMode,
        discount: Number(discount),
        notes,
        totalQuantity: Number(totalQuantity.toFixed(2)),
        grandTotal: finalGrandTotal
      }, { transaction: t });

      // 5. Create Invoice Items
      // Inject invoiceId into each item
      const itemsWithInvoiceId = invoiceItemsToCreate.map(item => ({
        ...item,
        invoiceId: invoice.id
      }));

      await InvoiceItem.bulkCreate(itemsWithInvoiceId, { transaction: t });

      return invoice;
    });

    // Transaction committed automatically. Re-fetch with items.
    return await Invoice.findByPk(result.id, {
      include: [
        {
          model: InvoiceItem,
          as: 'items',
          include: [{ model: Product, as: 'product', attributes: ['productName', 'productCode'] }]
        }
      ]
    });
  }

  async getInvoices(userId, page = 1, limit = 10) {
    const offset = (page - 1) * limit;

    const { count, rows } = await Invoice.findAndCountAll({
      where: { userId },
      limit: Number(limit),
      offset: Number(offset),
      order: [['invoiceDate', 'DESC']],
      include: [
        {
          model: InvoiceItem,
          as: 'items',
          include: [{ model: Product, as: 'product', attributes: ['productName', 'productCode'] }]
        }
      ]
    });

    const totalRevenue = await Invoice.sum('grandTotal', { where: { userId } }) || 0;

    return {
      invoices: rows,
      total: count,
      page: Number(page),
      totalPages: Math.ceil(count / limit),
      totalRevenue
    };
  }
}

export default new BillingService();
