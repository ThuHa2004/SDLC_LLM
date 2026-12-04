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
  
  // Nâng cấp cơ chế quản lý tên miền Preview
  const previewColumns = [
    [
      'preview_slug',
      'VARCHAR(63) NULL UNIQUE'
    ],
    [
      'preview_route_status',
      "VARCHAR(20) NOT NULL DEFAULT 'inactive'"
    ],
    [
      'preview_active_run_id',
      'INT NULL'
    ]
  ];

  for (const [column, definition] of previewColumns) {
    const [existing] = await pool.query(
      `SELECT 1 FROM information_schema.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE()
        AND TABLE_NAME = 'conversations'
        AND COLUMN_NAME = ?`,
      [column]
    );

    if (!existing.length) {
      await pool.query(
        `ALTER TABLE conversations
        ADD COLUMN ${column} ${definition}`
      );

      console.log(`[schema] Đã bổ sung ${column}`);
    }
  }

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

  const domainManager =
    require('./services/domainManager');

  const previewManager =
    require('./services/previewManager');

  // Chờ Preview Proxy sẵn sàng.
  let proxyReady = false;

  for (let i = 0; i < 20; i++) {
    try {
      await domainManager.reloadProxy();

      proxyReady = true;
      console.log('[startup] Preview proxy ready');
      break;

    } catch (error) {
      console.warn(
        `[startup] Waiting for preview proxy (${i + 1}/20)`
      );

      await new Promise(
        resolve => setTimeout(resolve, 3000)
      );
    }
  }

  if (!proxyReady) {
    throw new Error('Preview proxy is not ready');
  }

  // Khôi phục website trước khi nhận request mới.
  await previewManager.reconcile();

  app.listen(5000, '0.0.0.0', () => {
    console.log('data-service chạy ở cổng 5000');
  });

})().catch((error) => {
  console.error('[startup]', error.message);
  process.exit(1);
});