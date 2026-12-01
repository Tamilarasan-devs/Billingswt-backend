import stockService from '../services/stockService.js';
import { successResponse } from '../utils/apiResponse.js';

class StockController {
  async adjustStock(req, res, next) {
    try {
      const { productId, movementType, adjustmentType, quantity, reason, notes } = req.body;
      const result = await stockService.adjustStock(req.user.id, {
        productId,
        movementType,
        adjustmentType,
        quantity,
        reason,
        notes,
        createdById: req.user.id
      });
      return successResponse(res, 200, 'Stock adjusted successfully', result);
    } catch (error) {
      next(error);
    }
  }

  async getStockAdjustments(req, res, next) {
    try {
      const { productId, adjustmentType, page = 1, limit = 20, startDate, endDate } = req.query;
      const result = await stockService.getStockAdjustments(req.user.id, {
        productId,
        adjustmentType,
        page,
        limit,
        startDate,
        endDate
      });
      return successResponse(res, 200, 'Stock adjustments retrieved successfully', result);
    } catch (error) {
      next(error);
    }
  }

  async getStockMovements(req, res, next) {
    try {
      const { productId, movementType, page = 1, limit = 20, startDate, endDate } = req.query;
      const result = await stockService.getStockMovements(req.user.id, {
        productId,
        movementType,
        page,
        limit,
        startDate,
        endDate
      });
      return successResponse(res, 200, 'Stock movements retrieved successfully', result);
    } catch (error) {
      next(error);
    }
  }

  async getStockSummary(req, res, next) {
    try {
      const summary = await stockService.getStockSummary(req.user.id);
      return successResponse(res, 200, 'Stock summary retrieved successfully', { summary });
    } catch (error) {
      next(error);
    }
  }

  async getInventoryAlerts(req, res, next) {
    try {
      const { page = 1, limit = 20, includeDismissed = false } = req.query;
      const result = await stockService.getInventoryAlerts(req.user.id, {
        page,
        limit,
        includeDismissed: includeDismissed === 'true'
      });
      return successResponse(res, 200, 'Inventory alerts retrieved successfully', result);
    } catch (error) {
      next(error);
    }
  }

  async dismissAlert(req, res, next) {
    try {
      const alert = await stockService.dismissAlert(req.user.id, req.params.id);
      return successResponse(res, 200, 'Alert dismissed successfully', { alert });
    } catch (error) {
      next(error);
    }
  }
}

export default new StockController();
