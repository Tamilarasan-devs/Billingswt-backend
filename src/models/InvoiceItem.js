import { DataTypes } from 'sequelize';
import { sequelize } from '../config/database.js';

const InvoiceItem = sequelize.define('InvoiceItem', {
  id: {
    type: DataTypes.UUID,
    defaultValue: DataTypes.UUIDV4,
    primaryKey: true,
  },
  invoiceId: {
    type: DataTypes.UUID,
    allowNull: false,
  },
  productId: {
    type: DataTypes.UUID,
    allowNull: false,
  },
  unit: { type: DataTypes.STRING, allowNull: true },
  quantity: {
    type: DataTypes.DECIMAL(10, 2),
    allowNull: false,
    validate: {
      min: 0.01
    }
  },
  unitPrice: {
    type: DataTypes.DECIMAL(10, 2),
    allowNull: false,
  },
  subTotal: {
    type: DataTypes.DECIMAL(12, 2),
    allowNull: false,
  },
  unitCost: {
    type: DataTypes.DECIMAL(10, 2),
    defaultValue: 0.00,
    allowNull: true,
  },
  totalCost: {
    type: DataTypes.DECIMAL(12, 2),
    defaultValue: 0.00,
    allowNull: true,
  },
  // GST Tax Breakdown Fields
  hsnCode: {
    type: DataTypes.STRING,
    allowNull: true,
  },
  gstRate: {
    type: DataTypes.DECIMAL(5, 2),
    defaultValue: 0.00,
  },
  taxableAmount: {
    type: DataTypes.DECIMAL(12, 2),
    defaultValue: 0.00,
  },
  cgstRate: {
    type: DataTypes.DECIMAL(5, 2),
    defaultValue: 0.00,
  },
  cgstAmount: {
    type: DataTypes.DECIMAL(12, 2),
    defaultValue: 0.00,
  },
  sgstRate: {
    type: DataTypes.DECIMAL(5, 2),
    defaultValue: 0.00,
  },
  sgstAmount: {
    type: DataTypes.DECIMAL(12, 2),
    defaultValue: 0.00,
  },
  igstRate: {
    type: DataTypes.DECIMAL(5, 2),
    defaultValue: 0.00,
  },
  igstAmount: {
    type: DataTypes.DECIMAL(12, 2),
    defaultValue: 0.00,
  },
  taxInclusive: {
    type: DataTypes.BOOLEAN,
    defaultValue: true,
  }
}, {
  timestamps: true,
  tableName: 'invoice_items'
});

export default InvoiceItem;
