// [LOCKED] Khởi động: chờ DB, tạo tài khoản quản trị lần đầu (ADMIN_EMAIL / ADMIN_PASSWORD trong .env;
// mặc định admin@shop.local / admin123 cho bản xem trước), mở cổng 4000
const bcrypt = require('bcryptjs');
const app = require('./app');
const pool = require('./db');

const ADMIN_EMAIL = process.env.ADMIN_EMAIL || 'admin@shop.local';
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'admin123';

(async () => {
  for (let i = 0; i < 40; i++) {
    try { await pool.query('SELECT 1'); break; } catch (e) { await new Promise((r) => setTimeout(r, 2000)); }
  }
  const [rows] = await pool.query('SELECT id FROM users WHERE email=?', [ADMIN_EMAIL]);
  if (!rows.length) {
    await pool.query("INSERT INTO users(email,password_hash,name,role) VALUES (?,?,?,'admin')", [
      ADMIN_EMAIL, await bcrypt.hash(ADMIN_PASSWORD, 10), 'Quản trị viên',
    ]);
  }
  app.listen(4000, '0.0.0.0', () => console.log('api :4000'));
})().catch((e) => { console.error(e); process.exit(1); });
