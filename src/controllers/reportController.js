import reportService from '../services/reportService.js';
import { successResponse } from '../utils/apiResponse.js';

class ReportController {
  async getDailySalesReport(req, res, next) {
    try {
      const { date, startDate, endDate } = req.query;
      const report = await reportService.getDailySalesReport(req.user.id, { date, startDate, endDate });
      return successResponse(res, 200, 'Daily sales report retrieved successfully', report);
    } catch (error) {
      next(error);
    }
  }

  async getGstTaxSummary(req, res, next) {
    try {
      const { startDate, endDate } = req.query;
      const report = await reportService.getGstTaxSummary(req.user.id, { startDate, endDate });
      return successResponse(res, 200, 'GST tax summary retrieved successfully', report);
    } catch (error) {
      next(error);
    }
  }

  async getGstRateWiseSummary(req, res, next) {
    try {
      const { startDate, endDate } = req.query;
      const report = await reportService.getGstRateWiseSummary(req.user.id, { startDate, endDate });
      return successResponse(res, 200, 'GST rate-wise summary retrieved successfully', report);
    } catch (error) {
      next(error);
    }
  }

  async getHsnWiseSummary(req, res, next) {
    try {
      const { startDate, endDate } = req.query;
      const report = await reportService.getHsnWiseSummary(req.user.id, { startDate, endDate });
      return successResponse(res, 200, 'HSN-wise sales summary retrieved successfully', report);
    } catch (error) {
      next(error);
    }
  }

  async getGstInvoiceWiseDetails(req, res, next) {
    try {
      const { startDate, endDate, page = 1, limit = 20 } = req.query;
      const report = await reportService.getGstInvoiceWiseDetails(req.user.id, { startDate, endDate, page, limit });
      return successResponse(res, 200, 'GST invoice-wise details retrieved successfully', report);
    } catch (error) {
      next(error);
    }
  }

  async getCreditNotesReport(req, res, next) {
    try {
      const { startDate, endDate, page = 1, limit = 20 } = req.query;
      const report = await reportService.getCreditNotesReport(req.user.id, { startDate, endDate, page, limit });
      return successResponse(res, 200, 'Credit notes report retrieved successfully', report);
    } catch (error) {
      next(error);
    }
  }

  async getCurrentStockReport(req, res, next) {
    try {
      const { category, search, page = 1, limit = 20 } = req.query;
      const report = await reportService.getCurrentStockReport(req.user.id, { category, search, page, limit });
      return successResponse(res, 200, 'Current stock report retrieved successfully', report);
    } catch (error) {
      next(error);
    }
  }

  async getStockValuationReport(req, res, next) {
    try {
      const report = await reportService.getStockValuationReport(req.user.id);
      return successResponse(res, 200, 'Stock valuation report retrieved successfully', report);
    } catch (error) {
      next(error);
    }
  }

  async getLowStockReport(req, res, next) {
    try {
      const { page = 1, limit = 20 } = req.query;
      const report = await reportService.getLowStockReport(req.user.id, { page, limit });
      return successResponse(res, 200, 'Low stock report retrieved successfully', report);
    } catch (error) {
      next(error);
    }
  }

  async getProductProfitabilityReport(req, res, next) {
    try {
      const { startDate, endDate, page = 1, limit = 20 } = req.query;
      const report = await reportService.getProductProfitabilityReport(req.user.id, { startDate, endDate, page, limit });
      return successResponse(res, 200, 'Product profitability report retrieved successfully', report);
    } catch (error) {
      next(error);
    }
  }

  async getCustomerOutstandingReport(req, res, next) {
    try {
      const report = await reportService.getCustomerOutstandingReport(req.user.id, req.query);
      return successResponse(res, 200, 'Customer outstanding report retrieved successfully', report);
    } catch (error) {
      next(error);
    }
  }

  async getSupplierOutstandingReport(req, res, next) {
    try {
      const report = await reportService.getSupplierOutstandingReport(req.user.id, req.query);
      return successResponse(res, 200, 'Supplier outstanding report retrieved successfully', report);
    } catch (error) {
      next(error);
    }
  }
}

export default new ReportController();
