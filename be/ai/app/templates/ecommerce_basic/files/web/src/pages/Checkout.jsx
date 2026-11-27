import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api, formatVND } from '../api/client';
import { useCart } from '../context/CartContext';
import { useAuth } from '../context/AuthContext';

export default function Checkout() {
  const { selectedItems: items, selectedSubtotal: subtotal, refresh } = useCart();
  const { user } = useAuth();
  const nav = useNavigate();
  const [cfg, setCfg] = useState({ shippingFee: 0, freeShipThreshold: 0, paymentMethods: [] });
  const [f, setF] = useState({ shippingName: user?.fullName || '', shippingPhone: user?.phone || '', shippingAddress: user?.address || '', note: '' });
  const [method, setMethod] = useState('cod');
  const [card, setCard] = useState('');
  const [code, setCode] = useState('');
  const [coupon, setCoupon] = useState(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => { api('/orders/config').then(setCfg).catch(() => {}); }, []);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  const shipping = subtotal >= cfg.freeShipThreshold ? 0 : cfg.shippingFee;
  const discount = coupon?.discount || 0;
  const total = subtotal - discount + shipping;

  const applyCoupon = async () => {
    setErr('');
    try { setCoupon(await api('/orders/coupon/validate', { method: 'POST', body: { code, subtotal } })); }
    catch (e) { setCoupon(null); setErr(e.message); }
  };

  const submit = async (e) => {
    e.preventDefault(); setErr(''); setBusy(true);
    try {
      const order = await api('/orders', { method: 'POST', body: { ...f, paymentMethod: method, couponCode: coupon?.code, productIds: items.map((i) => i.productId) } });
      let payFailed = false;
      if (method === 'card') {
        try { await api(`/payments/${order.id}/pay`, { method: 'POST', body: { cardNumber: card } }); }
        catch (pe) { payFailed = pe.message; }
      }
      await refresh();
      nav('/orders', { state: { placed: order.id, payFailed } });
    } catch (e2) { setErr(e2.message); } finally { setBusy(false); }
  };

  if (items.length === 0) return <div className="container page empty"><h2>Chưa có sản phẩm nào được chọn</h2><p>Quay lại giỏ hàng và tích chọn sản phẩm muốn thanh toán.</p><Link className="btn" to="/cart">Về giỏ hàng</Link></div>;

  return (
    <div className="container page">
      <h1>Thanh toán</h1>
      <form className="two-col" onSubmit={submit}>
        <div className="stack">
          {err && <div className="alert error">{err}</div>}
          <div className="card">
            <h3>Thông tin giao hàng</h3>
            <div className="cols">
              <div className="field"><label htmlFor="n">Người nhận</label><input id="n" required value={f.shippingName} onChange={set('shippingName')} /></div>
              <div className="field"><label htmlFor="p">Số điện thoại</label><input id="p" required value={f.shippingPhone} onChange={set('shippingPhone')} /></div>
            </div>
            <div className="field"><label htmlFor="a">Địa chỉ</label><input id="a" required value={f.shippingAddress} onChange={set('shippingAddress')} /></div>
            <div className="field"><label htmlFor="nt">Ghi chú</label><textarea id="nt" value={f.note} onChange={set('note')} /></div>
          </div>

          <div className="card">
            <h3>Phương thức thanh toán</h3>
            {cfg.paymentMethods.map((m) => (
              <label key={m.id} className={`option ${method === m.id ? 'on' : ''}`}>
                <input type="radio" name="method" checked={method === m.id} onChange={() => setMethod(m.id)} />
                <span>{m.label}{method === m.id && m.info && <><br /><span className="muted">{m.info}. Nội dung chuyển khoản: số điện thoại của bạn.</span></>}</span>
              </label>
            ))}
            {method === 'card' && (
              <div className="field"><label htmlFor="cd">Số thẻ (thử: 4242 4242 4242 4242)</label>
                <input id="cd" required inputMode="numeric" value={card} onChange={(e) => setCard(e.target.value)} /></div>
            )}
          </div>
        </div>

        <div className="summary">
          <h3>Đơn hàng ({items.length} sản phẩm)</h3>
          {items.map((i) => <div className="line" key={i.productId}><span>{i.name} × {i.quantity}</span><span>{formatVND(i.unitPrice * i.quantity)}</span></div>)}
          <div className="row" style={{ margin: '14px 0' }}>
            <input placeholder="Mã giảm giá" value={code} onChange={(e) => { setCode(e.target.value); setCoupon(null); }} aria-label="Mã giảm giá" />
            <button type="button" className="btn ghost" onClick={applyCoupon} disabled={!code}>Áp dụng</button>
          </div>
          <div className="line"><span>Tạm tính</span><span>{formatVND(subtotal)}</span></div>
          {discount > 0 && <div className="line"><span>Giảm giá ({coupon.code})</span><span>−{formatVND(discount)}</span></div>}
          <div className="line"><span>Phí vận chuyển</span><span>{shipping ? formatVND(shipping) : 'Miễn phí'}</span></div>
          <div className="line total"><span>Tổng cộng</span><span>{formatVND(total)}</span></div>
          <button className="btn block" style={{ marginTop: 14 }} disabled={busy}>{busy ? 'Đang xử lý...' : 'Đặt hàng'}</button>
        </div>
      </form>
    </div>
  );
}
