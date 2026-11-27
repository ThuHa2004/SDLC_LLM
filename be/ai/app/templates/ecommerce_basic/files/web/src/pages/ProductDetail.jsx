import { useEffect, useState } from 'react';
import { useParams, Link, useNavigate } from 'react-router-dom';
import { api, formatVND, formatDate, FALLBACK_IMG } from '../api/client';
import { useCart } from '../context/CartContext';
import { useAuth } from '../context/AuthContext';

export default function ProductDetail() {
  const { slug } = useParams();
  const nav = useNavigate();
  const { add, buyNow } = useCart();
  const { user } = useAuth();
  const [p, setP] = useState(null);
  const [reviews, setReviews] = useState([]);
  const [qty, setQty] = useState(1);
  const [msg, setMsg] = useState(null);
  const [rv, setRv] = useState({ rating: 5, comment: '' });

  const load = async () => {
    try {
      const prod = await api(`/products/${slug}`);
      setP(prod);
      setReviews(await api(`/products/${prod.id}/reviews`));
    } catch (e) { setMsg({ type: 'error', text: e.message }); }
  };
  useEffect(() => { load(); setQty(1); }, [slug]);

  if (!p) return <div className="container page">{msg ? <div className="alert error">{msg.text}</div> : <div className="empty">Đang tải...</div>}</div>;

  const onSale = p.salePrice != null;
  const out = p.stock <= 0;

  const addToCart = async (now) => {
    try {
      if (now) { await buyNow(p, qty); nav('/checkout'); }
      else { await add(p, qty); setMsg({ type: 'ok', text: 'Đã thêm vào giỏ hàng' }); }
    }
    catch (e) { setMsg({ type: 'error', text: e.message }); }
  };

  const submitReview = async (e) => {
    e.preventDefault();
    try { await api(`/products/${p.id}/reviews`, { method: 'POST', body: rv }); setRv({ rating: 5, comment: '' }); load(); }
    catch (err) { setMsg({ type: 'error', text: err.message }); }
  };

  return (
    <div className="container page">
      <p className="muted"><Link to="/products">Sản phẩm</Link> / {p.categoryName && <Link to={`/products?category=${p.categorySlug}`}>{p.categoryName}</Link>}</p>
      <div className="detail">
        <img className="big" src={p.imageUrl || FALLBACK_IMG} alt={p.name} onError={(e) => (e.currentTarget.src = FALLBACK_IMG)} />
        <div className="stack">
          <h1>{p.name}</h1>
          {p.rating && <span className="stars">★ {p.rating} <span className="muted">({p.reviewCount} đánh giá)</span></span>}
          <div className={`price price-big ${onSale ? 'sale' : ''}`}>
            {formatVND(p.finalPrice)}{onSale && <span className="old">{formatVND(p.price)}</span>}
          </div>
          <p>{p.description}</p>
          <p className="muted">{out ? 'Hết hàng' : `Còn ${p.stock} sản phẩm`}</p>
          {msg && <div className={`alert ${msg.type}`}>{msg.text}</div>}
          {!out && (
            <div className="row wrap">
              <div className="qty">
                <button aria-label="Giảm" onClick={() => setQty(Math.max(1, qty - 1))}>−</button>
                <input aria-label="Số lượng" value={qty} onChange={(e) => setQty(Math.min(p.stock, Math.max(1, Number(e.target.value) || 1)))} />
                <button aria-label="Tăng" onClick={() => setQty(Math.min(p.stock, qty + 1))}>+</button>
              </div>
              <button className="btn ghost" onClick={() => addToCart(false)}>Thêm vào giỏ</button>
              <button className="btn" onClick={() => addToCart(true)}>Mua ngay</button>
            </div>
          )}
        </div>
      </div>

      <section style={{ marginTop: 48, maxWidth: 720 }}>
        <h2>Đánh giá ({reviews.length})</h2>
        {reviews.length === 0 && <p className="muted">Chưa có đánh giá nào.</p>}
        {reviews.map((r) => (
          <div key={r.id} className="card" style={{ marginBottom: 10 }}>
            <strong>{r.fullName}</strong> <span className="stars">{'★'.repeat(r.rating)}</span>
            <span className="muted"> · {formatDate(r.createdAt)}</span>
            {r.comment && <p style={{ margin: '6px 0 0' }}>{r.comment}</p>}
          </div>
        ))}
        {user ? (
          <form className="card" onSubmit={submitReview}>
            <h3>Viết đánh giá</h3>
            <div className="field"><label htmlFor="rt">Số sao</label>
              <select id="rt" value={rv.rating} onChange={(e) => setRv({ ...rv, rating: Number(e.target.value) })}>
                {[5, 4, 3, 2, 1].map((n) => <option key={n} value={n}>{n} sao</option>)}
              </select></div>
            <div className="field"><label htmlFor="cm">Nhận xét</label>
              <textarea id="cm" value={rv.comment} onChange={(e) => setRv({ ...rv, comment: e.target.value })} /></div>
            <button className="btn">Gửi đánh giá</button>
          </form>
        ) : <p className="muted"><Link to="/login" state={{ from: `/products/${slug}` }}>Đăng nhập</Link> để viết đánh giá.</p>}
      </section>
    </div>
  );
}
