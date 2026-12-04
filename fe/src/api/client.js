// axios gọi data-service qua /api (Nginx/Vite proxy). Tự gắn JWT; hết hạn thì về trang đăng nhập.
import axios from 'axios';

const api = axios.create({ baseURL: '/api' });

api.interceptors.request.use((cfg) => {
  const t = localStorage.getItem('token');
  if (t) cfg.headers.Authorization = `Bearer ${t}`;
  return cfg;
});

api.interceptors.response.use(
  (r) => r,
  (e) => {
    if (e.response?.status === 401 && !location.pathname.startsWith('/login')) {
      localStorage.clear();
      location.href = '/login';
    }
    return Promise.reject(e);
  }
);

export const errMsg = (e) => e.response?.data?.message || e.message || 'Có lỗi xảy ra';

// Lấy `data` trong format { success, data, message }
export const get = async (url, cfg) => (await api.get(url, cfg)).data.data;
export const post = async (url, body, cfg) => (await api.post(url, body, cfg)).data.data;
export const put = async (url, body) => (await api.put(url, body)).data.data;
export const del = async (url) => (await api.delete(url)).data.data;

// Tải GÓI BÀN GIAO (mã nguồn + hướng dẫn). Cần header Authorization nên dùng blob.
export async function downloadZip(runId) {
  let r;
  try {
    r = await api.get(`/runs/${runId}/zip`, { responseType: 'blob' });
  } catch (e) {
    // Lỗi trả về dạng blob: đọc ra JSON để lấy câu thông báo
    const data = e.response?.data;
    if (data instanceof Blob) {
      try { e.response.data = JSON.parse(await data.text()); } catch (_) { /* giữ nguyên */ }
    }
    throw e;
  }
  const cd = r.headers['content-disposition'] || '';
  const m = cd.match(/filename\*?=(?:UTF-8'')?"?([^";]+)"?/i);
  const a = document.createElement('a');
  a.href = URL.createObjectURL(r.data);
  a.download = m ? decodeURIComponent(m[1]) : `website_${runId}.zip`;
  a.click();
  URL.revokeObjectURL(a.href);
}

// URL xem web do AI sinh ra.
//  - Admin đặt "Địa chỉ công khai web xem trước" (vd https://p{port}.tenmien.com, khi chạy qua Cloudflare Tunnel) -> dùng mẫu đó.
//  - Chưa đặt -> cùng IP với Studio, khác cổng (chạy trong mạng LAN).
let previewTemplate = '';
export async function loadPublicConfig() {
  try {
    const c = (await axios.get('/api/auth/config', { timeout: 5000 })).data.data || {};
    previewTemplate = c.preview_url || '';
  } catch (_) { /* giữ cách cũ */ }
}
export const previewUrl = (port) => (previewTemplate
  ? previewTemplate.replaceAll('{port}', String(port))
  : `${location.protocol}//${location.hostname}:${port}`);

// Thêm vào file fe/src/api/client.js
export const deleteConversation = async (id) => {
  const response = await axiosInstance.delete(`/api/conversations/${id}`);
  return response.data;
};

export default api;
