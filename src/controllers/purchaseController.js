import purchaseService from '../services/purchaseService.js';
import { successResponse } from '../utils/apiResponse.js';

class PurchaseController {
  async getPurchases(req, res, next) {
    try {
      const { page = 1, limit = 10, search = '', startDate, endDate, paymentStatus = '' } = req.query;
      const data = await purchaseService.getPurchases(req.user.id, page, limit, search, startDate, endDate, paymentStatus);
      return successResponse(res, 200, 'Purchases retrieved successfully', data);
    } catch (error) {
      next(error);
    }
  }

  async getPurchase(req, res, next) {
    try {
      const purchase = await purchaseService.getPurchaseById(req.user.id, req.params.id);
      return successResponse(res, 200, 'Purchase details retrieved successfully', { purchase });
    } catch (error) {
      next(error);
    }
  }

  async createPurchase(req, res, next) {
    try {
      const purchase = await purchaseService.createPurchase(req.user.id, req.body, req.user.id);
      return successResponse(res, 201, 'Purchase recorded and stock updated successfully', { purchase });
    } catch (error) {
      next(error);
    }
  }

  async cancelPurchase(req, res, next) {
    try {
      const { reason } = req.body;
      const purchase = await purchaseService.cancelPurchase(req.user.id, req.params.id, reason);
      return successResponse(res, 200, 'Purchase cancelled and stock reversed successfully', { purchase });
    } catch (error) {
      next(error);
    }
  }
}

export default new PurchaseController();
