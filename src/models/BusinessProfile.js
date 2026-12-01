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
  gstRegistrationType: {
    type: DataTypes.STRING,
    defaultValue: 'UNREGISTERED', // 'REGULAR', 'COMPOSITION', 'UNREGISTERED'
  },
  state: {
    type: DataTypes.STRING,
    defaultValue: 'Karnataka',
  },
  stateCode: {
    type: DataTypes.STRING,
    defaultValue: '29',
  },
  isGstEnabled: {
    type: DataTypes.BOOLEAN,
    defaultValue: false,
  },
  gstInvoicePrefix: {
    type: DataTypes.STRING,
    defaultValue: 'GST',
  },
  defaultTaxRate: {
    type: DataTypes.DECIMAL(5, 2),
    defaultValue: 0.00,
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
