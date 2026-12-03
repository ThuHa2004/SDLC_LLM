// Chế độ bảo trì: người dùng thường KHÔNG gửi tin / tạo / sửa / bật web được (vẫn xem được). Admin không bị chặn.
const settings = require('../services/settings');
const { fail } = require('../utils/response');

module.exports = async (req, res, next) => {
  try {
    if (req.method === 'GET' || req.user?.role === 'admin') return next();
    const s = await settings.all();
    if (s['system.maintenance']) return fail(res, s['system.maintenance_message'], 503);
    return next();
  } catch (e) {
    return next(e);
  }
};
