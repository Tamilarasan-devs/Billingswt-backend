import billingService from '../services/billingService.js';
import { successResponse } from '../utils/apiResponse.js';

class BillingController {
  async createInvoice(req, res, next) {
    try {
      const invoice = await billingService.createInvoice(req.user.id, req.body);
      return successResponse(res, 201, 'Invoice created successfully', { invoice });
    } catch (error) {
      if (error.message.includes('Insufficient stock') || error.message.includes('not found')) {
        error.statusCode = 400; // Bad request for business logic validation errors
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
}

export default new BillingController();
