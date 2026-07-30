import { z } from 'zod';

export const productSchema = z.object({
  productName: z.string().min(2, 'Product Name is required'),
  productCode: z.string().min(2, 'Product Code is required'),
  category: z.string().optional(),
  sellingPrice: z.number().min(0, 'Selling Price cannot be negative'),
  stockQuantity: z.number().min(0, 'Stock Quantity cannot be negative'),
});

export const validateProduct = (req, res, next) => {
  try {
    const data = { ...req.body };
    if (data.sellingPrice) data.sellingPrice = Number(data.sellingPrice);
    if (data.stockQuantity) data.stockQuantity = Number(data.stockQuantity);
    
    productSchema.parse(data);
    req.body = data; // assign parsed/casted back
    next();
  } catch (error) {
    return res.status(400).json({
      success: false,
      message: 'Validation Error',
      errors: error.errors.map(err => ({ field: err.path.join('.'), message: err.message }))
    });
  }
};
