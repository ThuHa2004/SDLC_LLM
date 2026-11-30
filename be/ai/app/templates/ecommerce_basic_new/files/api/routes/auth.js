const router = require('express').Router();
const bcrypt = require('bcryptjs');
const { query } = require('../db');
const { auth, signToken } = require('../middlewares/auth');
const { asyncHandler, HttpError } = require('../middlewares/errorHandler');

const PUBLIC = 'id, email, full_name, phone, address, role, created_at';
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Đăng ký
router.post('/register', asyncHandler(async (req, res) => {
  const { email, password, fullName, phone } = req.body;
  if (!EMAIL_RE.test(email || '')) throw new HttpError(400, 'Email không hợp lệ');
  if (!password || password.length < 6) throw new HttpError(400, 'Mật khẩu tối thiểu 6 ký tự');
  if (!fullName || !fullName.trim()) throw new HttpError(400, 'Vui lòng nhập họ tên');
  const exists = await query('SELECT 1 FROM users WHERE email = $1', [email.toLowerCase()]);
  if (exists.rows.length) throw new HttpError(409, 'Email đã được đăng ký');
  const hash = await bcrypt.hash(password, 10);
  const { rows } = await query(
    `INSERT INTO users (email, password_hash, full_name, phone) VALUES ($1,$2,$3,$4) RETURNING ${PUBLIC}`,
    [email.toLowerCase(), hash, fullName.trim(), phone || null]
  );
  res.status(201).json({ token: signToken(rows[0]), user: rows[0] });
}));

// Đăng nhập
router.post('/login', asyncHandler(async (req, res) => {
  const { email, password } = req.body;
  const { rows } = await query('SELECT * FROM users WHERE email = $1', [(email || '').toLowerCase()]);
  const u = rows[0];
  if (!u || !(await bcrypt.compare(password || '', u.passwordHash))) {
    throw new HttpError(401, 'Email hoặc mật khẩu không đúng');
  }
  delete u.passwordHash;
  res.json({ token: signToken(u), user: u });
}));

// Thông tin cá nhân
router.get('/me', auth, asyncHandler(async (req, res) => {
  const { rows } = await query(`SELECT ${PUBLIC} FROM users WHERE id = $1`, [req.user.id]);
  if (!rows[0]) throw new HttpError(404, 'Không tìm thấy tài khoản');
  res.json(rows[0]);
}));

router.put('/me', auth, asyncHandler(async (req, res) => {
  const { fullName, phone, address } = req.body;
  if (!fullName || !fullName.trim()) throw new HttpError(400, 'Vui lòng nhập họ tên');
  const { rows } = await query(
    `UPDATE users SET full_name=$1, phone=$2, address=$3 WHERE id=$4 RETURNING ${PUBLIC}`,
    [fullName.trim(), phone || null, address || null, req.user.id]
  );
  res.json(rows[0]);
}));

// Đổi mật khẩu
router.put('/password', auth, asyncHandler(async (req, res) => {
  const { oldPassword, newPassword } = req.body;
  if (!newPassword || newPassword.length < 6) throw new HttpError(400, 'Mật khẩu mới tối thiểu 6 ký tự');
  const { rows } = await query('SELECT password_hash FROM users WHERE id=$1', [req.user.id]);
  if (!(await bcrypt.compare(oldPassword || '', rows[0].passwordHash))) {
    throw new HttpError(400, 'Mật khẩu hiện tại không đúng');
  }
  await query('UPDATE users SET password_hash=$1 WHERE id=$2', [await bcrypt.hash(newPassword, 10), req.user.id]);
  res.json({ message: 'Đã đổi mật khẩu' });
}));

module.exports = router;
