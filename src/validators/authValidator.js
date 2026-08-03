import { z } from 'zod';

export const registerSchema = z.object({
  fullName: z.string().min(2, 'Full Name must be at least 2 characters'),
  email: z.string().email('Invalid email format'),
  mobileNumber: z.string().min(10, 'Mobile Number must be at least 10 characters'),
  password: z.string().min(6, 'Password must be at least 6 characters'),
  confirmPassword: z.string(),
  licenseKey: z.string().min(5, 'A valid License Key is required to create an account')
}).refine((data) => data.password === data.confirmPassword, {
  message: "Passwords don't match",
  path: ["confirmPassword"], // path of error
});

export const loginSchema = z.object({
  email: z.string().email('Invalid email format'),
  password: z.string().min(1, 'Password is required'),
});

export const renewLicenseSchema = z.object({
  licenseKey: z.string().min(5, 'A valid License Key is required for renewal')
});

export const validate = (schema) => (req, res, next) => {
  try {
    schema.parse(req.body);
    next();
  } catch (error) {
    return res.status(400).json({
      success: false,
      message: 'Validation Error',
      errors: error.errors.map(err => ({ field: err.path.join('.'), message: err.message }))
    });
  }
};
