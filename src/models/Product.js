import { DataTypes } from 'sequelize';
import { sequelize } from '../config/database.js';

const Product = sequelize.define('Product', {
  id: {
    type: DataTypes.UUID,
    defaultValue: DataTypes.UUIDV4,
    primaryKey: true,
  },
  userId: {
    type: DataTypes.UUID,
    allowNull: true,
  },
  productName: {
    type: DataTypes.STRING,
    allowNull: false,
  },
  productCode: {
    type: DataTypes.STRING,
    allowNull: false,
  },
  sku: {
    type: DataTypes.STRING,
    allowNull: true,
  },
  category: {
    type: DataTypes.STRING,
    allowNull: true,
  },
  subCategory: {
    type: DataTypes.STRING,
    allowNull: true,
  },
  barcode: {
    type: DataTypes.STRING,
    allowNull: true,
  },
  color: {
    type: DataTypes.STRING,
    allowNull: true,
  },
  size: {
    type: DataTypes.STRING,
    allowNull: true,
  },
  // Keep the existing column and response key for older clients.
  fabricType: {
    type: DataTypes.VIRTUAL,
    get() { return this.getDataValue('materialType'); },
    set(value) { this.setDataValue('materialType', value); },
  },
  materialType: {
    field: 'fabricType',
    type: DataTypes.STRING,
    allowNull: true,
  },
  itemType: {
    type: DataTypes.STRING,
    defaultValue: 'Product',
    allowNull: true,
  },
  unit: {
    type: DataTypes.STRING,
    defaultValue: 'Pcs',
    allowNull: true,
  },
  description: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  hsnCode: {
    type: DataTypes.STRING,
    allowNull: true,
  },
  gstRate: {
    type: DataTypes.DECIMAL(5, 2),
    defaultValue: 0.00,
    allowNull: true,
  },
  taxInclusive: {
    type: DataTypes.BOOLEAN,
    defaultValue: true,
    allowNull: true,
  },
  purchasePrice: {
    type: DataTypes.DECIMAL(10, 2),
    defaultValue: 0.00,
    allowNull: true,
  },
  averageCost: {
    type: DataTypes.DECIMAL(10, 2),
    defaultValue: 0.00,
    allowNull: true,
  },
  sellingPrice: {
    type: DataTypes.DECIMAL(10, 2),
    allowNull: false,
  },
  stockQuantity: {
    type: DataTypes.DECIMAL(10, 2),
    allowNull: false,
    defaultValue: 0,
    validate: {
      min: 0
    }
  },
  minimumStockLevel: {
    type: DataTypes.DECIMAL(10, 2),
    defaultValue: 5.00,
    allowNull: true,
  },
  reorderQuantity: {
    type: DataTypes.DECIMAL(10, 2),
    defaultValue: 10.00,
    allowNull: true,
  },
  maximumStockLevel: {
    type: DataTypes.DECIMAL(10, 2),
    allowNull: true,
  },
  batchNumber: {
    type: DataTypes.STRING(100),
    allowNull: true,
    defaultValue: null,
  },
  expiryDate: {
    type: DataTypes.DATEONLY,
    allowNull: true,
    defaultValue: null,
  }
}, {
  timestamps: true,
  tableName: 'products'
});

export default Product;
