import { DataTypes } from 'sequelize';
import { sequelize } from '../config/database.js';

const StockAdjustment = sequelize.define('StockAdjustment', {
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
  adjustmentNumber: {
    type: DataTypes.STRING,
    allowNull: false,
  },
  adjustmentDate: {
    type: DataTypes.DATE,
    defaultValue: DataTypes.NOW,
  },
  adjustmentType: {
    type: DataTypes.STRING,
    allowNull: false,
    validate: {
      isIn: [['INCREASE', 'DECREASE', 'DAMAGE', 'LOST', 'EXPIRED', 'OPENING_CORRECTION']]
    }
  },
  productId: {
    type: DataTypes.UUID,
    allowNull: false,
    references: {
      model: 'products',
      key: 'id'
    },
    onDelete: 'CASCADE',
  },
  quantity: {
    type: DataTypes.DECIMAL(10, 2),
    allowNull: false,
    validate: {
      min: 0.01
    }
  },
  previousStock: {
    type: DataTypes.DECIMAL(10, 2),
    allowNull: false,
  },
  newStock: {
    type: DataTypes.DECIMAL(10, 2),
    allowNull: false,
  },
  unitCost: {
    type: DataTypes.DECIMAL(10, 2),
    defaultValue: 0.00,
  },
  totalCost: {
    type: DataTypes.DECIMAL(12, 2),
    defaultValue: 0.00,
  },
  reason: {
    type: DataTypes.TEXT,
    allowNull: false,
  },
  notes: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  createdById: {
    type: DataTypes.UUID,
    allowNull: true,
    references: {
      model: 'users',
      key: 'id'
    },
    onDelete: 'SET NULL',
  }
}, {
  timestamps: true,
  tableName: 'stock_adjustments',
  indexes: [
    {
      fields: ['userId', 'adjustmentDate']
    },
    {
      fields: ['userId', 'productId']
    }
  ]
});

export default StockAdjustment;
