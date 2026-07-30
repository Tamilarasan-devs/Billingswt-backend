import { sequelize } from '../config/database.js';
import User from './User.js';
import Product from './Product.js';
import Invoice from './Invoice.js';
import InvoiceItem from './InvoiceItem.js';

// User and Invoice Relations
User.hasMany(Invoice, { foreignKey: 'userId', as: 'invoices' });
Invoice.belongsTo(User, { foreignKey: 'userId', as: 'user' });

// Invoice and InvoiceItem Relations
Invoice.hasMany(InvoiceItem, { foreignKey: 'invoiceId', as: 'items', onDelete: 'CASCADE' });
InvoiceItem.belongsTo(Invoice, { foreignKey: 'invoiceId', as: 'invoice' });

// Product and InvoiceItem Relations
Product.hasMany(InvoiceItem, { foreignKey: 'productId', as: 'invoiceItems' });
InvoiceItem.belongsTo(Product, { foreignKey: 'productId', as: 'product' });

export { sequelize, User, Product, Invoice, InvoiceItem };
