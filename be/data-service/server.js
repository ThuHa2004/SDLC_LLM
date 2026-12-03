// Entry point: chờ MySQL -> tạo admin mặc định -> mở cổng 5000
const bcrypt = require('bcryptjs');
const app = require('./app');
const pool = require('./db');

async function waitDb() {
  for (let i = 0; i < 40; i++) {
    try {
      await pool.query('SELECT 1');
      return;
    } catch (e) {
      console.log('Đợi MySQL...', i + 1, e.code || e.message);
      await new Promise((r) => setTimeout(r, 2000));
    }
  }
  throw new Error('Không kết nối được MySQL');
}

async function ensureAdmin() {
  const email = process.env.ADMIN_EMAIL || 'admin@studio.local';
  const pass = process.env.ADMIN_PASS || 'admin123';
  const [rows] = await pool.query('SELECT id FROM users WHERE email=?', [email]);
  if (rows.length) return;
  const hash = await bcrypt.hash(pass, 10);
  await pool.query(
    "INSERT INTO users(email,password_hash,name,role) VALUES (?,?,?,'admin')",
    [email, hash, 'Quản trị viên']
  );
  console.log('Đã tạo admin mặc định:', email);
}

// Nâng cấp CSDL cũ: cột preview_port (cổng cố định của hội thoại) + bảng cấu hình hệ thống
async function ensureSchema() {
  const [cols] = await pool.query(
    "SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='conversations' AND COLUMN_NAME='preview_port'");
  if (!cols.length) await pool.query('ALTER TABLE conversations ADD COLUMN preview_port INT NULL');
  const [g] = await pool.query(
    "SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='users' AND COLUMN_NAME='google_sub'");
  if (!g.length) await pool.query('ALTER TABLE users ADD COLUMN google_sub VARCHAR(64) NULL UNIQUE AFTER password_hash');
  const [rq] = await pool.query(
    "SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='runs' AND COLUMN_NAME='request'");
  if (!rq.length) await pool.query('ALTER TABLE runs ADD COLUMN request TEXT NULL AFTER template');
  await require('./services/settings').ensureSchema();
}

(async () => {
  await waitDb();
  await ensureSchema();
  await ensureAdmin();
  app.listen(5000, '0.0.0.0', () => console.log('data-service chạy ở cổng 5000'));
  // Bật lại các web con đang ghi "running" (vd sau khi khởi động lại máy)
  require('./services/previewManager').reconcile().catch((e) => console.error('[reconcile]', e.message));
})().catch((e) => {
  console.error(e);
  process.exit(1);
});