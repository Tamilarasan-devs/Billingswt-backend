import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import { User, License } from '../models/index.js';

class AuthService {
  async registerUser(userData) {
    const { fullName, email, mobileNumber, password, licenseKey } = userData;

    // Validate license key before creating account
    const license = await License.findOne({ where: { key: licenseKey.trim() } });
    if (!license || license.status !== 'UNUSED') {
      const error = new Error('Invalid or already used License Key. Please contact support to purchase an active SaaS software license.');
      error.statusCode = 400;
      throw error;
    }
    
    // Check if user exists
    const existingUser = await User.findOne({ where: { email } });
    if (existingUser) {
      const error = new Error('Email is already registered');
      error.statusCode = 400;
      throw error;
    }

    // Hash password
    const salt = await bcrypt.genSalt(10);
    const hashedPassword = await bcrypt.hash(password, salt);

    // Create user
    const newUser = await User.create({
      fullName,
      email,
      mobileNumber,
      password: hashedPassword,
      role: 'USER'
    });

    // Activate and link license to new user
    license.assignedUserId = newUser.id;
    license.status = 'ACTIVE';
    license.activatedAt = new Date();
    license.expiresAt = new Date(Date.now() + (license.durationDays * 24 * 60 * 60 * 1000));
    await license.save();

    return newUser;
  }

  async loginUser(email, password) {
    // Find user by email (need to request password scope as it's excluded by default)
    const user = await User.scope('withPassword').findOne({ 
      where: { email },
      include: [{ model: License, as: 'license' }]
    });
    if (!user) {
      const error = new Error('Invalid email or password');
      error.statusCode = 401;
      throw error;
    }

    // Verify password
    const isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch) {
      const error = new Error('Invalid email or password');
      error.statusCode = 401;
      throw error;
    }

    // Generate token
    const token = this.generateToken(user.id);
    
    // Remove password from user object before returning
    const userWithoutPassword = user.toJSON();
    delete userWithoutPassword.password;

    return { user: userWithoutPassword, token };
  }

  async getUserById(userId) {
    const user = await User.findByPk(userId, {
      include: [{ model: License, as: 'license' }]
    });
    if (!user) {
      const error = new Error('User not found');
      error.statusCode = 404;
      throw error;
    }
    return user;
  }

  async renewLicense(userId, newKey) {
    const license = await License.findOne({ where: { key: newKey.trim() } });
    if (!license || license.status !== 'UNUSED') {
      const error = new Error('Invalid or already used License Key. Please input a fresh, unexpired license key.');
      error.statusCode = 400;
      throw error;
    }

    // Mark previous license as expired/superseded if present
    const existingLicense = await License.findOne({ where: { assignedUserId: userId, status: 'ACTIVE' } });
    if (existingLicense) {
      existingLicense.status = 'EXPIRED';
      await existingLicense.save();
    }

    // Assign and activate new license
    license.assignedUserId = userId;
    license.status = 'ACTIVE';
    license.activatedAt = new Date();
    license.expiresAt = new Date(Date.now() + (license.durationDays * 24 * 60 * 60 * 1000));
    await license.save();

    return license;
  }

  generateToken(id) {
    return jwt.sign({ id }, process.env.JWT_SECRET, {
      expiresIn: process.env.JWT_EXPIRES_IN || '24h',
    });
  }
}

export default new AuthService();
