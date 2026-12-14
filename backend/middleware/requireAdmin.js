// Lightweight admin guard: auth middleware already loaded the role from the database.
module.exports = (req, res, next) => {
  if (req.user?.role === 'admin') return next();
  return res.status(403).json({ message: 'Admin access required' });
};
