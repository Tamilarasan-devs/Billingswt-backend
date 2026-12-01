import express from 'express';
import customerController from '../controllers/customerController.js';
import { validateCustomer, validateCustomerPayment } from '../validators/customerValidator.js';
import authMiddleware from '../middlewares/authMiddleware.js';
import licenseMiddleware from '../middlewares/licenseMiddleware.js';
import { requirePermission, PERMISSIONS } from '../middlewares/permissionMiddleware.js';

const router = express.Router();

router.use(authMiddleware);
router.use(licenseMiddleware);

// Customer Payments & Advances Routes (mounted before /:id)
router.get('/payments', requirePermission(PERMISSIONS.VIEW_FINANCIAL_LEDGERS), customerController.getPayments);
router.post('/payments', requirePermission(PERMISSIONS.RECORD_CUSTOMER_PAYMENT), validateCustomerPayment, customerController.recordPayment);
router.post('/payments/:paymentId/allocate', requirePermission(PERMISSIONS.RECORD_CUSTOMER_PAYMENT), customerController.allocateAdvance);
router.post('/payments/:paymentId/reverse', requirePermission(PERMISSIONS.REVERSE_PAYMENT), customerController.reversePayment);

// Customer Search & CRUD
router.get('/search', requirePermission(PERMISSIONS.VIEW_CUSTOMERS), customerController.searchCustomers);
router.get('/', requirePermission(PERMISSIONS.VIEW_CUSTOMERS), customerController.getCustomers);
router.get('/:id', requirePermission(PERMISSIONS.VIEW_CUSTOMERS), customerController.getCustomer);
router.post('/', requirePermission(PERMISSIONS.MANAGE_CUSTOMERS), validateCustomer, customerController.createCustomer);
router.put('/:id', requirePermission(PERMISSIONS.MANAGE_CUSTOMERS), validateCustomer, customerController.updateCustomer);
router.delete('/:id', requirePermission(PERMISSIONS.MANAGE_CUSTOMERS), customerController.deleteCustomer);

// Customer Khata Ledger, Statement & Balance Adjustment
router.post('/:id/opening-balance', requirePermission(PERMISSIONS.ADJUST_OPENING_BALANCE), customerController.adjustOpeningBalance);
router.get('/:id/ledger', requirePermission(PERMISSIONS.VIEW_FINANCIAL_LEDGERS), customerController.getCustomerLedger);
router.get('/:id/statement', requirePermission(PERMISSIONS.VIEW_FINANCIAL_LEDGERS), customerController.getCustomerStatement);

export default router;
