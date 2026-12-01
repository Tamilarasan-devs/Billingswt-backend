import { DataTypes } from 'sequelize';
import { sequelize } from '../config/database.js';

const CustomerPaymentAllocation = sequelize.define('CustomerPaymentAllocation', {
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
  customerPaymentId: {
    type: DataTypes.UUID,
    allowNull: false,
    references: {
      model: 'customer_payments',
      key: 'id'
    },
    onDelete: 'CASCADE',
  },
  invoiceId: {
    type: DataTypes.UUID,
    allowNull: false,
    references: {
      model: 'invoices',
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
  tableName: 'customer_payment_allocations'
});

export default CustomerPaymentAllocation;
