// Xác thực JWT: header  Authorization: Bearer <token>
const jwt = require('jsonwebtoken');
const users = require('../models/userModel');
const { fail } = require('../utils/response');

module.exports = async (req, res, next) => {
  const h = req.headers.authorization || '';
  const token = h.startsWith('Bearer ') ? h.slice(7) : null;
  if (!token) return fail(res, 'Chưa đăng nhập', 401);

  let payload;
  try {
    payload = jwt.verify(token, process.env.JWT_SECRET || 'dev-secret');
  } catch (e) {
    return fail(res, 'Token không hợp lệ hoặc đã hết hạn', 401);
  }

  try {
    const u = await users.findById(payload.id);      // role luôn lấy từ DB, không tin token
    if (!u) return fail(res, 'Tài khoản không tồn tại', 401);
    req.user = { ...payload, ...u };
    return next();
  } catch (e) {
    return next(e);                                  // lỗi DB không được làm user bị đăng xuất
  }
};