const superAdminMiddleware = (req, res, next) => {
  if (!req.user || req.user.role !== 'SUPER_ADMIN') {
    return res.status(403).json({
      success: false,
      message: 'Access Denied. Super Admin privileges required.'
    });
  }
  next();
};

export default superAdminMiddleware;
