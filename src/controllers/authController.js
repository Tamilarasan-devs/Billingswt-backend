import authService from '../services/authService.js';
import { successResponse } from '../utils/apiResponse.js';

class AuthController {
  async register(req, res, next) {
    try {
      const user = await authService.registerUser(req.body);
      
      const userWithoutPassword = user.toJSON();
      delete userWithoutPassword.password;

      return successResponse(res, 201, 'User registered successfully', { user: userWithoutPassword });
    } catch (error) {
      next(error);
    }
  }

  async login(req, res, next) {
    try {
      const { email, password } = req.body;
      const data = await authService.loginUser(email, password);
      
      return successResponse(res, 200, 'Login successful', data);
    } catch (error) {
      next(error);
    }
  }

  async profile(req, res, next) {
    try {
      // req.user is populated by the authMiddleware
      const user = await authService.getUserById(req.user.id);
      return successResponse(res, 200, 'Profile retrieved successfully', { user });
    } catch (error) {
      next(error);
    }
  }

  async renewLicense(req, res, next) {
    try {
      const license = await authService.renewLicense(req.user.id, req.body.licenseKey);
      return successResponse(res, 200, 'License renewed and reactivated successfully', { license });
    } catch (error) {
      next(error);
    }
  }
}

export default new AuthController();
