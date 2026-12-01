import express from 'express';
import reportController from '../controllers/reportController.js';
import authMiddleware from '../middlewares/authMiddleware.js';
import licenseMiddleware from '../middlewares/licenseMiddleware.js';

const router = express.Router();

router.use(authMiddleware);
router.use(licenseMiddleware);

// Daily & Sales Reports
router.get('/daily-sales', reportController.getDailySalesReport);

// GST & Tax Compliance Reports
router.get('/gst/tax-summary', reportController.getGstTaxSummary);
router.get('/gst/rate-wise', reportController.getGstRateWiseSummary);
router.get('/gst/hsn-summary', reportController.getHsnWiseSummary);
router.get('/gst/invoice-wise', reportController.getGstInvoiceWiseDetails);
router.get('/gst/credit-notes', reportController.getCreditNotesReport);

// Advanced Inventory Reports
router.get('/inventory/current-stock', reportController.getCurrentStockReport);
router.get('/inventory/valuation', reportController.getStockValuationReport);
router.get('/inventory/low-stock', reportController.getLowStockReport);
router.get('/inventory/profitability', reportController.getProductProfitabilityReport);

// Customer & Supplier Outstanding Reports
router.get('/outstanding/customers', reportController.getCustomerOutstandingReport);
router.get('/outstanding/suppliers', reportController.getSupplierOutstandingReport);

export default router;
