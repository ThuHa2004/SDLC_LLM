/** Chỉ cho phép các role được liệt kê. Dùng sau middleware auth. */
const requireRole = (...roles) => (req, res, next) => {
  if (!req.user || !roles.includes(req.user.role)) {
    return res.status(403).json({ message: 'Bạn không có quyền thực hiện thao tác này' });
  }
  next();
};

module.exports = { requireRole };
