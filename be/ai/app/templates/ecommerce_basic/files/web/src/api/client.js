const BASE = import.meta.env.VITE_API_BASE || '/api';

export const getToken = () => localStorage.getItem('token');
export const setToken = (t) => (t ? localStorage.setItem('token', t) : localStorage.removeItem('token'));

/** Gọi API, tự đính kèm token. Ném Error(message) khi lỗi. */
export async function api(path, { method = 'GET', body } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  const token = getToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(BASE + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.message || 'Có lỗi xảy ra, vui lòng thử lại');
    err.status = res.status;
    throw err;
  }
  return data;
}

export const formatVND = (n) =>
  new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND', maximumFractionDigits: 0 }).format(n || 0);

export const formatDate = (d) => new Date(d).toLocaleString('vi-VN');

export const FALLBACK_IMG =
  'data:image/svg+xml;utf8,' +
  encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="600" height="600"><rect width="100%" height="100%" fill="#e9efec"/><text x="50%" y="50%" fill="#8fa399" font-size="28" text-anchor="middle" font-family="sans-serif">Chưa có ảnh</text></svg>');

export const STATUS_LABEL = {
  pending: 'Chờ xác nhận', confirmed: 'Đã xác nhận', shipping: 'Đang giao', delivered: 'Đã giao', cancelled: 'Đã hủy',
};
export const PAYMENT_LABEL = { pending: 'Chưa thanh toán', paid: 'Đã thanh toán', failed: 'Thất bại', refunded: 'Đã hoàn tiền' };
export const METHOD_LABEL = { cod: 'COD', bank_transfer: 'Chuyển khoản', card: 'Thẻ' };
