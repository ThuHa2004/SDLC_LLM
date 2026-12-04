// Lịch sử generate, tiến trình, danh sách + nội dung file
const router = require('express').Router();
const fs = require('fs');
const path = require('path');
const runs = require('../models/runModel');
const conv = require('../models/conversationModel');
const preview = require('../services/previewManager');
const { ok, fail, wrap } = require('../utils/response');
const { forUserWithPreview } = require('../utils/publicRun');
const axios = require('axios');
const specs = require('../models/specModel');
const history = require('../services/history');
const AI_URL = (process.env.AI_URL || 'http://ai:8000').replace(/\/+$/, '');

// router.get('/', wrap(async (req, res) => ok(res, await runs.listForUser(req.user) .map((r) => forUser(r, req.user)))));

router.get('/', wrap(async (req, res) => {
  const rows = await runs.listForUser(req.user);

  const result = await Promise.all(
    rows.map(r => forUserWithPreview(r, req.user))
  );

  return ok(res, result);
}));

// Lịch sử theo website (trang "Lịch sử" của người dùng)
router.get('/history', wrap(async (req, res) => ok(res, await history.forUser(req.user.id))));

async function load(req, res) {
  const r = await runs.get(req.params.id);
  if (!r) return fail(res, 'Không tìm thấy run', 404), null;
  if (!(await conv.get(r.conversation_id, req.user))) return fail(res, 'Không có quyền', 403), null;
  return r;
}

router.get('/:id', wrap(async (req, res) => {
  const r = await load(req, res);
  if (!r) return;
  // DB ghi "running" nhưng container thật đã tắt (vd sau khi tắt/bật máy) -> sửa lại cho đúng để UI hiện nút "Bật lại web"
  if (r.status === 'running' && r.port && !(await preview.isRunning(r.id))) {
    await runs.update(r.id, { status: 'stopped', port: null });
    r.status = 'stopped';
    r.port = null;
  }
  // return ok(res, { ...r, files: await runs.files(r.id) });
  const [site] = await history.forUser((await conv.get(r.conversation_id, req.user)).user_id, r.conversation_id);
  const attempt = site?.attempts.find((x) => x.id === r.id);
  return ok(res, {
    ...(await forUserWithPreview(r, req.user)),
    files: await runs.files(r.id),

    site_name: site?.name || null,
    attempt_no: attempt?.no || null,
    attempt_kind: attempt?.kind || null,
    attempt_request: attempt?.request || '',
  });
}));

// Đọc nội dung 1 file (chặn path traversal)
router.get('/:id/file', wrap(async (req, res) => {
  const r = await load(req, res);
  if (!r) return;
  const base = path.resolve(preview.projectDir(r.id));
  const target = path.resolve(base, req.query.path || '');
  if (!target.startsWith(base + path.sep) || !fs.existsSync(target) || !fs.statSync(target).isFile())
    return fail(res, 'File không hợp lệ', 400);
  return ok(res, { path: req.query.path, content: fs.readFileSync(target, 'utf8') });
}));

// Tải GÓI BÀN GIAO: mã nguồn sạch + hướng dẫn cài đặt & sử dụng (AI service đóng gói, data-service chuyển tiếp)
router.get('/:id/zip', wrap(async (req, res) => {
  const r = await load(req, res);
  if (!r) return;
  // Người dùng chỉ tải bản web đã chạy thành công; admin tải được mọi bản (để kiểm tra lỗi)
  if (req.user.role !== 'admin' && !['running', 'stopped'].includes(r.status)) {
    return fail(res, 'Chỉ tải được phiên bản website đã tạo thành công.', 409);
  }
  const spec = r.spec_id ? await specs.get(r.spec_id) : null;
  const up = await axios.post(`${AI_URL}/runs/${r.id}/export`, {
    spec: spec?.content || null,
    plan: r.plan || null,
    files: await runs.files(r.id),
    template: r.template || 'ecommerce_basic',
  }, { responseType: 'stream', timeout: 120000 });
  res.setHeader('Content-Type', 'application/zip');
  res.setHeader('Content-Disposition', up.headers['content-disposition'] || `attachment; filename="website_${r.id}.zip"`);
  res.setHeader('Access-Control-Expose-Headers', 'Content-Disposition');
  up.data.pipe(res);
}));

module.exports = router;