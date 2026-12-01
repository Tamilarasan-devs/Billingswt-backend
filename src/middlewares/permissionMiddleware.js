export const PERMISSIONS = {
  VIEW_CUSTOMERS: 'VIEW_CUSTOMERS',
  MANAGE_CUSTOMERS: 'MANAGE_CUSTOMERS',
  VIEW_SUPPLIERS: 'VIEW_SUPPLIERS',
  MANAGE_SUPPLIERS: 'MANAGE_SUPPLIERS',
  RECORD_CUSTOMER_PAYMENT: 'RECORD_CUSTOMER_PAYMENT',
  RECORD_SUPPLIER_PAYMENT: 'RECORD_SUPPLIER_PAYMENT',
  VIEW_FINANCIAL_LEDGERS: 'VIEW_FINANCIAL_LEDGERS',
  REVERSE_PAYMENT: 'REVERSE_PAYMENT',
  ADJUST_OPENING_BALANCE: 'ADJUST_OPENING_BALANCE',
  CREATE_CREDIT_SALE: 'CREATE_CREDIT_SALE'
};

/**
 * Role-based & Granular Financial Permission Middleware.
 * - Tenant Owners ('USER') and 'SUPER_ADMIN' hold all tenant financial permissions by default unless explicitly restricted in user.permissions array.
 * - Sub-accounts ('STAFF', 'CASHIER') must have the permission explicitly listed in user.permissions.
 */
export const hasPermission = (user, permission) => {
  if (!user) return false;
  if (user.role === 'SUPER_ADMIN') return true;
  if (Array.isArray(user.permissions)) {
    return user.permissions.includes(permission) || user.permissions.includes('*');
  }
  // Legacy / primary merchant owner accounts ('USER') without restricted permissions list have full store access
  return user.role === 'USER';
};

export const requirePermission = (permission) => {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({
        success: false,
        message: 'Authentication required'
      });
    }

    if (!hasPermission(req.user, permission)) {
      return res.status(403).json({
        success: false,
        message: `Access Denied: Missing required financial permission (${permission}).`
      });
    }

    next();
  };
};
