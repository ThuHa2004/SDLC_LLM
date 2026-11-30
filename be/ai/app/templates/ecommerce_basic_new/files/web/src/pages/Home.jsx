import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, FALLBACK_IMG } from '../api/client';
import ProductCard from '../components/ProductCard';

export default function Home() {
  const [featured, setFeatured] = useState([]);
  const [latest, setLatest] = useState([]);
  const [cats, setCats] = useState([]);

  useEffect(() => {
    api('/products?featured=1&limit=4').then((d) => setFeatured(d.items)).catch(() => {});
    api('/products?limit=8').then((d) => setLatest(d.items)).catch(() => {});
    api('/categories').then(setCats).catch(() => {});
  }, []);

  const hero = featured[0];
  return (
    <>
      <section className="hero">
        <div className="container">
          <div>
            <h1>Mua sắm dễ dàng, giao hàng tận nơi</h1>
            <p>Hàng chính hãng, giá rõ ràng, miễn phí vận chuyển cho đơn từ 500.000đ.</p>
            <Link className="btn" to="/products">Xem tất cả sản phẩm</Link>
          </div>
          {hero && <img src={hero.imageUrl || FALLBACK_IMG} alt={hero.name} />}
        </div>
      </section>

      <div className="container page">
        <nav className="cats" aria-label="Danh mục">
          {cats.map((c) => <Link key={c.id} to={`/products?category=${c.slug}`}>{c.name} ({c.productCount})</Link>)}
        </nav>

        <h2>Sản phẩm nổi bật</h2>
        <div className="grid">{featured.map((p) => <ProductCard key={p.id} product={p} />)}</div>

        <h2 style={{ marginTop: 40 }}>Mới nhất</h2>
        <div className="grid">{latest.map((p) => <ProductCard key={p.id} product={p} />)}</div>
      </div>
    </>
  );
}
