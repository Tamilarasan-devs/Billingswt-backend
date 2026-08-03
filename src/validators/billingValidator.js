import { z } from 'zod';

export const billingSchema = z.object({
  customerName: z.string().min(1, 'Customer Name is required'),
  customerMobile: z.string().min(1, 'Customer Mobile Number is required'),
  paymentMode: z.string().optional(),
  discount: z.number().optional(),
  notes: z.string().optional(),
  items: z.array(
    z.object({
      productId: z.string().uuid('Invalid Product ID'),
      quantity: z.number().min(0.01, 'Quantity must be greater than 0')
    })
  ).min(1, 'At least one item is required in the bill')
});

export const validateBilling = (req, res, next) => {
  try {
    const data = { ...req.body };
    if (data.discount !== undefined) data.discount = Number(data.discount);
    if (data.items) {
      data.items = data.items.map(i => ({ ...i, quantity: Number(i.quantity) }));
    }
    billingSchema.parse(data);
    req.body = data;
    next();
  } catch (error) {
    return res.status(400).json({
      success: false,
      message: 'Validation Error',
      errors: error.errors.map(err => ({ field: err.path.join('.'), message: err.message }))
    });
  }
};
