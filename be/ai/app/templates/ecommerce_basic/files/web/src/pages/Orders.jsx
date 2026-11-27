import { useEffect, useState } from 'react';
import { useLocation, Link } from 'react-router-dom';
import { api, formatVND, formatDate, STATUS_LABEL, PAYMENT_LABEL, METHOD_LABEL, FALLBACK_IMG } from '../api/client';

export default function Orders() {
  const { state } = useLocation();
  const [orders, setOrders] = useState(null);
  const [err, setErr] = useState('');

  const load = () => api('/orders/my').then(setOrders).catch((e) => setErr(e.message));
  useEffect(() => { load(); }, []);

  const cancel = async (id) => {
    if (!confirm('Hủy đơn hàng này?')) return;
    try { await api(`/orders/${id}/cancel`, { method: 'POST' }); load(); } catch (e) { setErr(e.message); }
  };

  return (
    <div className="container page">
      <h1>Đơn hàng của tôi</h1>
      {state?.placed && (state.payFailed
        ? <div className="alert error">Đã tạo đơn #{state.placed} nhưng thanh toán thẻ thất bại: {state.payFailed}</div>
        : <div className="alert ok">Đặt hàng thành công. Mã đơn của bạn là #{state.placed}.</div>)}
      {err && <div className="alert error">{err}</div>}
      {orders && orders.length === 0 && <div className="empty"><p>Bạn chưa có đơn hàng nào.</p><Link className="btn" to="/products">Mua sắm ngay</Link></div>}
      <div className="stack">
        {(orders || []).map((o) => (
          <div className="card" key={o.id}>
            <div className="row between wrap">
              <div><strong>Đơn #{o.id}</strong> <span className="muted">· {formatDate(o.createdAt)}</span></div>
              <div className="row">
                <span className={`pill ${o.status}`}>{STATUS_LABEL[o.status]}</span>
                <span className={`pill ${o.paymentStatus}`}>{METHOD_LABEL[o.paymentMethod]} · {PAYMENT_LABEL[o.paymentStatus]}</span>
              </div>
            </div>
            <div className="stack" style={{ margin: '14px 0' }}>
              {o.items.map((i, idx) => (
                <div className="row" key={idx}>
                  <img className="thumb" src={i.imageUrl || FALLBACK_IMG} alt="" onError={(e) => (e.currentTarget.src = FALLBACK_IMG)} />
                  <span className="grow">{i.name} × {i.quantity}</span><span>{formatVND(i.unitPrice * i.quantity)}</span>
                </div>
              ))}
            </div>
            <div className="row between wrap">
              <span className="muted">Giao đến: {o.shippingName}, {o.shippingPhone}, {o.shippingAddress}</span>
              <div className="row">
                <strong>Tổng: {formatVND(o.total)}</strong>
                {o.status === 'pending' && <button className="btn sm danger" onClick={() => cancel(o.id)}>Hủy đơn</button>}
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
