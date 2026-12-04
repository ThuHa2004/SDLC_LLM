// CẤU HÌNH HỆ THỐNG (admin chỉnh trên giao diện, không cần sửa .env / build lại).
// Thứ tự ưu tiên khi đọc: giá trị admin đã lưu (bảng settings) > biến môi trường (.env) > mặc định trong code.
// API key được mã hóa AES-256-GCM trước khi lưu DB; không bao giờ trả về trình duyệt (chỉ trả dạng che).
const crypto = require('crypto');
const pool = require('../db');

const int = (min, max) => ({ type: 'int', min, max });

// Mỗi khóa: kiểu, ràng buộc, biến môi trường dự phòng, mặc định
const SCHEMA = {
  'ai.base_url': { type: 'url', env: 'DEEPSEEK_BASE_URL', def: 'https://api.deepseek.com' },
  'ai.model': { type: 'string', max: 100, env: 'DEEPSEEK_MODEL', def: 'deepseek-chat' },
  'ai.api_key': { type: 'secret', env: 'DEEPSEEK_API_KEY', def: '' },
  'ai.timeout_sec': { ...int(30, 600), def: 120 },
  'pipeline.max_fix_rounds': { ...int(0, 8), def: 4 },
  'pipeline.max_files_per_run': { ...int(5, 60), def: 25 },
  'qa.browser_enabled': { type: 'bool', def: true },
  'preview.port_min': { ...int(1024, 65535), env: 'PREVIEW_PORT_MIN', def: 7000 },
  'preview.port_max': { ...int(1024, 65535), env: 'PREVIEW_PORT_MAX', def: 7100 },
  'preview.max_running': { ...int(0, 200), def: 0 },              // 0 = không giới hạn
  // Địa chỉ công khai của web xem trước khi đưa lên Internet (Cloudflare Tunnel). Rỗng = http://<địa chỉ Studio>:<cổng>
  'preview.public_url': {
    type: 'string', max: 200, env: 'PREVIEW_PUBLIC_URL', def: '', allowEmpty: true,
    pattern: /^https?:\/\/[^\s]*\{port\}[^\s]*$/, patternMsg: 'phải là địa chỉ http(s) có chứa {port}, ví dụ https://p{port}.tenmien.com',
  },
  'users.allow_registration': { type: 'bool', def: true },
  'users.daily_run_limit': { ...int(0, 1000), def: 0 },           // 0 = không giới hạn
  'auth.google_enabled': { type: 'bool', def: false },
  'auth.google_client_id': {
    type: 'string', max: 200, env: 'GOOGLE_CLIENT_ID', def: '', allowEmpty: true,
    pattern: /^[\w.-]+\.apps\.googleusercontent\.com$/, patternMsg: 'phải có dạng ....apps.googleusercontent.com',
  },
  'system.maintenance': { type: 'bool', def: false },
  'system.maintenance_message': {
    type: 'string', max: 300,
    def: 'Hệ thống đang bảo trì để nâng cấp. Bạn vẫn xem được các website đã tạo; vui lòng quay lại sau ít phút nhé.',
  },
};

// ------------------------------------------------------------------ mã hóa API key
const encKey = () => crypto.createHash('sha256')
  .update(process.env.SETTINGS_SECRET || process.env.INTERNAL_TOKEN || process.env.JWT_SECRET || 'dev-settings').digest();

function encrypt(text) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', encKey(), iv);
  const data = Buffer.concat([c.update(String(text), 'utf8'), c.final()]);
  return `enc:v1:${iv.toString('base64')}:${c.getAuthTag().toString('base64')}:${data.toString('base64')}`;
}

function decrypt(stored) {
  try {
    const [, , iv, tag, data] = String(stored).split(':');
    const d = crypto.createDecipheriv('aes-256-gcm', encKey(), Buffer.from(iv, 'base64'));
    d.setAuthTag(Buffer.from(tag, 'base64'));
    return Buffer.concat([d.update(Buffer.from(data, 'base64')), d.final()]).toString('utf8');
  } catch (e) {
    console.error('[settings] Không giải mã được API key (đổi INTERNAL_TOKEN/SETTINGS_SECRET?):', e.message);
    return '';
  }
}

const mask = (s) => (s ? `••••••••${String(s).slice(-4)}` : '');

// ------------------------------------------------------------------ bảng + cache
async function ensureSchema() {
  await pool.query(`CREATE TABLE IF NOT EXISTS settings (
    \`key\` VARCHAR(80) PRIMARY KEY,
    value TEXT NOT NULL,
    updated_by INT NULL,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    FOREIGN KEY (updated_by) REFERENCES users(id) ON DELETE SET NULL
  ) ENGINE=InnoDB`);
  await pool.query(`CREATE TABLE IF NOT EXISTS setting_changes (
    id INT AUTO_INCREMENT PRIMARY KEY,
    \`key\` VARCHAR(80) NOT NULL,
    old_value TEXT NULL,
    new_value TEXT NULL,
    changed_by INT NULL,
    changed_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    KEY idx_changed_at (changed_at),
    FOREIGN KEY (changed_by) REFERENCES users(id) ON DELETE SET NULL
  ) ENGINE=InnoDB`);
}

let cache = null;
let cacheAt = 0;
const TTL = 5000;

async function rows() {
  if (cache && Date.now() - cacheAt < TTL) return cache;
  const [r] = await pool.query(
    'SELECT s.`key`, s.value, s.updated_at, u.name AS updated_by_name FROM settings s LEFT JOIN users u ON u.id=s.updated_by');
  cache = Object.fromEntries(r.map((x) => [x.key, x]));
  cacheAt = Date.now();
  return cache;
}

function envValue(spec) {
  const raw = spec.env ? process.env[spec.env] : undefined;
  if (raw === undefined || raw === '') return undefined;
  if (spec.type === 'int') return Number.parseInt(raw, 10);
  if (spec.type === 'bool') return /^(1|true|yes|on)$/i.test(raw);
  return raw;
}

function parseStored(spec, value) {
  if (spec.type === 'secret') return decrypt(value);
  try { return JSON.parse(value); } catch (_) { return value; }
}

// { key: { value, source: 'db'|'env'|'default', updated_at, updated_by_name } }  (value secret = bản rõ)
async function resolved() {
  const db = await rows();
  const out = {};
  for (const [key, spec] of Object.entries(SCHEMA)) {
    const row = db[key];
    const env = envValue(spec);
    if (row) out[key] = { value: parseStored(spec, row.value), source: 'db', updated_at: row.updated_at, updated_by_name: row.updated_by_name };
    else if (env !== undefined) out[key] = { value: env, source: 'env' };
    else out[key] = { value: spec.def, source: 'default' };
  }
  return out;
}

// Dùng trong code: const s = await settings.all(); s['preview.max_running']
async function all() {
  const r = await resolved();
  return Object.fromEntries(Object.entries(r).map(([k, v]) => [k, v.value]));
}

// Bản cho trình duyệt admin: che API key
async function forAdmin() {
  const r = await resolved();
  for (const [k, spec] of Object.entries(SCHEMA)) {
    if (spec.type === 'secret') r[k] = { ...r[k], value: '', is_set: !!r[k].value, masked: mask(r[k].value) };
  }
  const [history] = await pool.query(
    `SELECT c.id, c.\`key\`, c.old_value, c.new_value, c.changed_at, u.name AS changed_by_name
     FROM setting_changes c LEFT JOIN users u ON u.id=c.changed_by ORDER BY c.id DESC LIMIT 30`);
  return { values: r, history };
}

// ------------------------------------------------------------------ kiểm tra + lưu
function validate(key, spec, v) {
  if (spec.type === 'int') {
    const n = Number(v);
    if (!Number.isInteger(n) || n < spec.min || n > spec.max) return [null, `phải là số nguyên từ ${spec.min} đến ${spec.max}`];
    return [n];
  }
  if (spec.type === 'bool') {
    if (typeof v !== 'boolean') return [null, 'phải là bật/tắt'];
    return [v];
  }
  const s = String(v ?? '').trim();
  if (spec.type === 'url') {
    try {
      const u = new URL(s);
      if (!/^https?:$/.test(u.protocol)) throw new Error();
    } catch (_) { return [null, 'phải là địa chỉ http(s) hợp lệ']; }
    return [s.replace(/\/+$/, '')];
  }
  if (spec.type === 'secret') {
    if (s.length < 8 || s.length > 300 || /\s/.test(s)) return [null, 'API key không hợp lệ'];
    return [s];
  }
  if (!s) return spec.allowEmpty ? [''] : [null, 'không được để trống'];
  if (s.length > spec.max) return [null, `tối đa ${spec.max} ký tự`];
  if (spec.pattern && !spec.pattern.test(s)) return [null, spec.patternMsg || 'không đúng định dạng'];
  return [s];
}

// changes: { key: giá trị mới | null (= khôi phục mặc định / .env) }
async function update(changes, userId) {
  const errors = {};
  const clean = {};
  for (const [key, v] of Object.entries(changes || {})) {
    const spec = SCHEMA[key];
    if (!spec) { errors[key] = 'không phải mục cấu hình'; continue; }
    if (v === null) { clean[key] = null; continue; }
    const [val, err] = validate(key, spec, v);
    if (err) errors[key] = err; else clean[key] = val;
  }
  // Ràng buộc chéo: dải cổng preview
  const cur = await all();
  const pick = (k) => (k in clean ? (clean[k] ?? SCHEMA[k].def) : cur[k]);
  const pmin = pick('preview.port_min');
  const pmax = pick('preview.port_max');
  if (pmin >= pmax) errors['preview.port_max'] = 'cổng lớn nhất phải lớn hơn cổng nhỏ nhất';
  else if (pmax - pmin > 2000) errors['preview.port_max'] = 'dải cổng tối đa 2000 cổng';
  else if ([5000, 8000, 8080, 8081, 3306].some((p) => p >= pmin && p <= pmax)) {
    errors['preview.port_min'] = 'dải cổng không được chứa cổng của Studio (3306, 5000, 8000, 8080, 8081)';
  }
  // Bật đăng nhập Google thì phải có Client ID
  if (pick('auth.google_enabled') && !pick('auth.google_client_id')) {
    errors['auth.google_client_id'] = 'cần nhập Client ID trước khi bật đăng nhập Google';
  }
  if (Object.keys(errors).length) return { ok: false, errors };

  const before = await resolved();
  const shown = (key, val) => (SCHEMA[key].type === 'secret' ? (val ? mask(val) : '(trống)') : JSON.stringify(val));
  for (const [key, val] of Object.entries(clean)) {
    const old = before[key];
    if (val === null) {
      if (old.source !== 'db') continue;
      await pool.query('DELETE FROM settings WHERE `key`=?', [key]);
    } else {
      if (old.source === 'db' && JSON.stringify(old.value) === JSON.stringify(val)) continue;
      const stored = SCHEMA[key].type === 'secret' ? encrypt(val) : JSON.stringify(val);
      await pool.query(
        'INSERT INTO settings(`key`,value,updated_by) VALUES (?,?,?) ON DUPLICATE KEY UPDATE value=VALUES(value), updated_by=VALUES(updated_by)',
        [key, stored, userId]);
    }
    await pool.query('INSERT INTO setting_changes(`key`,old_value,new_value,changed_by) VALUES (?,?,?,?)',
      [key, shown(key, old.value), val === null ? '(khôi phục mặc định)' : shown(key, val), userId]);
  }
  cache = null;
  return { ok: true };
}

module.exports = { SCHEMA, ensureSchema, all, resolved, forAdmin, update, mask };
