import bcrypt from 'bcrypt';
import { User, License, sequelize } from '../models/index.js';

export const initializeSystem = async () => {
  try {
    // Synchronize schema changes (create licenses table and role column on users)
    await sequelize.sync({ alter: true });
    console.log('Database models synchronized with alter: true.');

    // 1. Seed Super Admin account if it does not exist
    const adminEmail = process.env.ADMIN_EMAIL || 'admin@techbruce.com';
    const adminPassword = process.env.ADMIN_PASSWORD || 'Admin@123';
    
    let superAdmin = await User.findOne({ where: { email: adminEmail } });
    if (!superAdmin) {
      const salt = await bcrypt.genSalt(10);
      const hashedPassword = await bcrypt.hash(adminPassword, salt);

      superAdmin = await User.create({
        fullName: 'Super Admin',
        email: adminEmail,
        mobileNumber: '+1000000000',
        password: hashedPassword,
        role: 'SUPER_ADMIN'
      });
      console.log(`Super Admin account seeded successfully: ${adminEmail}`);
    } else if (superAdmin.role !== 'SUPER_ADMIN') {
      superAdmin.role = 'SUPER_ADMIN';
      await superAdmin.save();
      console.log(`Updated existing user ${adminEmail} to SUPER_ADMIN role.`);
    }

    // 2. Ensure existing users have a fallback active license
    const users = await User.findAll({ where: { role: 'USER' } });
    for (const user of users) {
      const existingLicense = await License.findOne({ where: { assignedUserId: user.id } });
      if (!existingLicense) {
        const legacyKey = `TB-LEGACY-${user.id.slice(0, 8).toUpperCase()}-${Math.floor(1000 + Math.random() * 9000)}`;
        await License.create({
          key: legacyKey,
          plan: 'PRO',
          durationDays: 365,
          status: 'ACTIVE',
          activatedAt: new Date(),
          expiresAt: new Date(Date.now() + 365 * 24 * 60 * 60 * 1000),
          assignedUserId: user.id
        });
        console.log(`Assigned legacy active license ${legacyKey} to existing user ${user.email}`);
      }
    }
  } catch (error) {
    console.error('System initialization error during startup:', error);
  }
};
