import { DataTypes } from 'sequelize';
import { sequelize } from '../config/database.js';

const PurchaseSequence = sequelize.define('PurchaseSequence', {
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
  prefix: {
    type: DataTypes.STRING,
    allowNull: false,
    defaultValue: 'PUR',
  },
  lastNumber: {
    type: DataTypes.INTEGER,
    allowNull: false,
    defaultValue: 0,
  }
}, {
  timestamps: true,
  tableName: 'purchase_sequences',
  indexes: [
    {
      unique: true,
      fields: ['userId', 'prefix']
    }
  ]
});

export default PurchaseSequence;
