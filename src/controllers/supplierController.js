import supplierService from '../services/supplierService.js';
import supplierPaymentService from '../services/supplierPaymentService.js';
import { successResponse } from '../utils/apiResponse.js';

class SupplierController {
  async getSuppliers(req, res, next) {
    try {
      const { page = 1, limit = 10, search = '', status = '', outstandingOnly = 'false' } = req.query;
      const data = await supplierService.getSuppliers(req.user.id, {
        page,
        limit,
        search,
        status,
        outstandingOnly: outstandingOnly === 'true'
      });
      return successResponse(res, 200, 'Suppliers retrieved successfully', data);
    } catch (error) {
      next(error);
    }
  }

  async searchSuppliers(req, res, next) {
    try {
      const { query = '' } = req.query;
      const suppliers = await supplierService.searchSuppliers(req.user.id, query);
      return successResponse(res, 200, 'Supplier search results', { suppliers });
    } catch (error) {
      next(error);
    }
  }

  async getSupplier(req, res, next) {
    try {
      const data = await supplierService.getSupplierById(req.user.id, req.params.id);
      return successResponse(res, 200, 'Supplier details retrieved successfully', data);
    } catch (error) {
      next(error);
    }
  }

  async createSupplier(req, res, next) {
    try {
      const supplier = await supplierService.createSupplier(req.user.id, req.body);
      return successResponse(res, 201, 'Supplier created successfully', { supplier });
    } catch (error) {
      next(error);
    }
  }

  async updateSupplier(req, res, next) {
    try {
      const supplier = await supplierService.updateSupplier(req.user.id, req.params.id, req.body);
      return successResponse(res, 200, 'Supplier updated successfully', { supplier });
    } catch (error) {
      next(error);
    }
  }

  async deleteSupplier(req, res, next) {
    try {
      const result = await supplierService.deleteOrDeactivateSupplier(req.user.id, req.params.id);
      return successResponse(res, 200, result.message, result);
    } catch (error) {
      next(error);
    }
  }

  async adjustOpeningBalance(req, res, next) {
    try {
      const supplier = await supplierService.adjustOpeningBalance(req.user.id, req.params.id, req.body, req.user.id);
      return successResponse(res, 200, 'Supplier opening balance adjusted successfully', { supplier });
    } catch (error) {
      next(error);
    }
  }

  async getSupplierLedger(req, res, next) {
    try {
      const { startDate, endDate } = req.query;
      const data = await supplierService.getSupplierLedger(req.user.id, req.params.id, { startDate, endDate });
      return successResponse(res, 200, 'Supplier ledger retrieved successfully', data);
    } catch (error) {
      next(error);
    }
  }

  async getSupplierStatement(req, res, next) {
    try {
      const { startDate, endDate } = req.query;
      const data = await supplierService.getSupplierStatement(req.user.id, req.params.id, { startDate, endDate });
      return successResponse(res, 200, 'Supplier statement retrieved successfully', data);
    } catch (error) {
      next(error);
    }
  }

  async recordPayment(req, res, next) {
    try {
      const payment = await supplierPaymentService.recordPayment(req.user.id, req.body, req.user.id);
      return successResponse(res, 201, 'Supplier payment recorded successfully', { payment });
    } catch (error) {
      next(error);
    }
  }

  async getPayments(req, res, next) {
    try {
      const { page = 1, limit = 20, supplierId, status, paymentMethod, startDate, endDate } = req.query;
      const data = await supplierPaymentService.getPayments(req.user.id, {
        page,
        limit,
        supplierId,
        status,
        paymentMethod,
        startDate,
        endDate
      });
      return successResponse(res, 200, 'Supplier payments retrieved successfully', data);
    } catch (error) {
      next(error);
    }
  }

  async reversePayment(req, res, next) {
    try {
      const payment = await supplierPaymentService.reversePayment(req.user.id, req.params.paymentId, req.body, req.user.id);
      return successResponse(res, 200, 'Supplier payment reversed successfully', { payment });
    } catch (error) {
      next(error);
    }
  }
}

export default new SupplierController();
