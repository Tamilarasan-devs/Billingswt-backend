import { BusinessProfile } from '../models/index.js';

class BusinessService {
  async getProfile(userId) {
    let profile = await BusinessProfile.findOne({ where: { userId } });
    
    if (!profile) {
      profile = await BusinessProfile.create({ userId });
    }
    
    return profile;
  }

  async updateProfile(userId, updateData) {
    let profile = await BusinessProfile.findOne({ where: { userId } });
    
    const fields = [
      'businessName', 'tagline', 'address', 'phone', 
      'email', 'gstin', 'website', 'currency', 
      'termsAndConditions', 'footerMessage'
    ];
    
    const validData = {};
    fields.forEach(field => {
      if (field in updateData) {
        validData[field] = updateData[field];
      }
    });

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
