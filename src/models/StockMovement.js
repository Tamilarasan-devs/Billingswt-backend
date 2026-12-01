import { DataTypes } from 'sequelize';
import { sequelize } from '../config/database.js';

const StockMovement = sequelize.define('StockMovement', {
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
  productId: {
    type: DataTypes.UUID,
    allowNull: false,
    references: {
      model: 'products',
      key: 'id'
    },
    onDelete: 'CASCADE',
  },
  movementType: {
    type: DataTypes.STRING,
    allowNull: false,
    validate: {
      isIn: [[
        'PURCHASE_IN', 'SALE_OUT', 'MANUAL_IN', 'MANUAL_OUT', 'DAMAGE', 
        'CUSTOMER_RETURN', 'PURCHASE_RETURN', 'STOCK_TRANSFER_IN', 
        'STOCK_TRANSFER_OUT', 'OPENING_STOCK', 'REVERSAL', 'LOST', 
        'EXPIRED', 'ADJUSTMENT'
      ]]
    }
  },
  quantity: {
    type: DataTypes.DECIMAL(10, 2),
    allowNull: false,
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
    allowNull: true,
  },
  totalCost: {
    type: DataTypes.DECIMAL(12, 2),
    defaultValue: 0.00,
    allowNull: true,
  },
  referenceId: {
    type: DataTypes.STRING,
    allowNull: true,
  },
  referenceType: {
    type: DataTypes.STRING,
    allowNull: true,
  },
  reason: {
    type: DataTypes.TEXT,
    allowNull: true,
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
  tableName: 'stock_movements',
  indexes: [
    {
      fields: ['userId', 'productId']
    },
    {
      fields: ['userId', 'createdAt']
    }
  ]
});

export default StockMovement;
