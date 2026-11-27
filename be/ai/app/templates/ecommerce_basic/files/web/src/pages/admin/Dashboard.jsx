import { useEffect, useState } from 'react';
import { NavLink } from 'react-router-dom';
import { api, formatVND, STATUS_LABEL } from '../../api/client';

export function AdminTabs() {
  return (
    <div className="tabs">
      <NavLink end to="/admin" className={({ isActive }) => (isActive ? 'active' : '')}>Tổng quan</NavLink>
      <NavLink to="/admin/products" className={({ isActive }) => (isActive ? 'active' : '')}>Sản phẩm & danh mục</NavLink>
      <NavLink to="/admin/orders" className={({ isActive }) => (isActive ? 'active' : '')}>Đơn hàng</NavLink>
    </div>
  );
}

export default function Dashboard() {
  const [s, setS] = useState(null);
  const [err, setErr] = useState('');
  useEffect(() => { api('/orders/admin/stats').then(setS).catch((e) => setErr(e.message)); }, []);

  if (err) return <div className="container page"><div className="alert error">{err}</div></div>;
  if (!s) return <div className="container page empty">Đang tải...</div>;
  const max = Math.max(...s.daily.map((d) => d.revenue), 1);

  return (
    <div className="container page">
      <h1>Quản trị</h1>
      <AdminTabs />
      <div className="stats">
        <div className="card stat"><span className="muted">Doanh thu đã thu</span><b>{formatVND(s.revenue)}</b></div>
        <div className="card stat"><span className="muted">Đơn hàng</span><b>{s.orders}</b></div>
        <div className="card stat"><span className="muted">Khách hàng</span><b>{s.customers}</b></div>
        <div className="card stat"><span className="muted">Sản phẩm</span><b>{s.products}</b></div>
      </div>

      <div className="card" style={{ marginBottom: 18 }}>
        <h3>Giá trị đơn hàng 7 ngày gần nhất</h3>
        <div className="bars">
          {s.daily.map((d) => (
            <div key={d.label} title={formatVND(d.revenue)}><span style={{ height: `${(d.revenue / max) * 100}%` }} />{d.label}</div>
          ))}
        </div>
      </div>

      <div className="cols">
        <div className="card">
          <h3>Đơn theo trạng thái</h3>
          {s.byStatus.length === 0 && <p className="muted">Chưa có đơn hàng.</p>}
          {s.byStatus.map((b) => <div className="row between" key={b.status}><span>{STATUS_LABEL[b.status]}</span><strong>{b.count}</strong></div>)}
          <h3 style={{ marginTop: 20 }}>Bán chạy</h3>
          {s.topProducts.length === 0 && <p className="muted">Chưa có dữ liệu.</p>}
          {s.topProducts.map((t) => <div className="row between" key={t.name}><span>{t.name}</span><strong>{t.sold}</strong></div>)}
        </div>
        <div className="card">
          <h3>Sắp hết hàng (≤ 5)</h3>
          {s.lowStock.length === 0 && <p className="muted">Tồn kho ổn định.</p>}
          {s.lowStock.map((p) => <div className="row between" key={p.id}><span>{p.name}</span><strong style={{ color: p.stock === 0 ? 'var(--danger)' : 'var(--warn)' }}>{p.stock}</strong></div>)}
        </div>
      </div>
    </div>
  );
}
