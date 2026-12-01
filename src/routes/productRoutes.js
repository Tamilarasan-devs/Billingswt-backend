import express from 'express';
import productController from '../controllers/productController.js';
import { validateProduct } from '../validators/productValidator.js';
import authMiddleware from '../middlewares/authMiddleware.js';
import licenseMiddleware from '../middlewares/licenseMiddleware.js';

const router = express.Router();

router.use(authMiddleware);
router.use(licenseMiddleware);

router.get('/', productController.getProducts);
router.get('/barcode/:barcode', productController.getProductByBarcode);
router.get('/:id', productController.getProduct);
router.post('/', validateProduct, productController.createProduct);
router.put('/:id', validateProduct, productController.updateProduct);
router.delete('/:id', productController.deleteProduct);

export default router;
