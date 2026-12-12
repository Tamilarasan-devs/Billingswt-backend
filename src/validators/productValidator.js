import { z } from 'zod';

const isValidCalendarDate = (val) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(val)) return false;
  const [year, month, day] = val.split('-').map(Number);
  const dt = new Date(Date.UTC(year, month - 1, day));
  return (
    dt.getUTCFullYear() === year &&
    dt.getUTCMonth() === month - 1 &&
    dt.getUTCDate() === day
  );
};

const normalizeOptionalString = (val) => {
  if (val === undefined || val === null) return null;
  if (typeof val === 'string') {
    const trimmed = val.trim();
    return trimmed === '' ? null : trimmed;
  }
  return val;
};

export const productSchema = z.object({
  productName: z.string().min(2, 'Product Name is required'),
  productCode: z.string().min(1, 'Product Code is required'),
  sku: z.string().optional().nullable(),
  barcode: z.string().optional().nullable(),
  batchNumber: z.string().max(100, 'Batch Number cannot exceed 100 characters').nullable().optional(),
  expiryDate: z
    .string()
    .refine(isValidCalendarDate, 'Expiry Date must be a valid YYYY-MM-DD date')
    .nullable()
    .optional(),
  category: z.string().optional().nullable(),
  subCategory: z.string().optional().nullable(),
  color: z.string().optional().nullable(),
  size: z.string().optional().nullable(),
  materialType: z.string().optional().nullable(),
  purchasePrice: z.number().min(0, 'Purchase Price cannot be negative').optional(),
  averageCost: z.number().min(0, 'Average Cost cannot be negative').optional(),
  sellingPrice: z.number().min(0, 'Selling Price cannot be negative'),
  stockQuantity: z.number().min(0, 'Stock Quantity cannot be negative'),
  minimumStockLevel: z.number().min(0, 'Minimum stock level cannot be negative').optional().default(5),
  reorderQuantity: z.number().min(0, 'Reorder quantity cannot be negative').optional().default(10),
  maximumStockLevel: z.number().min(0, 'Maximum stock level cannot be negative').optional().nullable(),
  itemType: z.string().optional().nullable(),
  unit: z.string().optional().nullable(),
  description: z.string().optional().nullable(),
  hsnCode: z.string().optional().nullable(),
  gstRate: z.number().min(0, 'GST rate cannot be negative').max(100, 'GST rate cannot exceed 100%').optional().default(0),
  taxInclusive: z.boolean().optional().default(true),
});

export const validateProduct = (req, res, next) => {
  try {
    const { fabricType, ...data } = req.body;
    if (data.materialType === undefined && fabricType !== undefined) {
      data.materialType = fabricType;
    }
    if (data.purchasePrice !== undefined && data.purchasePrice !== '') data.purchasePrice = Number(data.purchasePrice);
    if (data.averageCost !== undefined && data.averageCost !== '') data.averageCost = Number(data.averageCost);
    if (data.sellingPrice !== undefined && data.sellingPrice !== '') data.sellingPrice = Number(data.sellingPrice);
    if (data.stockQuantity !== undefined && data.stockQuantity !== '') data.stockQuantity = Number(data.stockQuantity);
    if (data.minimumStockLevel !== undefined && data.minimumStockLevel !== '') data.minimumStockLevel = Number(data.minimumStockLevel);
    if (data.reorderQuantity !== undefined && data.reorderQuantity !== '') data.reorderQuantity = Number(data.reorderQuantity);
    if (data.maximumStockLevel !== undefined && data.maximumStockLevel !== '') {
      data.maximumStockLevel = Number(data.maximumStockLevel);
    } else if (data.maximumStockLevel === '') {
      data.maximumStockLevel = null;
    }
    if (data.gstRate !== undefined && data.gstRate !== '') data.gstRate = Number(data.gstRate);
    if (data.taxInclusive !== undefined) data.taxInclusive = Boolean(data.taxInclusive);

    data.batchNumber = normalizeOptionalString(data.batchNumber);
    data.expiryDate = normalizeOptionalString(data.expiryDate);

    productSchema.parse(data);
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
