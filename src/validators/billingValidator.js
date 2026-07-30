import { z } from 'zod';

export const billingSchema = z.object({
  customerName: z.string().min(2, 'Customer Name is required'),
  customerMobile: z.string().optional(),
  items: z.array(
    z.object({
      productId: z.string().uuid('Invalid Product ID'),
      quantity: z.number().min(1, 'Quantity must be at least 1')
    })
  ).min(1, 'At least one item is required in the bill')
});

export const validateBilling = (req, res, next) => {
  try {
    billingSchema.parse(req.body);
    next();
  } catch (error) {
    return res.status(400).json({
      success: false,
      message: 'Validation Error',
      errors: error.errors.map(err => ({ field: err.path.join('.'), message: err.message }))
    });
  }
};
