import businessService from '../services/businessService.js';
import { successResponse } from '../utils/apiResponse.js';

class BusinessController {
  async getProfile(req, res, next) {
    try {
      const profile = await businessService.getProfile(req.user.id);
      return successResponse(res, 200, 'Business profile retrieved successfully', profile);
    } catch (error) {
      next(error);
    }
  }

  async updateProfile(req, res, next) {
    try {
      const profile = await businessService.updateProfile(req.user.id, req.body);
      return successResponse(res, 200, 'Business profile updated successfully', profile);
    } catch (error) {
      next(error);
    }
  }
}

export default new BusinessController();
