import express from 'express';
import supplierController from '../controllers/supplierController.js';
import { validateSupplier, validateSupplierPayment } from '../validators/supplierValidator.js';
import authMiddleware from '../middlewares/authMiddleware.js';
import licenseMiddleware from '../middlewares/licenseMiddleware.js';
import { requirePermission, PERMISSIONS } from '../middlewares/permissionMiddleware.js';

const router = express.Router();

router.use(authMiddleware);
router.use(licenseMiddleware);

// Supplier Payments Routes (mounted before /:id)
router.get('/payments', requirePermission(PERMISSIONS.VIEW_FINANCIAL_LEDGERS), supplierController.getPayments);
router.post('/payments', requirePermission(PERMISSIONS.RECORD_SUPPLIER_PAYMENT), validateSupplierPayment, supplierController.recordPayment);
router.post('/payments/:paymentId/reverse', requirePermission(PERMISSIONS.REVERSE_PAYMENT), supplierController.reversePayment);

// Supplier Search & CRUD
router.get('/search', requirePermission(PERMISSIONS.VIEW_SUPPLIERS), supplierController.searchSuppliers);
router.get('/', requirePermission(PERMISSIONS.VIEW_SUPPLIERS), supplierController.getSuppliers);
router.get('/:id', requirePermission(PERMISSIONS.VIEW_SUPPLIERS), supplierController.getSupplier);
router.post('/', requirePermission(PERMISSIONS.MANAGE_SUPPLIERS), validateSupplier, supplierController.createSupplier);
router.put('/:id', requirePermission(PERMISSIONS.MANAGE_SUPPLIERS), validateSupplier, supplierController.updateSupplier);
router.delete('/:id', requirePermission(PERMISSIONS.MANAGE_SUPPLIERS), supplierController.deleteSupplier);

// Supplier Financial Ledger, Statement & Balance Adjustment
router.post('/:id/opening-balance', requirePermission(PERMISSIONS.ADJUST_OPENING_BALANCE), supplierController.adjustOpeningBalance);
router.get('/:id/ledger', requirePermission(PERMISSIONS.VIEW_FINANCIAL_LEDGERS), supplierController.getSupplierLedger);
router.get('/:id/statement', requirePermission(PERMISSIONS.VIEW_FINANCIAL_LEDGERS), supplierController.getSupplierStatement);

export default router;
