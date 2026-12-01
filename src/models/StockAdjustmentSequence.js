import { DataTypes } from 'sequelize';
import { sequelize } from '../config/database.js';

const StockAdjustmentSequence = sequelize.define('StockAdjustmentSequence', {
  id: {
    type: DataTypes.UUID,
    defaultValue: DataTypes.UUIDV4,
    primaryKey: true,
  },
  userId: {
    type: DataTypes.UUID,
    allowNull: false,
  },
  prefix: {
    type: DataTypes.STRING,
    allowNull: false,
    defaultValue: 'ADJ',
  },
  lastNumber: {
    type: DataTypes.INTEGER,
    allowNull: false,
    defaultValue: 0,
  }
}, {
  timestamps: true,
  tableName: 'stock_adjustment_sequences',
  indexes: [
    {
      unique: true,
      fields: ['userId', 'prefix']
    }
  ]
});

export default StockAdjustmentSequence;
