import { BusinessProfile } from '../models/index.js';
import { isValidGSTIN, getStateCode, getStateName } from './gstService.js';

class BusinessService {
  async getProfile(userId) {
    let profile = await BusinessProfile.findOne({ where: { userId } });
    
    if (!profile) {
      profile = await BusinessProfile.create({ 
        userId,
        gstRegistrationType: 'UNREGISTERED',
        state: 'Karnataka',
        stateCode: '29',
        isGstEnabled: false,
        gstInvoicePrefix: 'GST'
      });
    }
    
    return profile;
  }

  async updateProfile(userId, updateData) {
    let profile = await BusinessProfile.findOne({ where: { userId } });
    
    const fields = [
      'businessName', 'tagline', 'address', 'phone', 
      'email', 'gstin', 'website', 'currency', 
      'termsAndConditions', 'footerMessage',
      'gstRegistrationType', 'state', 'stateCode',
      'isGstEnabled', 'gstInvoicePrefix', 'defaultTaxRate'
    ];
    
    const validData = {};
    fields.forEach(field => {
      if (field in updateData) {
        validData[field] = updateData[field];
      }
    });

    // Validate GSTIN if provided
    if (validData.gstin && validData.gstin.trim()) {
      const cleanGstin = validData.gstin.trim().toUpperCase();
      if (!isValidGSTIN(cleanGstin)) {
        const error = new Error('Invalid Indian GSTIN format. Must be a 15-character valid GSTIN (e.g., 29ABCDE1234F1Z5)');
        error.statusCode = 400;
        throw error;
      }
      validData.gstin = cleanGstin;
      // Auto-extract state code if not manually set
      if (!validData.stateCode) {
        validData.stateCode = cleanGstin.slice(0, 2);
        validData.state = getStateName(validData.stateCode);
      }
    }

    if (validData.state && !validData.stateCode) {
      validData.stateCode = getStateCode(validData.state);
    }

    // Set registration type based on GST enable status if needed
    if (validData.isGstEnabled !== undefined) {
      validData.isGstEnabled = Boolean(validData.isGstEnabled);
      if (validData.isGstEnabled && (!validData.gstRegistrationType || validData.gstRegistrationType === 'UNREGISTERED')) {
        validData.gstRegistrationType = 'REGULAR';
      } else if (!validData.isGstEnabled) {
        validData.gstRegistrationType = 'UNREGISTERED';
      }
    }

    if (profile) {
      await profile.update(validData);
    } else {
      profile = await BusinessProfile.create({
        userId,
        ...validData
      });
    }
    
    return profile;
  }
}

export default new BusinessService();
