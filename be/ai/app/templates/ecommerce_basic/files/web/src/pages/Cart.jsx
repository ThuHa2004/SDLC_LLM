import { Link, useNavigate } from 'react-router-dom';
import { useCart } from '../context/CartContext';
import { formatVND, FALLBACK_IMG } from '../api/client';

export default function Cart() {
  const { items, selected, selectedItems, selectedSubtotal, toggle, selectAll, setQty, remove } = useCart();
  const nav = useNavigate();

  if (items.length === 0) {
    return (
      <div className="container page empty">
        <h2>Giỏ hàng đang trống</h2>
        <p>Chọn vài sản phẩm bạn thích để bắt đầu.</p>
        <Link className="btn" to="/products">Xem sản phẩm</Link>
      </div>
    );
  }

  const allOn = items.every((i) => selected.includes(i.productId));
  const selectedQty = selectedItems.reduce((s, i) => s + i.quantity, 0);

  return (
    <div className="container page">
      <h1>Giỏ hàng</h1>
      <div className="two-col">
        <div className="scroll-x">
          <table>
            <thead>
              <tr>
                <th style={{ width: 40 }}>
                  <input type="checkbox" className="check" checked={allOn} onChange={(e) => selectAll(e.target.checked)} aria-label="Chọn tất cả" />
                </th>
                <th>Sản phẩm</th><th>Đơn giá</th><th>Số lượng</th><th>Thành tiền</th><th />
              </tr>
            </thead>
            <tbody>
              {items.map((i) => (
                <tr key={i.productId} className={selected.includes(i.productId) ? '' : 'dim'}>
                  <td><input type="checkbox" className="check" checked={selected.includes(i.productId)} onChange={() => toggle(i.productId)} aria-label={`Chọn ${i.name}`} /></td>
                  <td><div className="row">
                    <img className="thumb" src={i.imageUrl || FALLBACK_IMG} alt="" onError={(e) => (e.currentTarget.src = FALLBACK_IMG)} />
                    <Link to={`/products/${i.slug}`}>{i.name}</Link></div></td>
                  <td>{formatVND(i.unitPrice)}</td>
                  <td><div className="qty">
                    <button aria-label="Giảm" onClick={() => setQty(i.productId, i.quantity - 1)}>−</button>
                    <input aria-label="Số lượng" value={i.quantity} readOnly />
                    <button aria-label="Tăng" disabled={i.quantity >= i.stock} onClick={() => setQty(i.productId, i.quantity + 1)}>+</button>
                  </div></td>
                  <td><strong>{formatVND(i.unitPrice * i.quantity)}</strong></td>
                  <td><button className="btn sm danger" onClick={() => remove(i.productId)}>Xóa</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="summary">
          <h3>Tóm tắt đơn hàng</h3>
          <div className="line"><span>Đã chọn</span><span>{selectedItems.length}/{items.length} sản phẩm ({selectedQty} món)</span></div>
          <div className="line"><span>Tạm tính</span><span>{formatVND(selectedSubtotal)}</span></div>
          <p className="muted" style={{ fontSize: '.85rem' }}>Phí vận chuyển và mã giảm giá được tính ở bước thanh toán. Sản phẩm chưa chọn vẫn được giữ lại trong giỏ.</p>
          <div className="line total"><span>Tổng</span><span>{formatVND(selectedSubtotal)}</span></div>
          <button className="btn block" style={{ marginTop: 14 }} disabled={selectedItems.length === 0} onClick={() => nav('/checkout')}>
            Thanh toán ({selectedItems.length})
          </button>
          {selectedItems.length === 0 && <p className="muted" style={{ fontSize: '.85rem', marginBottom: 0 }}>Tích chọn sản phẩm bạn muốn mua.</p>}
        </div>
      </div>
    </div>
  );
}
