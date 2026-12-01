import { sequelize } from '../config/database.js';
import User from './User.js';
import Product from './Product.js';
import Invoice from './Invoice.js';
import InvoiceItem from './InvoiceItem.js';
import BusinessProfile from './BusinessProfile.js';
import License from './License.js';
import InvoiceSequence from './InvoiceSequence.js';
import Customer from './Customer.js';
import Purchase from './Purchase.js';
import PurchaseItem from './PurchaseItem.js';
import PurchaseSequence from './PurchaseSequence.js';
import StockMovement from './StockMovement.js';
import CreditNote from './CreditNote.js';
import CreditNoteItem from './CreditNoteItem.js';
import CreditNoteSequence from './CreditNoteSequence.js';
import StockAdjustment from './StockAdjustment.js';
import StockAdjustmentSequence from './StockAdjustmentSequence.js';
import InventoryAlert from './InventoryAlert.js';
import Supplier from './Supplier.js';
import SupplierPayment from './SupplierPayment.js';
import SupplierPaymentAllocation from './SupplierPaymentAllocation.js';
import SupplierPaymentSequence from './SupplierPaymentSequence.js';
import CustomerPayment from './CustomerPayment.js';
import CustomerPaymentAllocation from './CustomerPaymentAllocation.js';
import CustomerPaymentSequence from './CustomerPaymentSequence.js';
import FinancialAuditLog from './FinancialAuditLog.js';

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

// User and InvoiceSequence Relations
User.hasOne(InvoiceSequence, { foreignKey: 'userId', as: 'invoiceSequence', onDelete: 'CASCADE' });
InvoiceSequence.belongsTo(User, { foreignKey: 'userId', as: 'user' });

// User and Customer Relations
User.hasMany(Customer, { foreignKey: 'userId', as: 'customers' });
Customer.belongsTo(User, { foreignKey: 'userId', as: 'user' });

// Customer and Invoice Relations
Customer.hasMany(Invoice, { foreignKey: 'customerId', as: 'invoices' });
Invoice.belongsTo(Customer, { foreignKey: 'customerId', as: 'customer' });

// User and Purchase Relations
User.hasMany(Purchase, { foreignKey: 'userId', as: 'purchases' });
Purchase.belongsTo(User, { foreignKey: 'userId', as: 'user' });

// Purchase and PurchaseItem Relations
Purchase.hasMany(PurchaseItem, { foreignKey: 'purchaseId', as: 'items', onDelete: 'CASCADE' });
PurchaseItem.belongsTo(Purchase, { foreignKey: 'purchaseId', as: 'purchase' });

// Product and PurchaseItem Relations
Product.hasMany(PurchaseItem, { foreignKey: 'productId', as: 'purchaseItems' });
PurchaseItem.belongsTo(Product, { foreignKey: 'productId', as: 'product' });

// User and PurchaseSequence Relations
User.hasOne(PurchaseSequence, { foreignKey: 'userId', as: 'purchaseSequence', onDelete: 'CASCADE' });
PurchaseSequence.belongsTo(User, { foreignKey: 'userId', as: 'user' });

// User and StockMovement Relations
User.hasMany(StockMovement, { foreignKey: 'userId', as: 'stockMovements' });
StockMovement.belongsTo(User, { foreignKey: 'userId', as: 'user' });

// Product and StockMovement Relations
Product.hasMany(StockMovement, { foreignKey: 'productId', as: 'stockMovements' });
StockMovement.belongsTo(Product, { foreignKey: 'productId', as: 'product' });

// User and CreditNote Relations
User.hasMany(CreditNote, { foreignKey: 'userId', as: 'creditNotes' });
CreditNote.belongsTo(User, { foreignKey: 'userId', as: 'user' });

// Invoice and CreditNote Relations
Invoice.hasMany(CreditNote, { foreignKey: 'invoiceId', as: 'creditNotes' });
CreditNote.belongsTo(Invoice, { foreignKey: 'invoiceId', as: 'invoice' });

// Customer and CreditNote Relations
Customer.hasMany(CreditNote, { foreignKey: 'customerId', as: 'creditNotes' });
CreditNote.belongsTo(Customer, { foreignKey: 'customerId', as: 'customer' });

// CreditNote and CreditNoteItem Relations
CreditNote.hasMany(CreditNoteItem, { foreignKey: 'creditNoteId', as: 'items', onDelete: 'CASCADE' });
CreditNoteItem.belongsTo(CreditNote, { foreignKey: 'creditNoteId', as: 'creditNote' });

// Product and CreditNoteItem Relations
Product.hasMany(CreditNoteItem, { foreignKey: 'productId', as: 'creditNoteItems' });
CreditNoteItem.belongsTo(Product, { foreignKey: 'productId', as: 'product' });

// User and CreditNoteSequence Relations
User.hasOne(CreditNoteSequence, { foreignKey: 'userId', as: 'creditNoteSequence', onDelete: 'CASCADE' });
CreditNoteSequence.belongsTo(User, { foreignKey: 'userId', as: 'user' });

// StockAdjustment Relations
User.hasMany(StockAdjustment, { foreignKey: 'userId', as: 'stockAdjustments', onDelete: 'CASCADE' });
StockAdjustment.belongsTo(User, { foreignKey: 'userId', as: 'user' });
Product.hasMany(StockAdjustment, { foreignKey: 'productId', as: 'stockAdjustments', onDelete: 'CASCADE' });
StockAdjustment.belongsTo(Product, { foreignKey: 'productId', as: 'product' });

// StockAdjustmentSequence Relations
User.hasOne(StockAdjustmentSequence, { foreignKey: 'userId', as: 'stockAdjustmentSequence', onDelete: 'CASCADE' });
StockAdjustmentSequence.belongsTo(User, { foreignKey: 'userId', as: 'user' });

// InventoryAlert Relations
User.hasMany(InventoryAlert, { foreignKey: 'userId', as: 'inventoryAlerts', onDelete: 'CASCADE' });
InventoryAlert.belongsTo(User, { foreignKey: 'userId', as: 'user' });
Product.hasMany(InventoryAlert, { foreignKey: 'productId', as: 'inventoryAlerts', onDelete: 'CASCADE' });
InventoryAlert.belongsTo(Product, { foreignKey: 'productId', as: 'product' });

// Supplier & Purchase Relations
User.hasMany(Supplier, { foreignKey: 'userId', as: 'suppliers', onDelete: 'CASCADE' });
Supplier.belongsTo(User, { foreignKey: 'userId', as: 'user' });
Supplier.hasMany(Purchase, { foreignKey: 'supplierId', as: 'purchases' });
Purchase.belongsTo(Supplier, { foreignKey: 'supplierId', as: 'supplier' });

// SupplierPayment Relations
User.hasMany(SupplierPayment, { foreignKey: 'userId', as: 'supplierPayments', onDelete: 'CASCADE' });
SupplierPayment.belongsTo(User, { foreignKey: 'userId', as: 'user' });
Supplier.hasMany(SupplierPayment, { foreignKey: 'supplierId', as: 'payments' });
SupplierPayment.belongsTo(Supplier, { foreignKey: 'supplierId', as: 'supplier' });
Purchase.hasMany(SupplierPayment, { foreignKey: 'purchaseId', as: 'directPayments' });
SupplierPayment.belongsTo(Purchase, { foreignKey: 'purchaseId', as: 'purchase' });

// SupplierPaymentAllocation Relations
SupplierPayment.hasMany(SupplierPaymentAllocation, { foreignKey: 'supplierPaymentId', as: 'allocations', onDelete: 'CASCADE' });
SupplierPaymentAllocation.belongsTo(SupplierPayment, { foreignKey: 'supplierPaymentId', as: 'payment' });
Purchase.hasMany(SupplierPaymentAllocation, { foreignKey: 'purchaseId', as: 'paymentAllocations' });
SupplierPaymentAllocation.belongsTo(Purchase, { foreignKey: 'purchaseId', as: 'purchase' });

// SupplierPaymentSequence Relations
User.hasOne(SupplierPaymentSequence, { foreignKey: 'userId', as: 'supplierPaymentSequence', onDelete: 'CASCADE' });
SupplierPaymentSequence.belongsTo(User, { foreignKey: 'userId', as: 'user' });

// CustomerPayment Relations
User.hasMany(CustomerPayment, { foreignKey: 'userId', as: 'customerPayments', onDelete: 'CASCADE' });
CustomerPayment.belongsTo(User, { foreignKey: 'userId', as: 'user' });
Customer.hasMany(CustomerPayment, { foreignKey: 'customerId', as: 'payments' });
CustomerPayment.belongsTo(Customer, { foreignKey: 'customerId', as: 'customer' });
Invoice.hasMany(CustomerPayment, { foreignKey: 'invoiceId', as: 'directPayments' });
CustomerPayment.belongsTo(Invoice, { foreignKey: 'invoiceId', as: 'invoice' });

// CustomerPaymentAllocation Relations
CustomerPayment.hasMany(CustomerPaymentAllocation, { foreignKey: 'customerPaymentId', as: 'allocations', onDelete: 'CASCADE' });
CustomerPaymentAllocation.belongsTo(CustomerPayment, { foreignKey: 'customerPaymentId', as: 'payment' });
Invoice.hasMany(CustomerPaymentAllocation, { foreignKey: 'invoiceId', as: 'paymentAllocations' });
CustomerPaymentAllocation.belongsTo(Invoice, { foreignKey: 'invoiceId', as: 'invoice' });

// CustomerPaymentSequence Relations
User.hasOne(CustomerPaymentSequence, { foreignKey: 'userId', as: 'customerPaymentSequence', onDelete: 'CASCADE' });
CustomerPaymentSequence.belongsTo(User, { foreignKey: 'userId', as: 'user' });

// FinancialAuditLog Relations
User.hasMany(FinancialAuditLog, { foreignKey: 'userId', as: 'financialAuditLogs', onDelete: 'CASCADE' });
FinancialAuditLog.belongsTo(User, { foreignKey: 'userId', as: 'user' });

export { 
  sequelize, 
  User, 
  Product, 
  Invoice, 
  InvoiceItem, 
  BusinessProfile, 
  License, 
  InvoiceSequence, 
  Customer, 
  Purchase, 
  PurchaseItem, 
  PurchaseSequence, 
  StockMovement,
  CreditNote,
  CreditNoteItem,
  CreditNoteSequence,
  StockAdjustment,
  StockAdjustmentSequence,
  InventoryAlert,
  Supplier,
  SupplierPayment,
  SupplierPaymentAllocation,
  SupplierPaymentSequence,
  CustomerPayment,
  CustomerPaymentAllocation,
  CustomerPaymentSequence,
  FinancialAuditLog
};
