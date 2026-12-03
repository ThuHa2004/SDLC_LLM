const pool = require('../db');

exports.findByEmail = async (email) => {
  const [r] = await pool.query('SELECT * FROM users WHERE email=?', [email]);
  return r[0] || null;
};

exports.findById = async (id) => {
  const [r] = await pool.query('SELECT id,email,name,role,created_at FROM users WHERE id=?', [id]);
  return r[0] || null;
};

exports.create = async ({ email, password_hash, name }) => {
  const [r] = await pool.query(
    "INSERT INTO users(email,password_hash,name,role) VALUES (?,?,?,'user')",
    [email, password_hash, name]
  );
  return r.insertId;
};

exports.findByGoogleSub = async (sub) => {
  const [r] = await pool.query('SELECT * FROM users WHERE google_sub=?', [sub]);
  return r[0] || null;
};

exports.linkGoogle = (id, sub) => pool.query('UPDATE users SET google_sub=? WHERE id=?', [sub, id]);

// Tài khoản tạo từ Google: không có mật khẩu (password_hash rỗng -> đăng nhập mật khẩu luôn bị từ chối)
exports.createGoogle = async ({ email, name, sub }) => {
  const [r] = await pool.query(
    "INSERT INTO users(email,password_hash,google_sub,name,role) VALUES (?,'',?,?,'user')", [email, sub, name]);
  return r.insertId;
};
