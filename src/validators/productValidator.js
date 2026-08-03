import { z } from 'zod';

export const productSchema = z.object({
  productName: z.string().min(2, 'Product Name is required'),
  productCode: z.string().min(1, 'Product Code is required'),
  barcode: z.string().optional(),
  category: z.string().optional(),
  subCategory: z.string().optional(),
  color: z.string().optional(),
  size: z.string().optional(),
  fabricType: z.string().optional(),
  purchasePrice: z.number().min(0, 'Purchase Price cannot be negative').optional(),
  sellingPrice: z.number().min(0, 'Selling Price cannot be negative'),
  stockQuantity: z.number().min(0, 'Stock Quantity cannot be negative'),
  itemType: z.string().optional(),
  unit: z.string().optional(),
  description: z.string().optional(),
});

export const validateProduct = (req, res, next) => {
  try {
    const data = { ...req.body };
    if (data.purchasePrice !== undefined && data.purchasePrice !== '') data.purchasePrice = Number(data.purchasePrice);
    if (data.sellingPrice !== undefined && data.sellingPrice !== '') data.sellingPrice = Number(data.sellingPrice);
    if (data.stockQuantity !== undefined && data.stockQuantity !== '') data.stockQuantity = Number(data.stockQuantity);
    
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
