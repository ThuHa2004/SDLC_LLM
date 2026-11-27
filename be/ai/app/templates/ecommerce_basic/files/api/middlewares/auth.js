const jwt = require('jsonwebtoken');

const SECRET = process.env.JWT_SECRET || 'dev-secret-change-me';

const signToken = (user) =>
  jwt.sign({ id: user.id, email: user.email, role: user.role }, SECRET, {
    expiresIn: process.env.JWT_EXPIRES_IN || '7d',
  });

const readToken = (req) => {
  const h = req.headers.authorization || '';
  return h.startsWith('Bearer ') ? h.slice(7) : null;
};

/** Bắt buộc đăng nhập */
function auth(req, res, next) {
  const token = readToken(req);
  if (!token) return res.status(401).json({ message: 'Bạn cần đăng nhập' });
  try {
    req.user = jwt.verify(token, SECRET);
    next();
  } catch {
    res.status(401).json({ message: 'Phiên đăng nhập không hợp lệ hoặc đã hết hạn' });
  }
}

/** Không bắt buộc đăng nhập; nếu có token hợp lệ thì gán req.user */
function optionalAuth(req, res, next) {
  const token = readToken(req);
  if (token) {
    try {
      req.user = jwt.verify(token, SECRET);
    } catch {
      /* bỏ qua */
    }
  }
  next();
}

module.exports = { auth, optionalAuth, signToken };
