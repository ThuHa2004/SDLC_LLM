import React from 'react';

const ICON = { pass: '✓', fail: '✕', warn: '!', skip: '–' };
const LABEL = { pass: 'Đạt', fail: 'Lỗi', warn: 'Cần xem', skip: 'Bỏ qua' };

// Kết quả kiểm thử chức năng tự động (Tester chạy trên web con sau khi build).
// Người dùng thường: tên ca + kết quả. Admin: thêm chi tiết kỹ thuật và file nghi gây lỗi.
export default function TestReport({ run }) {
  const rep = run?.report;
  const tests = rep?.tests || [];
  if (!tests.length) return null;
  const isAdmin = run.view === 'admin';
  const s = rep.summary || {};
  const groups = [];
  for (const t of tests) {
    let g = groups.find((x) => x.name === t.group);
    if (!g) groups.push((g = { name: t.group, items: [] }));
    g.items.push(t);
  }
  const bad = (g) => g.items.some((t) => t.status === 'fail' || t.status === 'warn');

  return (
    <details className="qa" open={!rep.ok}>
      <summary>
        <span>Kiểm thử tự động</span>
        <span className={`tag ${s.fail ? 'bad' : s.warn ? 'warn' : 'ok'}`}>
          {s.pass ?? 0}/{s.total ?? tests.length} đạt{s.fail ? ` · ${s.fail} lỗi` : ''}{s.warn ? ` · ${s.warn} cần xem` : ''}
        </span>
      </summary>
      {groups.map((g) => (
        <details key={g.name} className="qa-group" open={bad(g)}>
          <summary>{g.name} <span className="muted">({g.items.filter((t) => t.status === 'pass').length}/{g.items.length})</span></summary>
          <ul>
            {g.items.map((t, i) => (
              <li key={`${t.id || t.name}-${i}`} className={`qa-${t.status}`}>
                <span className="qa-icon" title={LABEL[t.status]}>{ICON[t.status] || '?'}</span>
                <div>
                  <div>{t.name}</div>
                  {isAdmin && t.detail && t.status !== 'pass' && <div className="muted small">{t.detail}</div>}
                  {isAdmin && t.file && t.status !== 'pass' && <code className="small">{t.file}</code>}
                </div>
              </li>
            ))}
          </ul>
        </details>
      ))}
      {!isAdmin && <div className="muted small">Hệ thống đã tự đăng ký tài khoản, thêm giỏ hàng, đặt hàng và mở từng trang để kiểm tra. Dữ liệu thử đã được xóa.</div>}
    </details>
  );
}
