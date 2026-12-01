import { z } from 'zod';

export const purchaseSchema = z.object({
  supplierId: z.string().uuid('Invalid Supplier ID').optional().nullable(),
  supplierName: z.string().optional().default('General Supplier'),
  supplierInvoiceNumber: z.string().optional().nullable().or(z.literal('')),
  purchaseDate: z.string().optional(),
  dueDate: z.string().optional().nullable().or(z.literal('')),
  discount: z.number().min(0, 'Discount cannot be negative').optional().default(0),
  taxAmount: z.number().min(0, 'Tax cannot be negative').optional().default(0),
  paidAmount: z.number().min(0, 'Paid amount cannot be negative').optional(),
  paymentStatus: z.enum(['PAID', 'PARTIALLY_PAID', 'UNPAID', 'PENDING', 'CANCELLED']).optional().default('PAID'),
  paymentMethod: z.string().optional().default('Cash'),
  transactionReference: z.string().optional().nullable().or(z.literal('')),
  idempotencyKey: z.string().optional().nullable(),
  notes: z.string().optional().nullable().or(z.literal('')),
  items: z.array(
    z.object({
      productId: z.string().uuid('Invalid Product ID'),
      quantity: z.number().min(0.01, 'Quantity must be greater than 0'),
      purchasePrice: z.number().min(0, 'Purchase price cannot be negative'),
    })
  ).min(1, 'At least one product item is required in a purchase entry')
});

export const validatePurchase = (req, res, next) => {
  try {
    const data = { ...req.body };
    if (data.discount !== undefined && data.discount !== '') data.discount = Number(data.discount);
    if (data.taxAmount !== undefined && data.taxAmount !== '') data.taxAmount = Number(data.taxAmount);
    if (data.paidAmount !== undefined && data.paidAmount !== '' && data.paidAmount !== null) {
      data.paidAmount = Number(data.paidAmount);
    } else {
      delete data.paidAmount;
    }
    if (data.items) {
      data.items = data.items.map(item => ({
        ...item,
        quantity: Number(item.quantity),
        purchasePrice: Number(item.purchasePrice)
      }));
    }
    purchaseSchema.parse(data);
    req.body = data;
    next();
  } catch (error) {
    return res.status(400).json({
      success: false,
      message: 'Validation Error',
      errors: error.errors ? error.errors.map(err => ({ field: err.path.join('.'), message: err.message })) : [error.message]
    });
  }
};
