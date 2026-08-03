import { License } from '../models/index.js';

const licenseMiddleware = async (req, res, next) => {
  try {
    // Bypass license checks for Super Admin users
    if (req.user && req.user.role === 'SUPER_ADMIN') {
      return next();
    }

    const license = req.user?.license || await License.findOne({ where: { assignedUserId: req.user.id } });

    if (!license) {
      return res.status(403).json({
        success: false,
        errorCode: 'LICENSE_MISSING',
        message: 'No active SaaS license found for this account. Please purchase or input a valid license key.'
      });
    }

    if (license.status === 'DISABLED') {
      return res.status(403).json({
        success: false,
        errorCode: 'LICENSE_DISABLED',
        message: 'Your software license has been revoked or disabled by an administrator. Please contact support.'
      });
    }

    // Check if expired
    const now = new Date();
    if (license.expiresAt && now > new Date(license.expiresAt)) {
      if (license.status !== 'EXPIRED') {
        license.status = 'EXPIRED';
        await license.save();
      }
      return res.status(403).json({
        success: false,
        errorCode: 'LICENSE_EXPIRED',
        message: 'Your SaaS license has expired. Invoicing functions are temporarily frozen. Please renew your license key.'
      });
    }

    next();
  } catch (error) {
    console.error('License verification error:', error);
    return res.status(500).json({
      success: false,
      message: 'Internal server error during software license verification.'
    });
  }
};

export default licenseMiddleware;
