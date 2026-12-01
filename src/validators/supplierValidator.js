import { z } from 'zod';
import { isValidGSTIN } from '../services/gstService.js';

export const supplierSchema = z.object({
  supplierName: z.string().min(2, 'Supplier Name must be at least 2 characters'),
  businessName: z.string().optional().nullable().or(z.literal('')),
  mobileNumber: z.string().min(7, 'Mobile Number must be at least 7 digits'),
  alternateMobile: z.string().optional().nullable().or(z.literal('')),
  email: z.string().email('Invalid email address').optional().nullable().or(z.literal('')),
  gstin: z.string().optional().nullable().or(z.literal('')),
  address: z.string().optional().nullable().or(z.literal('')),
  city: z.string().optional().nullable().or(z.literal('')),
  state: z.string().optional().nullable().or(z.literal('')),
  stateCode: z.string().optional().nullable().or(z.literal('')),
  pincode: z.string().optional().nullable().or(z.literal('')),
  openingBalance: z.number().optional().default(0),
  notes: z.string().optional().nullable().or(z.literal('')),
  isActive: z.boolean().optional().default(true)
});

export const validateSupplier = (req, res, next) => {
  try {
    const data = { ...req.body };
    if (data.openingBalance !== undefined && data.openingBalance !== '') {
      data.openingBalance = Number(data.openingBalance);
    }
    if (data.isActive !== undefined) {
      data.isActive = Boolean(data.isActive);
    }
    supplierSchema.parse(data);

    if (data.gstin && data.gstin.trim() && !isValidGSTIN(data.gstin.trim())) {
      return res.status(400).json({
        success: false,
        message: 'Invalid GSTIN format. Must be a valid 15-character GSTIN.'
      });
    }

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

export const supplierPaymentSchema = z.object({
  supplierId: z.string().uuid('Valid Supplier ID is required'),
  purchaseId: z.string().uuid('Invalid Purchase ID').optional().nullable(),
  amount: z.number().positive('Payment amount must be greater than zero'),
  paymentDate: z.string().optional(),
  paymentMethod: z.enum(['Cash', 'UPI', 'Bank Transfer', 'Card', 'Cheque', 'Other']).optional().default('Cash'),
  transactionReference: z.string().optional().nullable().or(z.literal('')),
  notes: z.string().optional().nullable().or(z.literal('')),
  idempotencyKey: z.string().optional().nullable(),
  allocations: z.array(
    z.object({
      purchaseId: z.string().uuid('Invalid Purchase ID'),
      amount: z.number().positive('Allocation amount must be positive')
    })
  ).optional().default([])
});

export const validateSupplierPayment = (req, res, next) => {
  try {
    const data = { ...req.body };
    if (data.amount !== undefined) data.amount = Number(data.amount);
    if (Array.isArray(data.allocations)) {
      data.allocations = data.allocations.map(a => ({
        ...a,
        amount: Number(a.amount)
      }));
    }
    supplierPaymentSchema.parse(data);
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
