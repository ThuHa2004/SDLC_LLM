module.exports = (err, req, res, next) => {
  console.error('[error]', req.method, req.originalUrl, err);   // chi tiết đầy đủ chỉ nằm trong log server
  if (res.headersSent) return next(err);

  const admin = req.user?.role === 'admin';
  let status = Number(err.status || err.statusCode);
  if (!Number.isInteger(status) || status < 400 || status > 599) status = 500;

  let publicMsg = null;                                          // câu an toàn cho user thường
  if (err.type === 'entity.parse.failed') { status = 400; publicMsg = 'Dữ liệu gửi lên không hợp lệ.'; }
  else if (err.type === 'entity.too.large') { status = 413; publicMsg = 'Dữ liệu gửi lên quá lớn.'; }
  else if (err.code === 'ER_DUP_ENTRY') { status = 409; publicMsg = 'Dữ liệu này đã tồn tại.'; }
  else if (err.isAxiosError) { status = 502; }                   // lỗi gọi dịch vụ khác: luôn dùng câu chung
  else if (status < 500 && err.message) publicMsg = err.message; // lỗi nghiệp vụ do chính bạn ném ra

  const message = admin
    ? (err.message || 'Lỗi máy chủ')
    : (publicMsg || 'Hệ thống đang gặp sự cố, bạn thử lại sau ít phút nhé.');
  res.status(status).json({ success: false, data: null, message });
};