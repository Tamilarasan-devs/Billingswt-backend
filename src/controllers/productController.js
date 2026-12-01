import productService from '../services/productService.js';
import { successResponse } from '../utils/apiResponse.js';

class ProductController {
  async getProducts(req, res, next) {
    try {
      const { page = 1, limit = 10, search = '' } = req.query;
      const data = await productService.getAllProducts(req.user.id, page, limit, search);
      return successResponse(res, 200, 'Products retrieved successfully', data);
    } catch (error) {
      next(error);
    }
  }

  async getProduct(req, res, next) {
    try {
      const product = await productService.getProductById(req.user.id, req.params.id);
      return successResponse(res, 200, 'Product retrieved successfully', { product });
    } catch (error) {
      next(error);
    }
  }

  async getProductByBarcode(req, res, next) {
    try {
      const product = await productService.getProductByBarcode(req.user.id, req.params.barcode);
      return successResponse(res, 200, 'Product retrieved successfully', { product });
    } catch (error) {
      next(error);
    }
  }

  async createProduct(req, res, next) {
    try {
      const product = await productService.createProduct(req.user.id, req.body);
      return successResponse(res, 201, 'Product created successfully', { product });
    } catch (error) {
      next(error);
    }
  }

  async updateProduct(req, res, next) {
    try {
      const product = await productService.updateProduct(req.user.id, req.params.id, req.body);
      return successResponse(res, 200, 'Product updated successfully', { product });
    } catch (error) {
      next(error);
    }
  }

  async deleteProduct(req, res, next) {
    try {
      await productService.deleteProduct(req.user.id, req.params.id);
      return successResponse(res, 200, 'Product deleted successfully');
    } catch (error) {
      next(error);
    }
  }
}

export default new ProductController();
