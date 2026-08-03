import express from 'express';
import businessController from '../controllers/businessController.js';
import authMiddleware from '../middlewares/authMiddleware.js';

const router = express.Router();

router.get('/', authMiddleware, businessController.getProfile);
router.put('/', authMiddleware, businessController.updateProfile);
router.post('/', authMiddleware, businessController.updateProfile);

export default router;
