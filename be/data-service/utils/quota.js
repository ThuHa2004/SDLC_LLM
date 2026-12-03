// Hạn mức số lần tạo/sửa website mỗi người dùng mỗi ngày (cấu hình users.daily_run_limit; 0 = không giới hạn).
const pool = require('../db');
const settings = require('../services/settings');

// Trả null nếu còn lượt, hoặc câu thông báo nếu đã hết lượt hôm nay. Admin không bị giới hạn.
async function runQuotaExceeded(user) {
  if (user?.role === 'admin') return null;
  const limit = (await settings.all())['users.daily_run_limit'];
  if (!limit) return null;
  const [[r]] = await pool.query(
    `SELECT COUNT(*) n FROM runs r JOIN conversations c ON c.id=r.conversation_id
     WHERE c.user_id=? AND r.started_at >= CURDATE()`, [user.id]);
  if (r.n < limit) return null;
  return `Hôm nay bạn đã dùng hết ${limit} lượt tạo/sửa website. Bạn quay lại vào ngày mai nhé.`;
}

module.exports = { runQuotaExceeded };
