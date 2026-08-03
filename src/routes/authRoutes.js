import express from 'express';
import authController from '../controllers/authController.js';
import { registerSchema, loginSchema, renewLicenseSchema, validate } from '../validators/authValidator.js';
import authMiddleware from '../middlewares/authMiddleware.js';

const router = express.Router();

router.post('/register', validate(registerSchema), authController.register);
router.post('/login', validate(loginSchema), authController.login);
router.get('/profile', authMiddleware, authController.profile);
router.post('/renew-license', authMiddleware, validate(renewLicenseSchema), authController.renewLicense);

export default router;
