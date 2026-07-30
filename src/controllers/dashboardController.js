import dashboardService from '../services/dashboardService.js';
import { successResponse } from '../utils/apiResponse.js';

class DashboardController {
  async getDashboardData(req, res, next) {
    try {
      const data = await dashboardService.getStats();
      return successResponse(res, 200, 'Dashboard data retrieved successfully', data);
    } catch (error) {
      next(error);
    }
  }
}

export default new DashboardController();
