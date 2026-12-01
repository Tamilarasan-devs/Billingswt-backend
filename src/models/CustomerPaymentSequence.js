import { DataTypes } from 'sequelize';
import { sequelize } from '../config/database.js';

const CustomerPaymentSequence = sequelize.define('CustomerPaymentSequence', {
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
    defaultValue: 'CPAY',
  },
  lastNumber: {
    type: DataTypes.INTEGER,
    allowNull: false,
    defaultValue: 0,
  }
}, {
  timestamps: true,
  tableName: 'customer_payment_sequences'
});

export default CustomerPaymentSequence;
