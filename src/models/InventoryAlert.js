import { DataTypes } from 'sequelize';
import { sequelize } from '../config/database.js';

const InventoryAlert = sequelize.define('InventoryAlert', {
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
  alertType: {
    type: DataTypes.STRING,
    allowNull: false,
    validate: {
      isIn: [['LOW_STOCK', 'OUT_OF_STOCK']]
    }
  },
  currentStock: {
    type: DataTypes.DECIMAL(10, 2),
    allowNull: false,
  },
  threshold: {
    type: DataTypes.DECIMAL(10, 2),
    allowNull: false,
  },
  isDismissed: {
    type: DataTypes.BOOLEAN,
    defaultValue: false,
  },
  lastTriggeredAt: {
    type: DataTypes.DATE,
    defaultValue: DataTypes.NOW,
  }
}, {
  timestamps: true,
  tableName: 'inventory_alerts',
  indexes: [
    {
      unique: true,
      fields: ['userId', 'productId', 'alertType']
    },
    {
      fields: ['userId', 'isDismissed']
    }
  ]
});

export default InventoryAlert;
