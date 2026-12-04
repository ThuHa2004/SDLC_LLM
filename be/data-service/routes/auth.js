// Đăng ký / đăng nhập / lấy thông tin bản thân
const router = require('express').Router();
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const users = require('../models/userModel');
const auth = require('../middlewares/auth');
const { ok, fail, wrap } = require('../utils/response');
const settings = require('../services/settings');
const { OAuth2Client } = require('google-auth-library');
const google = new OAuth2Client();   // tự tải và cache khóa công khai của Google để kiểm chữ ký ID token

const sign = (u) =>
  jwt.sign({ id: u.id, email: u.email, name: u.name, role: u.role }, process.env.JWT_SECRET || 'dev-secret', { expiresIn: '7d' });

// Thông tin công khai cho trang đăng nhập (không chứa bí mật)
router.get('/config', wrap(async (req, res) => {
  const s = await settings.all();
  return ok(res, {
    allow_registration: !!s['users.allow_registration'],
    maintenance: !!s['system.maintenance'],
    maintenance_message: s['system.maintenance'] ? s['system.maintenance_message'] : '',
    // Client ID không phải bí mật (Google yêu cầu đặt nó ở trình duyệt)
    google_client_id: s['auth.google_enabled'] ? s['auth.google_client_id'] : '',
    preview_url: s['preview.public_url'] || '',   // mẫu địa chỉ web xem trước, vd https://p{port}.tenmien.com
  });
}));

router.post('/register', wrap(async (req, res) => {
  if (!(await settings.all())['users.allow_registration']) {
    return fail(res, 'Hệ thống hiện chưa mở đăng ký tài khoản mới. Vui lòng liên hệ quản trị viên.', 403);
  }
  const { email, password, name } = req.body || {};
  if (!email || !password || password.length < 6) return fail(res, 'Email và mật khẩu (>= 6 ký tự) là bắt buộc');
  if (await users.findByEmail(email)) return fail(res, 'Email đã tồn tại', 409);
  const id = await users.create({ email, password_hash: await bcrypt.hash(password, 10), name: name || email.split('@')[0] });
  const u = await users.findById(id);
  return ok(res, { token: sign(u), user: u }, 'Đăng ký thành công', 201);
}));

router.post('/login', wrap(async (req, res) => {
  const { email, password } = req.body || {};
  const u = await users.findByEmail(email || '');
  if (u && !u.password_hash) {
    return fail(res, 'Tài khoản này được tạo bằng Google. Vui lòng bấm “Đăng nhập với Google”.', 401);
  }
  if (!u || !(await bcrypt.compare(password || '', u.password_hash))) return fail(res, 'Sai email hoặc mật khẩu', 401);
  const safe = { id: u.id, email: u.email, name: u.name, role: u.role };
  return ok(res, { token: sign(safe), user: safe });
}));

// Đăng nhập nhanh bằng Google: trình duyệt gửi ID token (credential) do Google Identity Services cấp.
// Server tự kiểm chữ ký + audience (= Client ID của hệ thống) + hạn dùng, KHÔNG tin thông tin trình duyệt gửi lên.
router.post('/google', wrap(async (req, res) => {
  const s = await settings.all();
  const clientId = s['auth.google_client_id'];
  if (!s['auth.google_enabled'] || !clientId) return fail(res, 'Đăng nhập bằng Google chưa được bật', 403);
  const credential = String(req.body?.credential || '');
  if (!credential || credential.length > 5000) return fail(res, 'Thiếu thông tin đăng nhập Google');

  let p;
  try {
    p = (await google.verifyIdToken({ idToken: credential, audience: clientId })).getPayload();
  } catch (e) {
    console.warn('[auth/google] token không hợp lệ:', String(e.message).split(':')[0].slice(0, 120));
    return fail(res, 'Không xác minh được tài khoản Google. Bạn thử lại nhé.', 401);
  }
  if (!p?.sub || !p.email) return fail(res, 'Tài khoản Google không có email', 401);
  if (!p.email_verified) return fail(res, 'Email Google chưa được xác minh', 401);
  const email = p.email.toLowerCase();

  // 1) đã liên kết  2) trùng email với tài khoản sẵn có -> liên kết  3) tạo mới (nếu đang cho đăng ký)
  let u = await users.findByGoogleSub(p.sub);
  if (!u) {
    u = await users.findByEmail(email);
    if (u) {
      if (u.google_sub && u.google_sub !== p.sub) return fail(res, 'Email này đã liên kết với một tài khoản Google khác', 409);
      await users.linkGoogle(u.id, p.sub);
    } else {
      if (!s['users.allow_registration']) {
        return fail(res, 'Hệ thống hiện chưa mở đăng ký tài khoản mới. Vui lòng liên hệ quản trị viên.', 403);
      }
      const name = String(p.name || email.split('@')[0]).slice(0, 120);
      await users.createGoogle({ email, name, sub: p.sub });
    }
    u = await users.findByEmail(email);
  }
  const safe = { id: u.id, email: u.email, name: u.name, role: u.role };
  return ok(res, { token: sign(safe), user: safe });
}));

router.get('/me', auth, wrap(async (req, res) => ok(res, await users.findById(req.user.id))));

module.exports = router;
