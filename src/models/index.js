import { sequelize } from '../config/database.js';
import User from './User.js';
import Product from './Product.js';
import Invoice from './Invoice.js';
import InvoiceItem from './InvoiceItem.js';
import BusinessProfile from './BusinessProfile.js';
import License from './License.js';

// User and License Relations
User.hasOne(License, { foreignKey: 'assignedUserId', as: 'license', onDelete: 'SET NULL' });
License.belongsTo(User, { foreignKey: 'assignedUserId', as: 'user' });

// User and Invoice Relations
User.hasMany(Invoice, { foreignKey: 'userId', as: 'invoices' });
Invoice.belongsTo(User, { foreignKey: 'userId', as: 'user' });

// User and Product Relations
User.hasMany(Product, { foreignKey: 'userId', as: 'products' });
Product.belongsTo(User, { foreignKey: 'userId', as: 'user' });

// Invoice and InvoiceItem Relations
Invoice.hasMany(InvoiceItem, { foreignKey: 'invoiceId', as: 'items', onDelete: 'CASCADE' });
InvoiceItem.belongsTo(Invoice, { foreignKey: 'invoiceId', as: 'invoice' });

// Product and InvoiceItem Relations
Product.hasMany(InvoiceItem, { foreignKey: 'productId', as: 'invoiceItems' });
InvoiceItem.belongsTo(Product, { foreignKey: 'productId', as: 'product' });

// User and BusinessProfile Relations
User.hasOne(BusinessProfile, { foreignKey: 'userId', as: 'businessProfile', onDelete: 'CASCADE' });
BusinessProfile.belongsTo(User, { foreignKey: 'userId', as: 'user' });

export { sequelize, User, Product, Invoice, InvoiceItem, BusinessProfile, License };
