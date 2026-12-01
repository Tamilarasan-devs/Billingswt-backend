import { DataTypes } from 'sequelize';
import { sequelize } from '../config/database.js';

const SupplierPaymentAllocation = sequelize.define('SupplierPaymentAllocation', {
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
  supplierPaymentId: {
    type: DataTypes.UUID,
    allowNull: false,
    references: {
      model: 'supplier_payments',
      key: 'id'
    },
    onDelete: 'CASCADE',
  },
  purchaseId: {
    type: DataTypes.UUID,
    allowNull: false,
    references: {
      model: 'purchases',
      key: 'id'
    },
    onDelete: 'RESTRICT',
  },
  allocatedAmount: {
    type: DataTypes.DECIMAL(12, 2),
    allowNull: false,
  },
  status: {
    type: DataTypes.STRING,
    allowNull: false,
    defaultValue: 'ACTIVE',
    validate: {
      isIn: [['ACTIVE', 'REVERSED']]
    }
  }
}, {
  timestamps: true,
  tableName: 'supplier_payment_allocations'
});

export default SupplierPaymentAllocation;
