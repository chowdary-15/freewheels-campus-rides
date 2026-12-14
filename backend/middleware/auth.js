const { verifyToken } = require('../config/jwt');
const User = require('../users/users.model');

const auth = async (req, res, next) => {
  try {
    const authHeader = req.header('Authorization');
    if (!authHeader) return res.status(401).json({ message: 'No token, authorization denied' });
    if (!authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ message: 'Token format invalid. Use: Bearer <token>' });
    }

    const token = authHeader.slice(7).trim();
    const decoded = verifyToken(token);

    const user = await User.findById(decoded.userId).select('name role college suspended blocked passwordChangedAt');
    if (!user) return res.status(401).json({ message: 'User not found' });

    if (user.suspended || user.blocked) {
      return res.status(403).json({ message: 'Your account has been blocked by admin' });
    }

    // Tokens issued before the last password change are no longer valid.
    if (user.passwordChangedAt && decoded.iat * 1000 < user.passwordChangedAt.getTime() - 1000) {
      return res.status(401).json({ message: 'Session expired. Please log in again.' });
    }

    // Attach identity so controllers can use req.user.name / role / college safely.
    req.user = { ...decoded, name: user.name, role: user.role, college: user.college };
    next();
  } catch (error) {
    if (error.name === 'TokenExpiredError') return res.status(401).json({ message: 'Token has expired' });
    if (error.name === 'JsonWebTokenError' || error.name === 'NotBeforeError') {
      return res.status(401).json({ message: 'Token is not valid' });
    }
    console.error('Auth middleware error:', error.message);
    return res.status(500).json({ message: 'Authentication failed' });
  }
};

module.exports = auth;
