import express from 'express';
import licenseController from '../controllers/licenseController.js';
import authMiddleware from '../middlewares/authMiddleware.js';
import superAdminMiddleware from '../middlewares/superAdminMiddleware.js';

const router = express.Router();

// Apply authentication and super admin requirements to all license admin routes
router.use(authMiddleware);
router.use(superAdminMiddleware);

router.post('/generate', licenseController.generateLicense);
router.get('/users', licenseController.listUsers);
router.get('/', licenseController.listLicenses);
router.patch('/:id/toggle', licenseController.toggleLicenseStatus);

export default router;
