import { DataTypes } from 'sequelize';
import { sequelize } from '../config/database.js';

const BusinessProfile = sequelize.define('BusinessProfile', {
  id: {
    type: DataTypes.UUID,
    defaultValue: DataTypes.UUIDV4,
    primaryKey: true,
  },
  userId: {
    type: DataTypes.UUID,
    allowNull: false,
    unique: true,
    references: {
      model: 'users',
      key: 'id'
    },
    onDelete: 'CASCADE',
  },
  businessName: {
    type: DataTypes.STRING,
    defaultValue: '',
  },
  tagline: {
    type: DataTypes.STRING,
    defaultValue: '',
  },
  address: {
    type: DataTypes.STRING,
    defaultValue: '',
  },
  phone: {
    type: DataTypes.STRING,
    defaultValue: '',
  },
  email: {
    type: DataTypes.STRING,
    defaultValue: '',
  },
  gstin: {
    type: DataTypes.STRING,
    defaultValue: '',
  },
  website: {
    type: DataTypes.STRING,
    defaultValue: '',
  },
  currency: {
    type: DataTypes.STRING,
    defaultValue: '₹',
  },
  termsAndConditions: {
    type: DataTypes.TEXT,
    defaultValue: '',
  },
  footerMessage: {
    type: DataTypes.STRING,
    defaultValue: '',
  }
}, {
  timestamps: true,
  tableName: 'business_profiles',
});

export default BusinessProfile;
