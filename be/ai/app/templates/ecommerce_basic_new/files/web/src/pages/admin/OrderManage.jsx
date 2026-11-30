import { Fragment, useEffect, useState } from 'react';
import { api, formatVND, formatDate, STATUS_LABEL, PAYMENT_LABEL, METHOD_LABEL } from '../../api/client';
import { AdminTabs } from './Dashboard';

export default function OrderManage() {
  const [data, setData] = useState({ items: [], totalPages: 1 });
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState(null);
  const [err, setErr] = useState('');

  const load = () => api(`/orders/admin/all?page=${page}${status ? `&status=${status}` : ''}`).then(setData).catch((e) => setErr(e.message));
  useEffect(() => { load(); }, [status, page]);

  const changeStatus = async (id, st) => {
    setErr('');
    try { await api(`/orders/admin/${id}/status`, { method: 'PUT', body: { status: st } }); load(); } catch (e) { setErr(e.message); }
  };
  const markPaid = async (id, st) => {
    try { await api(`/payments/${id}/status`, { method: 'PUT', body: { status: st } }); load(); } catch (e) { setErr(e.message); }
  };

  return (
    <div className="container page">
      <h1>Quản trị</h1>
      <AdminTabs />
      <div className="row between wrap" style={{ marginBottom: 14 }}>
        <h2 style={{ margin: 0 }}>Đơn hàng</h2>
        <select style={{ width: 200 }} aria-label="Lọc trạng thái" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
          <option value="">Tất cả trạng thái</option>
          {Object.entries(STATUS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
      </div>
      {err && <div className="alert error">{err}</div>}
      <div className="scroll-x">
        <table>
          <thead><tr><th>Mã</th><th>Khách hàng</th><th>Ngày đặt</th><th>Tổng</th><th>Thanh toán</th><th>Trạng thái</th><th /></tr></thead>
          <tbody>
            {data.items.map((o) => (
              <Fragment key={o.id}>
                <tr>
                  <td>#{o.id}</td>
                  <td>{o.shippingName}<br /><span className="muted">{o.customerEmail}</span></td>
                  <td>{formatDate(o.createdAt)}</td>
                  <td>{formatVND(o.total)}</td>
                  <td>{METHOD_LABEL[o.paymentMethod]}<br /><span className={`pill ${o.paymentStatus}`}>{PAYMENT_LABEL[o.paymentStatus]}</span></td>
                  <td>
                    <select value={o.status} disabled={o.status === 'cancelled'} onChange={(e) => changeStatus(o.id, e.target.value)} aria-label={`Trạng thái đơn ${o.id}`}>
                      {Object.entries(STATUS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                    </select>
                  </td>
                  <td><button className="btn sm ghost" onClick={() => setOpen(open === o.id ? null : o.id)}>{open === o.id ? 'Ẩn' : 'Chi tiết'}</button></td>
                </tr>
                {open === o.id && (
                  <tr><td colSpan={7}>
                    <div className="stack">
                      <div><strong>Giao đến:</strong> {o.shippingName}, {o.shippingPhone}, {o.shippingAddress}{o.note && <> — <em>{o.note}</em></>}</div>
                      {o.items.map((i, k) => <div className="row between" key={k}><span>{i.name} × {i.quantity}</span><span>{formatVND(i.unitPrice * i.quantity)}</span></div>)}
                      <div className="muted">Tạm tính {formatVND(o.subtotal)} · Giảm {formatVND(o.discount)}{o.couponCode && ` (${o.couponCode})`} · Vận chuyển {formatVND(o.shippingFee)}</div>
                      {o.paymentStatus === 'pending' && o.status !== 'cancelled' && o.paymentMethod !== 'cod' &&
                        <div><button className="btn sm" onClick={() => markPaid(o.id, 'paid')}>Xác nhận đã nhận tiền</button></div>}
                    </div>
                  </td></tr>
                )}
              </Fragment>
            ))}
            {data.items.length === 0 && <tr><td colSpan={7} className="empty">Không có đơn hàng.</td></tr>}
          </tbody>
        </table>
      </div>
      {data.totalPages > 1 && (
        <div className="pager">{Array.from({ length: data.totalPages }, (_, i) => i + 1).map((n) =>
          <button key={n} className={n === page ? 'on' : ''} onClick={() => setPage(n)}>{n}</button>)}</div>
      )}
    </div>
  );
}
