import { DataTypes } from 'sequelize';
import { sequelize } from '../config/database.js';

const SupplierPaymentSequence = sequelize.define('SupplierPaymentSequence', {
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
    defaultValue: 'SPAY',
  },
  lastNumber: {
    type: DataTypes.INTEGER,
    allowNull: false,
    defaultValue: 0,
  }
}, {
  timestamps: true,
  tableName: 'supplier_payment_sequences'
});

export default SupplierPaymentSequence;
