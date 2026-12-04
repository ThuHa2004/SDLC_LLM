import React, { useEffect, useMemo, useState } from 'react';
import AdminLayout from '../../components/AdminLayout.jsx';
import { Icon } from '../../components/Icon.jsx';
import { get, put, post, errMsg } from '../../api/client.js';

// Mô tả từng mục cấu hình (khóa trùng với SCHEMA ở be/data-service/services/settings.js)
const GROUPS = [
  {
    title: 'Mô hình AI', icon: 'bot',
    desc: 'Mô hình ngôn ngữ dùng cho các agent Phỏng vấn, Lập kế hoạch, Lập trình, Sửa web.',
    fields: [
      { key: 'ai.base_url', label: 'Địa chỉ API', type: 'text', help: 'Dịch vụ tương thích OpenAI. Mặc định https://api.deepseek.com' },
      { key: 'ai.model', label: 'Tên mô hình', type: 'text', help: 'Ví dụ deepseek-chat' },
      { key: 'ai.api_key', label: 'API key', type: 'secret', help: 'Được mã hóa khi lưu, không bao giờ hiển thị lại. Để trống = giữ key hiện tại.' },
      { key: 'ai.timeout_sec', label: 'Thời gian chờ mỗi lần gọi (giây)', type: 'int', min: 30, max: 600 },
    ],
  },
  {
    title: 'Quy trình tạo website', icon: 'code',
    desc: 'Áp dụng cho các lần tạo/sửa web bắt đầu sau khi lưu.',
    fields: [
      { key: 'pipeline.max_fix_rounds', label: 'Số vòng tự sửa lỗi tối đa', type: 'int', min: 0, max: 8, help: 'Sau khi kiểm thử báo lỗi, Developer được sửa tối đa bấy nhiêu lần. Nhiều hơn = tốn token và thời gian hơn.' },
      { key: 'pipeline.max_files_per_run', label: 'Số file tối đa trong một kế hoạch', type: 'int', min: 5, max: 60, help: 'Chặn kế hoạch quá lớn, dễ lỗi.' },
      { key: 'qa.browser_enabled', label: 'Kiểm thử giao diện bằng trình duyệt', type: 'bool', help: 'Mở từng trang, đăng ký, đặt hàng như người thật (Playwright). Tắt để tạo web nhanh hơn khi máy yếu; kiểm thử API vẫn chạy.' },
    ],
  },
  {
    title: 'Web xem trước', icon: 'globe',
    desc: 'Mỗi cuộc trò chuyện giữ một cổng cố định trong dải này.',
    fields: [
      { key: 'preview.port_min', label: 'Cổng nhỏ nhất', type: 'int', min: 1024, max: 65535 },
      { key: 'preview.port_max', label: 'Cổng lớn nhất', type: 'int', min: 1024, max: 65535, help: 'Đổi dải cổng: web nào đang dùng cổng ngoài dải sẽ được cấp cổng mới ở lần bật kế tiếp. Nhớ mở các cổng này trên tường lửa.' },
      { key: 'preview.public_url', label: 'Địa chỉ công khai web xem trước', type: 'text', help: 'Khi đưa hệ thống lên Internet qua Cloudflare Tunnel, ví dụ https://p{port}.tenmien.com ({port} được thay bằng cổng của từng web). Để trống = dùng http://<địa chỉ Studio>:<cổng> trong mạng LAN.' },
      { key: 'preview.max_running', label: 'Số web chạy cùng lúc tối đa', type: 'int', min: 0, max: 200, help: '0 = không giới hạn. Khi vượt, web bật lâu nhất của người khác sẽ tự tắt (dữ liệu vẫn giữ, bật lại được).' },
    ],
  },
  {
    title: 'Người dùng', icon: 'users',
    fields: [
      { key: 'users.allow_registration', label: 'Cho phép tự đăng ký tài khoản', type: 'bool' },
      { key: 'users.daily_run_limit', label: 'Số lần tạo/sửa web mỗi người mỗi ngày', type: 'int', min: 0, max: 1000, help: '0 = không giới hạn. Admin không bị giới hạn.' },
    ],
  },
  {
    title: 'Đăng nhập bằng Google', icon: 'lock', google: true,
    desc: 'Cho phép người dùng đăng nhập nhanh bằng tài khoản Google. Tài khoản mới chỉ được tạo khi đang cho phép tự đăng ký.',
    fields: [
      { key: 'auth.google_client_id', label: 'Google OAuth Client ID', type: 'text', help: 'Tạo tại Google Cloud Console > APIs & Services > Credentials > OAuth client ID (loại Web application).' },
      { key: 'auth.google_enabled', label: 'Hiện nút “Đăng nhập với Google”', type: 'bool' },
    ],
  },
  {
    title: 'Bảo trì', icon: 'power',
    fields: [
      { key: 'system.maintenance', label: 'Bật chế độ bảo trì', type: 'bool', help: 'Người dùng vẫn đăng nhập và xem web đã tạo, nhưng không gửi tin, tạo, sửa hay bật web được. Admin không bị chặn.' },
      { key: 'system.maintenance_message', label: 'Thông báo hiển thị cho người dùng', type: 'textarea' },
    ],
  },
];
const FIELD = Object.fromEntries(GROUPS.flatMap((g) => g.fields.map((f) => [f.key, f])));
const LABEL = (k) => FIELD[k]?.label || k;
const fmtTime = (t) => (t ? new Date(t).toLocaleString('vi-VN') : '');

function Source({ v }) {
  if (v.source === 'db') return <span className="tag ok" title={`${v.updated_by_name || ''} ${fmtTime(v.updated_at)}`}>Đã chỉnh</span>;
  if (v.source === 'env') return <span className="tag">Theo .env</span>;
  return <span className="tag">Mặc định</span>;
}

export default function AdminSettings() {
  const [data, setData] = useState(null);
  const [form, setForm] = useState({});        // giá trị đang sửa
  const [reset, setReset] = useState({});      // khóa chờ khôi phục mặc định
  const [errors, setErrors] = useState({});
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [test, setTest] = useState(null);

  const apply = (d) => {
    setData(d);
    setForm(Object.fromEntries(Object.entries(d.values).map(([k, v]) => [k, v.value])));
    setReset({}); setErrors({});
  };
  const load = () => get('/admin/settings').then(apply).catch((e) => setErr(errMsg(e)));
  useEffect(() => { load(); }, []);

  // Các thay đổi chưa lưu
  const changes = useMemo(() => {
    if (!data) return {};
    const out = {};
    for (const [k, v] of Object.entries(data.values)) {
      if (reset[k]) { out[k] = null; continue; }
      const f = FIELD[k];
      if (f?.type === 'secret') { if (form[k]) out[k] = form[k]; continue; }
      const cur = f?.type === 'int' ? Number(form[k]) : form[k];
      if (JSON.stringify(cur) !== JSON.stringify(v.value)) out[k] = cur;
    }
    return out;
  }, [data, form, reset]);
  const dirty = Object.keys(changes).length;

  const set = (k, val) => { setForm({ ...form, [k]: val }); setReset({ ...reset, [k]: false }); setMsg(''); };

  const save = async () => {
    setBusy(true); setErr(''); setMsg(''); setErrors({});
    try {
      apply(await put('/admin/settings', { values: changes }));
      setMsg('Đã lưu cấu hình. Thay đổi có hiệu lực trong vài giây, không cần khởi động lại.');
    } catch (e) {
      setErrors(e.response?.data?.data?.errors || {});
      setErr(errMsg(e));
    } finally { setBusy(false); }
  };

  const testAi = async () => {
    setTest({ busy: true });
    try {
      setTest(await post('/admin/settings/test-ai', {
        base_url: form['ai.base_url'], model: form['ai.model'], api_key: form['ai.api_key'] || '',
      }));
    } catch (e) { setTest({ ok: false, error: errMsg(e) }); }
  };

  if (!data) return <AdminLayout title="Cấu hình hệ thống">{err ? <div className="error">{err}</div> : <p className="muted">Đang tải…</p>}</AdminLayout>;

  const input = (f) => {
    const v = data.values[f.key];
    const val = form[f.key];
    if (f.type === 'bool') {
      return (
        <label className="switch">
          <input type="checkbox" checked={!!val} onChange={(e) => set(f.key, e.target.checked)} />
          <span>{val ? 'Đang bật' : 'Đang tắt'}</span>
        </label>
      );
    }
    if (f.type === 'textarea') return <textarea rows={3} maxLength={300} value={val ?? ''} onChange={(e) => set(f.key, e.target.value)} />;
    if (f.type === 'secret') {
      return (
        <input type="password" autoComplete="new-password" value={val ?? ''}
          placeholder={v.is_set ? `Đã lưu ${v.masked}. Nhập key mới để thay` : 'Chưa có API key'}
          onChange={(e) => set(f.key, e.target.value.trim())} />
      );
    }
    return (
      <input type={f.type === 'int' ? 'number' : 'text'} min={f.min} max={f.max} value={val ?? ''}
        onChange={(e) => set(f.key, e.target.value)} />
    );
  };

  return (
    <AdminLayout
      title="Cấu hình hệ thống"
      subtitle="Chỉnh cách Studio hoạt động mà không cần sửa file .env hay khởi động lại."
      actions={(
        <div className="row" style={{ marginTop: 0 }}>
          {dirty > 0 && <button className="btn ghost" disabled={busy} onClick={() => { apply(data); setMsg(''); setErr(''); }}>Hủy thay đổi</button>}
          <button className="btn" disabled={!dirty || busy} onClick={save}><Icon name="save" />{busy ? 'Đang lưu…' : dirty ? `Lưu ${dirty} thay đổi` : 'Đã lưu'}</button>
        </div>
      )}
    >
      {data.values['system.maintenance']?.value && (
        <div className="set-banner">Hệ thống đang ở chế độ bảo trì: người dùng thường không tạo hoặc sửa web được.</div>
      )}
      {msg && <div className="set-ok" role="status">{msg}</div>}
      {err && <div className="error" role="alert">{err}</div>}

      <div className="set-grid">
        {GROUPS.map((g) => (
          <section key={g.title} className="set-card">
            <h3><Icon name={g.icon} />{g.title}</h3>
            {g.desc && <p className="muted small">{g.desc}</p>}
            {g.fields.map((f) => {
              const v = data.values[f.key];
              if (!v) return null;
              return (
                <div key={f.key} className={`set-field ${changes[f.key] !== undefined ? 'dirty' : ''}`}>
                  <div className="set-label">
                    <label>{f.label}</label>
                    <span className="row" style={{ marginTop: 0, gap: 6 }}>
                      {reset[f.key] ? <span className="tag warn">Sẽ khôi phục</span> : <Source v={v} />}
                      {v.source === 'db' && !reset[f.key] && (
                        <button type="button" className="linkbtn" title="Bỏ giá trị đã chỉnh, dùng lại .env / mặc định"
                          onClick={() => setReset({ ...reset, [f.key]: true })}>Khôi phục</button>
                      )}
                    </span>
                  </div>
                  {input(f)}
                  {errors[f.key] && <div className="error small">{f.label} {errors[f.key]}</div>}
                  {f.help && <div className="muted small">{f.help}</div>}
                </div>
              );
            })}
            {g.google && (
              <div className="muted small set-note">
                Trong mục <b>Authorized JavaScript origins</b> của Client ID, thêm đúng địa chỉ đang mở Studio: <code>{location.origin}</code>.
                {location.protocol !== 'https:' && !['localhost', '127.0.0.1'].includes(location.hostname) && (
                  <div className="error small">Google chỉ chấp nhận địa chỉ https:// hoặc http://localhost. Địa chỉ IP dạng http://{location.host} sẽ bị Google từ chối; hãy dùng tên miền có HTTPS.</div>
                )}
              </div>
            )}
            {g.icon === 'bot' && (
              <div className="row">
                <button type="button" className="btn ghost small" onClick={testAi} disabled={test?.busy}>
                  <Icon name="bolt" size={14} />{test?.busy ? 'Đang kiểm tra…' : 'Kiểm tra kết nối'}
                </button>
                {test && !test.busy && (test.ok
                  ? <span className="tag ok">Kết nối tốt · {test.model} · {test.latency_ms} ms</span>
                  : <span className="tag bad" title={test.error}>Không kết nối được: {String(test.error || '').slice(0, 120)}</span>)}
              </div>
            )}
          </section>
        ))}
      </div>

      <h3 className="set-h">Lịch sử thay đổi</h3>
      {data.history.length ? (
        <table className="tbl">
          <thead><tr><th>Thời gian</th><th>Người đổi</th><th>Mục</th><th>Giá trị cũ</th><th>Giá trị mới</th></tr></thead>
          <tbody>
            {data.history.map((h) => (
              <tr key={h.id}>
                <td className="small">{fmtTime(h.changed_at)}</td>
                <td>{h.changed_by_name || '—'}</td>
                <td>{LABEL(h.key)}</td>
                <td className="small set-val">{h.old_value}</td>
                <td className="small set-val">{h.new_value}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : <p className="muted">Chưa có thay đổi nào. Hệ thống đang dùng giá trị trong .env / mặc định.</p>}
    </AdminLayout>
  );
}
