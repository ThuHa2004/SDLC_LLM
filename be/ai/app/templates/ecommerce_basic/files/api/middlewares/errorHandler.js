class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const asyncHandler = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

const notFound = (req, res) =>
  res.status(404).json({ message: `Không tìm thấy ${req.method} ${req.originalUrl}` });

// eslint-disable-next-line no-unused-vars
const errorHandler = (err, req, res, next) => {
  if (err.code === '23505') return res.status(409).json({ message: 'Dữ liệu đã tồn tại' });
  if (err.code === '23503') return res.status(409).json({ message: 'Dữ liệu đang được sử dụng nơi khác' });
  if (err.code === '23514') return res.status(400).json({ message: 'Dữ liệu không hợp lệ' });
  const status = err.status || 500;
  if (status >= 500) console.error(err);
  res.status(status).json({
    message: status >= 500 && process.env.NODE_ENV === 'production' ? 'Lỗi máy chủ' : err.message,
  });
};

module.exports = { HttpError, asyncHandler, notFound, errorHandler };
