import { DataTypes } from 'sequelize';
import { sequelize } from '../config/database.js';

const Invoice = sequelize.define('Invoice', {
  id: {
    type: DataTypes.UUID,
    defaultValue: DataTypes.UUIDV4,
    primaryKey: true,
  },
  userId: {
    type: DataTypes.UUID,
    allowNull: true,
  },
  customerId: {
    type: DataTypes.UUID,
    allowNull: true,
  },
  invoiceNumber: {
    type: DataTypes.STRING,
    allowNull: false,
  },
  customerName: {
    type: DataTypes.STRING,
    allowNull: false,
  },
  customerMobile: {
    type: DataTypes.STRING,
    allowNull: false,
  },
  paymentMode: {
    type: DataTypes.STRING,
    defaultValue: 'Cash',
    allowNull: true,
  },
  discount: {
    type: DataTypes.DECIMAL(10, 2),
    defaultValue: 0.00,
    allowNull: true,
  },
  notes: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  invoiceDate: {
    type: DataTypes.DATE,
    defaultValue: DataTypes.NOW,
  },
  totalQuantity: {
    type: DataTypes.DECIMAL(10, 2),
    allowNull: true, // Mixed-unit invoices have no scalar quantity.
  },
  grandTotal: {
    type: DataTypes.DECIMAL(12, 2),
    allowNull: false,
  },
  // GST Tax Fields
  isGstInvoice: {
    type: DataTypes.BOOLEAN,
    defaultValue: false,
  },
  placeOfSupply: {
    type: DataTypes.STRING,
    defaultValue: '',
  },
  sellerGstinSnapshot: {
    type: DataTypes.STRING,
    allowNull: true,
  },
  buyerGstinSnapshot: {
    type: DataTypes.STRING,
    allowNull: true,
  },
  taxableAmount: {
    type: DataTypes.DECIMAL(12, 2),
    defaultValue: 0.00,
  },
  cgstAmount: {
    type: DataTypes.DECIMAL(12, 2),
    defaultValue: 0.00,
  },
  sgstAmount: {
    type: DataTypes.DECIMAL(12, 2),
    defaultValue: 0.00,
  },
  igstAmount: {
    type: DataTypes.DECIMAL(12, 2),
    defaultValue: 0.00,
  },
  totalTaxAmount: {
    type: DataTypes.DECIMAL(12, 2),
    defaultValue: 0.00,
  },
  taxCalculationSnapshot: {
    type: DataTypes.JSONB,
    allowNull: true,
  },
  paidAmount: {
    type: DataTypes.DECIMAL(12, 2),
    allowNull: false,
    defaultValue: 0.00,
  },
  outstandingAmount: {
    type: DataTypes.DECIMAL(12, 2),
    allowNull: false,
    defaultValue: 0.00,
  },
  paymentStatus: {
    type: DataTypes.STRING,
    allowNull: false,
    defaultValue: 'PAID', // 'PAID', 'PARTIALLY_PAID', 'DUE', 'CANCELLED'
    validate: {
      isIn: [['PAID', 'PARTIALLY_PAID', 'DUE', 'CANCELLED']]
    }
  },
  dueDate: {
    type: DataTypes.DATE,
    allowNull: true,
  },
  idempotencyKey: {
    type: DataTypes.STRING,
    allowNull: true,
  },
  createdById: {
    type: DataTypes.UUID,
    allowNull: true,
  },
  status: {
    type: DataTypes.STRING,
    defaultValue: 'ACTIVE', // 'ACTIVE', 'CANCELLED', 'RETURNED'
  }
}, {
  timestamps: true,
  tableName: 'invoices'
});

export default Invoice;
