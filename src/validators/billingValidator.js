import { z } from 'zod';

export const billingSchema = z.object({
  customerId: z.string().uuid('Invalid Customer ID').optional().nullable(),
  customerName: z.string().min(1, 'Customer Name is required'),
  customerMobile: z.string().min(1, 'Customer Mobile Number is required'),
  paymentMode: z.string().optional().default('Cash'),
  paidAmount: z.number().min(0, 'Paid amount cannot be negative').optional().nullable(),
  dueDate: z.string().optional().nullable().or(z.literal('')),
  idempotencyKey: z.string().optional().nullable(),
  discount: z.number().min(0, 'Discount cannot be negative').optional().default(0),
  notes: z.string().optional().nullable(),
  isGstInvoice: z.boolean().optional(),
  placeOfSupply: z.string().optional().nullable(),
  buyerGstin: z.string().optional().nullable(),
  items: z.array(
    z.object({
      productId: z.string().uuid('Invalid Product ID'),
      unit: z.string().optional(),
      quantity: z.number().min(0.01, 'Quantity must be greater than 0'),
      unitPrice: z.number().min(0).optional(),
      discount: z.number().min(0).optional().default(0),
      hsnCode: z.string().optional().nullable(),
      gstRate: z.number().min(0).max(100).optional(),
      taxInclusive: z.boolean().optional(),
    })
  ).min(1, 'At least one item is required in the bill')
});

export const validateBilling = (req, res, next) => {
  try {
    const data = { ...req.body };
    if (data.discount !== undefined && data.discount !== '') data.discount = Number(data.discount);
    if (data.paidAmount !== undefined && data.paidAmount !== '' && data.paidAmount !== null) {
      data.paidAmount = Number(data.paidAmount);
    } else {
      delete data.paidAmount;
    }
    if (data.isGstInvoice !== undefined) data.isGstInvoice = Boolean(data.isGstInvoice);
    if (data.items) {
      data.items = data.items.map(i => ({
        ...i,
        quantity: Number(i.quantity),
        unitPrice: i.unitPrice !== undefined ? Number(i.unitPrice) : undefined,
        discount: i.discount !== undefined ? Number(i.discount) : 0,
        gstRate: i.gstRate !== undefined ? Number(i.gstRate) : undefined,
        taxInclusive: i.taxInclusive !== undefined ? Boolean(i.taxInclusive) : undefined,
      }));
    }
    billingSchema.parse(data);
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
