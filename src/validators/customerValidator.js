import { z } from 'zod';

export const customerSchema = z.object({
  customerName: z.string().min(2, 'Customer Name must be at least 2 characters'),
  mobileNumber: z.string().min(7, 'Mobile Number must be at least 7 digits'),
  email: z.string().email('Invalid email address').optional().nullable().or(z.literal('')),
  address: z.string().optional().nullable().or(z.literal('')),
  city: z.string().optional().nullable().or(z.literal('')),
  state: z.string().optional().nullable().or(z.literal('')),
  gstin: z.string().optional().nullable().or(z.literal('')),
  openingBalance: z.number().optional().default(0),
  creditLimit: z.number().min(0, 'Credit limit cannot be negative').optional().nullable(),
  creditStatus: z.enum(['ACTIVE', 'ON_HOLD', 'BLOCKED']).optional().default('ACTIVE'),
  isActive: z.boolean().optional().default(true),
  notes: z.string().optional().nullable().or(z.literal('')),
});

export const validateCustomer = (req, res, next) => {
  try {
    const data = { ...req.body };
    if (data.openingBalance !== undefined && data.openingBalance !== '') {
      data.openingBalance = Number(data.openingBalance);
    }
    if (data.creditLimit !== undefined && data.creditLimit !== '' && data.creditLimit !== null) {
      data.creditLimit = Number(data.creditLimit);
    } else if (data.creditLimit === '') {
      data.creditLimit = null;
    }
    if (data.isActive !== undefined) {
      data.isActive = Boolean(data.isActive);
    }
    customerSchema.parse(data);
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

export const customerPaymentSchema = z.object({
  customerId: z.string().uuid('Valid Customer ID is required'),
  invoiceId: z.string().uuid('Invalid Invoice ID').optional().nullable(),
  amount: z.number().positive('Payment amount must be greater than zero'),
  paymentDate: z.string().optional(),
  paymentMethod: z.enum(['Cash', 'UPI', 'Bank Transfer', 'Card', 'Cheque', 'Other']).optional().default('Cash'),
  transactionReference: z.string().optional().nullable().or(z.literal('')),
  notes: z.string().optional().nullable().or(z.literal('')),
  idempotencyKey: z.string().optional().nullable(),
  autoAllocate: z.boolean().optional().default(false),
  allocations: z.array(
    z.object({
      invoiceId: z.string().uuid('Invalid Invoice ID'),
      amount: z.number().positive('Allocation amount must be positive')
    })
  ).optional().default([])
});

export const validateCustomerPayment = (req, res, next) => {
  try {
    const data = { ...req.body };
    if (data.amount !== undefined) data.amount = Number(data.amount);
    if (data.autoAllocate !== undefined) data.autoAllocate = Boolean(data.autoAllocate);
    if (Array.isArray(data.allocations)) {
      data.allocations = data.allocations.map(a => ({
        ...a,
        amount: Number(a.amount)
      }));
    }
    customerPaymentSchema.parse(data);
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
