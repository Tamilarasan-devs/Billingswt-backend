import { License, User, BusinessProfile } from '../models/index.js';
import { successResponse } from '../utils/apiResponse.js';
import crypto from 'crypto';

class LicenseController {
  async generateLicense(req, res, next) {
    try {
      const { plan = 'BASIC', durationDays = 365, count = 1 } = req.body;
      const createdLicenses = [];

      for (let i = 0; i < Math.min(count, 50); i++) {
        const randomHex1 = crypto.randomBytes(2).toString('hex').toUpperCase();
        const randomHex2 = crypto.randomBytes(2).toString('hex').toUpperCase();
        const year = new Date().getFullYear();
        const key = `TB-${year}-${randomHex1}-${randomHex2}`;

        const license = await License.create({
          key,
          plan,
          durationDays: parseInt(durationDays, 10) || 365,
          status: 'UNUSED'
        });
        createdLicenses.push(license);
      }

      return successResponse(res, 201, `Successfully generated ${createdLicenses.length} license key(s)`, { licenses: createdLicenses });
    } catch (error) {
      next(error);
    }
  }

  async listLicenses(req, res, next) {
    try {
      const licenses = await License.findAll({
        include: [{
          model: User,
          as: 'user',
          attributes: ['id', 'fullName', 'email', 'mobileNumber']
        }],
        order: [['createdAt', 'DESC']]
      });

      return successResponse(res, 200, 'Licenses retrieved successfully', { licenses });
    } catch (error) {
      next(error);
    }
  }

  async listUsers(req, res, next) {
    try {
      const users = await User.findAll({
        attributes: ['id', 'fullName', 'email', 'mobileNumber', 'role', 'createdAt'],
        include: [
          { model: License, as: 'license' },
          { model: BusinessProfile, as: 'businessProfile' }
        ],
        order: [['createdAt', 'DESC']]
      });

      return successResponse(res, 200, 'Users retrieved successfully', { users });
    } catch (error) {
      next(error);
    }
  }

  async toggleLicenseStatus(req, res, next) {
    try {
      const { id } = req.params;
      const license = await License.findByPk(id);

      if (!license) {
        const error = new Error('License key not found');
        error.statusCode = 404;
        throw error;
      }

      if (license.status === 'DISABLED') {
        // Re-enable license
        if (!license.assignedUserId) {
          license.status = 'UNUSED';
        } else {
          const now = new Date();
          license.status = (license.expiresAt && now > new Date(license.expiresAt)) ? 'EXPIRED' : 'ACTIVE';
        }
      } else {
        license.status = 'DISABLED';
      }

      await license.save();
      return successResponse(res, 200, `License status updated to ${license.status}`, { license });
    } catch (error) {
      next(error);
    }
  }
}

export default new LicenseController();
