import express from 'express';
import purchaseController from '../controllers/purchaseController.js';
import { validatePurchase } from '../validators/purchaseValidator.js';
import authMiddleware from '../middlewares/authMiddleware.js';
import licenseMiddleware from '../middlewares/licenseMiddleware.js';

const router = express.Router();

router.use(authMiddleware);
router.use(licenseMiddleware);

router.get('/', purchaseController.getPurchases);
router.get('/:id', purchaseController.getPurchase);
router.post('/', validatePurchase, purchaseController.createPurchase);
router.post('/:id/cancel', purchaseController.cancelPurchase);

export default router;
