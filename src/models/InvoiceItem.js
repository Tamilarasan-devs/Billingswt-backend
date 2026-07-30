import { DataTypes } from 'sequelize';
import { sequelize } from '../config/database.js';

const InvoiceItem = sequelize.define('InvoiceItem', {
  id: {
    type: DataTypes.UUID,
    defaultValue: DataTypes.UUIDV4,
    primaryKey: true,
  },
  quantity: {
    type: DataTypes.INTEGER,
    allowNull: false,
    validate: {
      min: 1
    }
  },
  unitPrice: {
    type: DataTypes.DECIMAL(10, 2),
    allowNull: false,
  },
  subTotal: {
    type: DataTypes.DECIMAL(12, 2),
    allowNull: false,
  }
}, {
  timestamps: true,
  tableName: 'invoice_items'
});

export default InvoiceItem;
