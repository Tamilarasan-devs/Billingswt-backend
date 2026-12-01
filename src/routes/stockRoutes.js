import express from 'express';
import stockController from '../controllers/stockController.js';
import authMiddleware from '../middlewares/authMiddleware.js';
import licenseMiddleware from '../middlewares/licenseMiddleware.js';

const router = express.Router();

router.use(authMiddleware);
router.use(licenseMiddleware);

router.post('/adjust', stockController.adjustStock);
router.get('/adjustments', stockController.getStockAdjustments);
router.get('/movements', stockController.getStockMovements);
router.get('/summary', stockController.getStockSummary);
router.get('/alerts', stockController.getInventoryAlerts);
router.post('/alerts/:id/dismiss', stockController.dismissAlert);

export default router;
