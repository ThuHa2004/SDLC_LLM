import { Link, useNavigate } from 'react-router-dom';
import { formatVND, FALLBACK_IMG } from '../api/client';
import { useCart } from '../context/CartContext';

export default function ProductCard({ product: p }) {
  const { add, buyNow } = useCart();
  const nav = useNavigate();
  const onSale = p.salePrice != null;
  const out = p.stock <= 0;
  const pct = onSale ? Math.round((1 - p.salePrice / p.price) * 100) : 0;

  const addToCart = () => add(p, 1).catch((e) => alert(e.message));
  const onBuy = async () => {
    try { await buyNow(p, 1); nav('/checkout'); } catch (e) { alert(e.message); }
  };

  return (
    <article className="pcard">
      <Link to={`/products/${p.slug}`} className="img">
        <img src={p.imageUrl || FALLBACK_IMG} alt={p.name} loading="lazy" onError={(e) => (e.currentTarget.src = FALLBACK_IMG)} />
        {out ? <span className="tag out">Hết hàng</span> : onSale && <span className="tag">-{pct}%</span>}
      </Link>
      <div className="body">
        <Link to={`/products/${p.slug}`} className="name">{p.name}</Link>
        {p.rating && <span className="stars">★ {p.rating} <span className="muted">({p.reviewCount})</span></span>}
        <div className={`price ${onSale ? 'sale' : ''}`}>
          {formatVND(p.finalPrice)}{onSale && <span className="old">{formatVND(p.price)}</span>}
        </div>
        <div className="actions">
          <button className="btn sm ghost" disabled={out} onClick={addToCart}>Thêm vào giỏ</button>
          <button className="btn sm" disabled={out} onClick={onBuy}>{out ? 'Hết hàng' : 'Mua ngay'}</button>
        </div>
      </div>
    </article>
  );
}
