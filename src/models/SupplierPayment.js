import { DataTypes } from 'sequelize';
import { sequelize } from '../config/database.js';

const SupplierPayment = sequelize.define('SupplierPayment', {
  id: {
    type: DataTypes.UUID,
    defaultValue: DataTypes.UUIDV4,
    primaryKey: true,
  },
  userId: {
    type: DataTypes.UUID,
    allowNull: false,
    references: {
      model: 'users',
      key: 'id'
    },
    onDelete: 'CASCADE',
  },
  supplierId: {
    type: DataTypes.UUID,
    allowNull: false,
    references: {
      model: 'suppliers',
      key: 'id'
    },
    onDelete: 'RESTRICT',
  },
  purchaseId: {
    type: DataTypes.UUID,
    allowNull: true,
    references: {
      model: 'purchases',
      key: 'id'
    },
    onDelete: 'SET NULL',
  },
  paymentNumber: {
    type: DataTypes.STRING,
    allowNull: false,
  },
  paymentDate: {
    type: DataTypes.DATE,
    allowNull: false,
    defaultValue: DataTypes.NOW,
  },
  amount: {
    type: DataTypes.DECIMAL(12, 2),
    allowNull: false,
  },
  allocatedAmount: {
    type: DataTypes.DECIMAL(12, 2),
    allowNull: false,
    defaultValue: 0.00,
  },
  unallocatedAmount: {
    type: DataTypes.DECIMAL(12, 2),
    allowNull: false,
    defaultValue: 0.00,
  },
  paymentMethod: {
    type: DataTypes.STRING,
    allowNull: false,
    defaultValue: 'Cash',
    validate: {
      isIn: [['Cash', 'UPI', 'Bank Transfer', 'Card', 'Cheque', 'Other']]
    }
  },
  transactionReference: {
    type: DataTypes.STRING,
    allowNull: true,
  },
  notes: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  status: {
    type: DataTypes.STRING,
    allowNull: false,
    defaultValue: 'COMPLETED',
    validate: {
      isIn: [['COMPLETED', 'REVERSED']]
    }
  },
  reversalReason: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  reversedAt: {
    type: DataTypes.DATE,
    allowNull: true,
  },
  reversedById: {
    type: DataTypes.UUID,
    allowNull: true,
  },
  idempotencyKey: {
    type: DataTypes.STRING,
    allowNull: true,
  },
  createdById: {
    type: DataTypes.UUID,
    allowNull: true,
  }
}, {
  timestamps: true,
  tableName: 'supplier_payments',
  indexes: [
    {
      unique: true,
      fields: ['userId', 'paymentNumber']
    }
  ]
});

export default SupplierPayment;
