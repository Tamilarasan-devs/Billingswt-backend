import express from 'express';
import billingController from '../controllers/billingController.js';
import { validateBilling } from '../validators/billingValidator.js';
import authMiddleware from '../middlewares/authMiddleware.js';

const router = express.Router();

router.use(authMiddleware);

router.post('/', validateBilling, billingController.createInvoice);
router.get('/', billingController.getInvoices);

export default router;
