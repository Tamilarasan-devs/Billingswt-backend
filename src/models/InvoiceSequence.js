import { DataTypes } from 'sequelize';
import { sequelize } from '../config/database.js';

const InvoiceSequence = sequelize.define('InvoiceSequence', {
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
    defaultValue: 'TXB',
  },
  lastNumber: {
    type: DataTypes.INTEGER,
    allowNull: false,
    defaultValue: 0,
  }
}, {
  timestamps: true,
  tableName: 'invoice_sequences',
  indexes: [
    {
      unique: true,
      fields: ['userId', 'prefix']
    }
  ]
});

export default InvoiceSequence;
