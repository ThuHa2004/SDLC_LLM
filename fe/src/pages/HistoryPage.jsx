import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import Header from '../components/Header.jsx';
import { Icon, Logo } from '../components/Icon.jsx';
import { get, errMsg } from '../api/client.js';

const fmt = (d) => (d ? new Date(d).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit', year: 'numeric' }) : '');

// Kết quả từng lần tạo/sửa, viết cho chủ shop (không có mã run, template, cổng)
function Result({ a }) {
  if (a.live) return <span className="tag ok">Đang chạy</span>;
  if (a.result === 'working') return <span className="tag warn">Đang xử lý</span>;
  if (a.result === 'failed') return <span className="tag bad">Không thành công</span>;
  return <span className="tag">Hoàn thành</span>;
}

function SiteState({ s }) {
  if (s.working) return <span className="tag warn">AI đang làm</span>;
  if (s.live) return <span className="tag ok">Đang chạy</span>;
  return <span className="tag">Đang tắt</span>;
}

export default function HistoryPage() {
  const [sites, setSites] = useState(null);
  const [err, setErr] = useState('');
  const [q, setQ] = useState('');
  useEffect(() => { get('/runs/history').then(setSites).catch((e) => { setErr(errMsg(e)); setSites([]); }); }, []);

  const list = (sites || []).filter((s) => s.name.toLowerCase().includes(q.trim().toLowerCase()));
  const total = (sites || []).reduce((n, s) => n + s.attempts.length, 0);

  return (
    <div className="app">
      <Header />
      <div className="page">
        <div className="row between" style={{ marginTop: 0 }}>
          <div>
            <h2 style={{ marginBottom: 4 }}>Lịch sử tạo web</h2>
            {!!sites?.length && <p className="muted" style={{ margin: 0 }}>{sites.length} website · {total} lần tạo và chỉnh sửa</p>}
          </div>
          {sites?.length > 3 && (
            <div className="field" style={{ minWidth: 260 }}>
              <Icon name="globe" />
              <input aria-label="Tìm website" placeholder="Tìm theo tên website" value={q} onChange={(e) => setQ(e.target.value)} />
            </div>
          )}
        </div>
        {err && <div className="error">{err}</div>}
        {sites === null && <p className="muted">Đang tải…</p>}

        <div className="hist">
          {list.map((s) => (
            <section key={s.conversation_id} className="hist-site">
              <div className="hist-head">
                <div>
                  <h3>{s.name} <SiteState s={s} /></h3>
                  {s.tagline && <div className="muted">{s.tagline}</div>}
                  <div className="muted small">
                    {s.versions} phiên bản · {s.attempts.length} lần tạo/sửa · cập nhật {fmt(s.updated_at)}
                  </div>
                </div>
                <div className="row" style={{ marginTop: 0 }}>
                  {s.live && s.preview_url && (
                    <a
                      className="btn small"
                      href={s.preview_url}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      <Icon name="ext" size={14} />
                      Mở website
                    </a>
                  )}
                  <Link className="btn small ghost" to={`/c/${s.conversation_id}`}><Icon name="chat" size={14} />Trò chuyện để sửa</Link>
                </div>
              </div>

              <ol className="hist-list">
                {s.attempts.map((a) => (
                  <li key={a.id} className={`hist-item ${a.result}`}>
                    <span className="hist-dot" aria-hidden="true" />
                    <div className="hist-body">
                      <div className="hist-line">
                        <b>Lần {a.no} · {a.kind === 'create' ? 'Tạo website' : 'Chỉnh sửa'}</b>
                        <Result a={a} />
                        <span className="muted small">{fmt(a.started_at)}</span>
                      </div>
                      {a.kind === 'create'
                        ? <div className="muted small">Tạo website theo yêu cầu bạn đã xác nhận.</div>
                        : a.request && <div className="hist-req">“{a.request}”</div>}
                      {a.message && <div className="muted small">{a.message}</div>}
                    </div>
                    <Link className="small" to={`/runs/${a.id}`}>Xem chi tiết</Link>
                  </li>
                ))}
              </ol>
            </section>
          ))}
        </div>

        {sites?.length === 0 && !err && (
          <div className="empty-state">
            <Logo size={44} text={false} />
            <h3>Chưa có website nào</h3>
            <p className="muted">Hãy trò chuyện với AI để tạo website đầu tiên.</p>
            <Link className="btn" to="/">Bắt đầu trò chuyện</Link>
          </div>
        )}
        {sites?.length > 0 && !list.length && <p className="muted">Không có website nào khớp “{q}”.</p>}
      </div>
    </div>
  );
}
