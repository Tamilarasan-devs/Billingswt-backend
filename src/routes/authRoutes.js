import express from 'express';
import authController from '../controllers/authController.js';
import { registerSchema, loginSchema, validate } from '../validators/authValidator.js';
import authMiddleware from '../middlewares/authMiddleware.js';

const router = express.Router();

router.post('/register', validate(registerSchema), authController.register);
router.post('/login', validate(loginSchema), authController.login);
router.get('/profile', authMiddleware, authController.profile);

export default router;
