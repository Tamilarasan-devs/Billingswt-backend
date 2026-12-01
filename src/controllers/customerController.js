import customerService from '../services/customerService.js';
import customerPaymentService from '../services/customerPaymentService.js';
import { successResponse } from '../utils/apiResponse.js';

class CustomerController {
  async getCustomers(req, res, next) {
    try {
      const { page = 1, limit = 10, search = '', outstandingOnly = 'false', creditStatus = '' } = req.query;
      const data = await customerService.getCustomers(
        req.user.id,
        page,
        limit,
        search,
        outstandingOnly === 'true',
        creditStatus
      );
      return successResponse(res, 200, 'Customers retrieved successfully', data);
    } catch (error) {
      next(error);
    }
  }

  async searchCustomers(req, res, next) {
    try {
      const { query = '' } = req.query;
      const customers = await customerService.searchCustomers(req.user.id, query);
      return successResponse(res, 200, 'Customers search results', { customers });
    } catch (error) {
      next(error);
    }
  }

  async getCustomer(req, res, next) {
    try {
      const data = await customerService.getCustomerById(req.user.id, req.params.id);
      return successResponse(res, 200, 'Customer details retrieved successfully', data);
    } catch (error) {
      next(error);
    }
  }

  async createCustomer(req, res, next) {
    try {
      const customer = await customerService.createCustomer(req.user.id, req.body);
      return successResponse(res, 201, 'Customer created successfully', { customer });
    } catch (error) {
      next(error);
    }
  }

  async updateCustomer(req, res, next) {
    try {
      const customer = await customerService.updateCustomer(req.user.id, req.params.id, req.body);
      return successResponse(res, 200, 'Customer updated successfully', { customer });
    } catch (error) {
      next(error);
    }
  }

  async deleteCustomer(req, res, next) {
    try {
      await customerService.deleteCustomer(req.user.id, req.params.id);
      return successResponse(res, 200, 'Customer deleted successfully');
    } catch (error) {
      next(error);
    }
  }

  async adjustOpeningBalance(req, res, next) {
    try {
      const customer = await customerService.adjustOpeningBalance(req.user.id, req.params.id, req.body, req.user.id);
      return successResponse(res, 200, 'Customer opening balance adjusted successfully', { customer });
    } catch (error) {
      next(error);
    }
  }

  async getCustomerLedger(req, res, next) {
    try {
      const { startDate, endDate } = req.query;
      const data = await customerService.getCustomerLedger(req.user.id, req.params.id, { startDate, endDate });
      return successResponse(res, 200, 'Customer ledger retrieved successfully', data);
    } catch (error) {
      next(error);
    }
  }

  async getCustomerStatement(req, res, next) {
    try {
      const { startDate, endDate } = req.query;
      const data = await customerService.getCustomerStatement(req.user.id, req.params.id, { startDate, endDate });
      return successResponse(res, 200, 'Customer statement retrieved successfully', data);
    } catch (error) {
      next(error);
    }
  }

  async recordPayment(req, res, next) {
    try {
      const payment = await customerPaymentService.recordPayment(req.user.id, req.body, req.user.id);
      return successResponse(res, 201, 'Customer payment recorded successfully', { payment });
    } catch (error) {
      next(error);
    }
  }

  async getPayments(req, res, next) {
    try {
      const { page = 1, limit = 20, customerId, status, paymentMethod, startDate, endDate } = req.query;
      const data = await customerPaymentService.getPayments(req.user.id, {
        page,
        limit,
        customerId,
        status,
        paymentMethod,
        startDate,
        endDate
      });
      return successResponse(res, 200, 'Customer payments retrieved successfully', data);
    } catch (error) {
      next(error);
    }
  }

  async allocateAdvance(req, res, next) {
    try {
      const payment = await customerPaymentService.allocateAdvance(
        req.user.id,
        req.params.paymentId,
        req.body.allocations
      );
      return successResponse(res, 200, 'Customer advance allocated successfully', { payment });
    } catch (error) {
      next(error);
    }
  }

  async reversePayment(req, res, next) {
    try {
      const payment = await customerPaymentService.reversePayment(req.user.id, req.params.paymentId, req.body, req.user.id);
      return successResponse(res, 200, 'Customer payment reversed successfully', { payment });
    } catch (error) {
      next(error);
    }
  }
}

export default new CustomerController();
