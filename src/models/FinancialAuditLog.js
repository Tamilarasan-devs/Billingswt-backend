import { DataTypes } from 'sequelize';
import { sequelize } from '../config/database.js';

const FinancialAuditLog = sequelize.define('FinancialAuditLog', {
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
  entityType: {
    type: DataTypes.STRING,
    allowNull: false,
    validate: {
      isIn: [['CUSTOMER', 'SUPPLIER']]
    }
  },
  entityId: {
    type: DataTypes.UUID,
    allowNull: false,
  },
  actionType: {
    type: DataTypes.STRING,
    allowNull: false,
    validate: {
      isIn: [['OPENING_BALANCE_ADJUSTMENT', 'MANUAL_ADJUSTMENT', 'PAYMENT_REVERSAL', 'CREDIT_LIMIT_UPDATE']]
    }
  },
  amountDelta: {
    type: DataTypes.DECIMAL(12, 2),
    allowNull: false,
    defaultValue: 0.00,
  },
  previousValue: {
    type: DataTypes.DECIMAL(12, 2),
    allowNull: true,
  },
  newValue: {
    type: DataTypes.DECIMAL(12, 2),
    allowNull: true,
  },
  referenceNumber: {
    type: DataTypes.STRING,
    allowNull: true,
  },
  reason: {
    type: DataTypes.TEXT,
    allowNull: false,
  },
  performedById: {
    type: DataTypes.UUID,
    allowNull: true,
  }
}, {
  timestamps: true,
  tableName: 'financial_audit_logs'
});

export default FinancialAuditLog;
