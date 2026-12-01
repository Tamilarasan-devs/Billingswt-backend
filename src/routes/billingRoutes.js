import express from 'express';
import billingController from '../controllers/billingController.js';
import { validateBilling } from '../validators/billingValidator.js';
import authMiddleware from '../middlewares/authMiddleware.js';
import licenseMiddleware from '../middlewares/licenseMiddleware.js';

const router = express.Router();

router.use(authMiddleware);
router.use(licenseMiddleware);

router.post('/', validateBilling, billingController.createInvoice);
router.get('/', billingController.getInvoices);
router.get('/:id', billingController.getInvoice);
router.post('/:id/cancel', billingController.cancelInvoice);

export default router;
