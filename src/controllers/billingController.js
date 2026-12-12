import billingService from '../services/billingService.js';
import { successResponse } from '../utils/apiResponse.js';
import { hasPermission, PERMISSIONS } from '../middlewares/permissionMiddleware.js';

class BillingController {
  async createInvoice(req, res, next) {
    try {
      const isCreditIntent = (req.body.paymentMode && req.body.paymentMode.trim().toLowerCase() === 'credit') ||
        (req.body.paidAmount !== undefined && req.body.paidAmount !== null);
      if (isCreditIntent && !hasPermission(req.user, PERMISSIONS.CREATE_CREDIT_SALE)) {
        return res.status(403).json({
          success: false,
          message: 'Access Denied: Missing CREATE_CREDIT_SALE permission.'
        });
      }

      const invoice = await billingService.createInvoice(req.user.id, req.body, req.user.id);
      return successResponse(res, 201, 'Invoice created successfully', { invoice });
    } catch (error) {
      if (!error.statusCode && (error.message.includes('Insufficient stock') || error.message.includes('not found'))) {
        error.statusCode = 400;
      }
      next(error);
    }
  }

  async getInvoices(req, res, next) {
    try {
      const { page = 1, limit = 10 } = req.query;
      const data = await billingService.getInvoices(req.user.id, page, limit);
      return successResponse(res, 200, 'Invoices retrieved successfully', data);
    } catch (error) {
      next(error);
    }
  }

  async getInvoice(req, res, next) {
    try {
      const invoice = await billingService.getInvoiceById(req.user.id, req.params.id);
      return successResponse(res, 200, 'Invoice details retrieved successfully', { invoice });
    } catch (error) {
      next(error);
    }
  }

  async cancelInvoice(req, res, next) {
    try {
      const { reason = 'Cancelled by merchant' } = req.body;
      const result = await billingService.cancelInvoice(req.user.id, req.params.id, reason);
      return successResponse(res, 200, 'Invoice cancelled and Credit Note generated successfully', result);
    } catch (error) {
      next(error);
    }
  }
}

export default new BillingController();
