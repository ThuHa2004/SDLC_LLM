// Khu quản trị: chỉ role=admin. Xem người dùng, hội thoại của từng người, thống kê.
const router = require('express').Router();
const pool = require('../db');
const conv = require('../models/conversationModel');
const specs = require('../models/specModel');
const preview = require('../services/previewManager');
const { ok, fail, wrap } = require('../utils/response');
const axios = require('axios');
const settings = require('../services/settings');
const AI_URL = (process.env.AI_URL || 'http://ai:8000').replace(/\/+$/, '');

router.use((req, res, next) => (req.user?.role === 'admin' ? next() : fail(res, 'Chỉ admin được truy cập', 403)));

router.get('/stats', wrap(async (req, res) => {
    const one = async (sql) => (await pool.query(sql))[0][0].n;
    const [perDay] = await pool.query(
        "SELECT DATE_FORMAT(started_at,'%Y-%m-%d') d, COUNT(*) c FROM runs WHERE started_at >= CURDATE() - INTERVAL 6 DAY GROUP BY d");
    const [recent] = await pool.query(
        `SELECT r.id,r.template,r.status,r.started_at,u.name user_name FROM runs r
     JOIN conversations c ON c.id=r.conversation_id JOIN users u ON u.id=c.user_id ORDER BY r.id DESC LIMIT 6`);
    return ok(res, {
        users: await one('SELECT COUNT(*) n FROM users'),
        conversations: await one('SELECT COUNT(*) n FROM conversations'),
        runs: await one('SELECT COUNT(*) n FROM runs'),
        running: await one("SELECT COUNT(*) n FROM runs WHERE status='running'"),
        failed: await one("SELECT COUNT(*) n FROM runs WHERE status='failed'"),
        per_day: perDay, recent,
    });
}));

router.get('/users', wrap(async (req, res) => {
    const [r] = await pool.query(
        `SELECT u.id,u.email,u.name,u.role,u.created_at,
       (u.google_sub IS NOT NULL) AS google, (u.password_hash <> '') AS has_password,
       (SELECT COUNT(*) FROM conversations c WHERE c.user_id=u.id) AS conversations,
       (SELECT COUNT(*) FROM runs r JOIN conversations c ON c.id=r.conversation_id WHERE c.user_id=u.id) AS runs
     FROM users u ORDER BY u.id DESC`);
    return ok(res, r);
}));

router.put('/users/:id/role', wrap(async (req, res) => {
    const role = req.body?.role;
    if (!['admin', 'user'].includes(role)) return fail(res, 'role không hợp lệ');
    if (Number(req.params.id) === req.user.id) return fail(res, 'Không thể đổi quyền của chính mình');
    await pool.query('UPDATE users SET role=? WHERE id=?', [role, req.params.id]);
    return ok(res, null, 'Đã cập nhật quyền');
}));

// Xóa người dùng: tắt + xóa mọi web con của họ (container, dữ liệu, mã nguồn) rồi xóa tài khoản.
// DB tự xóa theo (ON DELETE CASCADE): hội thoại, tin nhắn, Spec, run, run_files.
// Token của người bị xóa hết hiệu lực ngay (middleware auth kiểm tra tài khoản trong DB mỗi request).
router.delete('/users/:id', wrap(async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return fail(res, 'id không hợp lệ');
    if (id === req.user.id) return fail(res, 'Không thể tự xóa tài khoản của chính mình', 400);
    const [[u]] = await pool.query('SELECT id,email,name,role FROM users WHERE id=?', [id]);
    if (!u) return fail(res, 'Không tìm thấy người dùng', 404);
    const [busy] = await pool.query(
        `SELECT r.id FROM runs r JOIN conversations c ON c.id=r.conversation_id
         WHERE c.user_id=? AND r.status IN ('queued','planning','coding','testing','starting')
           AND r.started_at > (NOW() - INTERVAL 30 MINUTE) LIMIT 1`, [id]);
    if (busy.length) return fail(res, 'Người dùng này đang có website được AI tạo/sửa. Hãy đợi xong rồi xóa.', 409);

    const [rs] = await pool.query(
        'SELECT r.id FROM runs r JOIN conversations c ON c.id=r.conversation_id WHERE c.user_id=?', [id]);
    const [[cc]] = await pool.query('SELECT COUNT(*) n FROM conversations WHERE user_id=?', [id]);
    for (const r of rs) await preview.purgeRun(r.id);
    await pool.query('DELETE FROM users WHERE id=?', [id]);
    console.log(`[admin] ${req.user.email} đã xóa người dùng #${u.id} (${u.role}), ${cc.n} hội thoại, ${rs.length} run`);
    return ok(res, { id, conversations: cc.n, runs: rs.length }, `Đã xóa người dùng ${u.name || u.email}`);
}));

// Mọi hội thoại kèm chủ sở hữu; lọc theo ?user_id=
router.get('/conversations', wrap(async (req, res) => {
    const uid = Number(req.query.user_id) || null;
    const [r] = await pool.query(
        `SELECT c.id,c.title,c.status,c.created_at,c.updated_at,
       u.id AS user_id,u.name AS user_name,u.email AS user_email,
       (SELECT COUNT(*) FROM messages m WHERE m.conversation_id=c.id) AS message_count
     FROM conversations c JOIN users u ON u.id=c.user_id
     ${uid ? 'WHERE c.user_id=?' : ''} ORDER BY c.updated_at DESC LIMIT 300`, uid ? [uid] : []);
    return ok(res, r);
}));

router.get('/conversations/:id', wrap(async (req, res) => {
    const c = await conv.get(req.params.id, req.user); // admin xem được mọi hội thoại
    if (!c) return fail(res, 'Không tìm thấy hội thoại', 404);
    const [[owner]] = await pool.query('SELECT id,name,email FROM users WHERE id=?', [c.user_id]);
    const [runs] = await pool.query(
        'SELECT id,template,status,port,error,started_at,finished_at FROM runs WHERE conversation_id=? ORDER BY id DESC', [c.id]);
    return ok(res, { conversation: c, owner, messages: await conv.messages(c.id), spec: await specs.latest(c.id), runs });
}));

// ---------------- CẤU HÌNH HỆ THỐNG
router.get('/settings', wrap(async (req, res) => ok(res, await settings.forAdmin())));

router.put('/settings', wrap(async (req, res) => {
  const changes = req.body?.values;
  if (!changes || typeof changes !== 'object' || Array.isArray(changes)) return fail(res, 'Thiếu values');
  const r = await settings.update(changes, req.user.id);
  if (!r.ok) return res.status(400).json({ success: false, data: { errors: r.errors }, message: 'Có mục cấu hình chưa hợp lệ' });
  return ok(res, await settings.forAdmin(), 'Đã lưu cấu hình');
}));

// Thử gọi LLM bằng cấu hình đang nhập (chưa cần lưu). Ô API key để trống = dùng key đang lưu.
router.post('/settings/test-ai', wrap(async (req, res) => {
  const cur = await settings.all();
  const b = req.body || {};
  const payload = {
    base_url: String(b.base_url || cur['ai.base_url']),
    model: String(b.model || cur['ai.model']),
    api_key: String(b.api_key || cur['ai.api_key'] || ''),
    timeout: Number(cur['ai.timeout_sec']) || 60,
  };
  if (!payload.api_key) return ok(res, { ok: false, error: 'Chưa có API key' });
  try {
    const r = await axios.post(`${AI_URL}/admin/test-llm`, payload, { timeout: 90000 });
    return ok(res, r.data);
  } catch (e) {
    return ok(res, { ok: false, error: e.response?.data?.detail || e.message });
  }
}));

module.exports = router;