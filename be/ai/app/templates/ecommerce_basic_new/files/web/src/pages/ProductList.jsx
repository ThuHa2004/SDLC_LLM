import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api } from '../api/client';
import ProductCard from '../components/ProductCard';

export default function ProductList() {
  const [sp, setSp] = useSearchParams();
  const [data, setData] = useState({ items: [], total: 0, totalPages: 1 });
  const [cats, setCats] = useState([]);
  const [loading, setLoading] = useState(true);
  const [price, setPrice] = useState({ min: sp.get('minPrice') || '', max: sp.get('maxPrice') || '' });

  const page = Number(sp.get('page') || 1);
  useEffect(() => { api('/categories').then(setCats).catch(() => {}); }, []);
  useEffect(() => {
    setLoading(true);
    api(`/products?${sp.toString()}&limit=12`).then(setData).catch(() => {}).finally(() => setLoading(false));
  }, [sp]);

  const update = (patch) => {
    const next = new URLSearchParams(sp);
    Object.entries({ page: 1, ...patch }).forEach(([k, v]) => (v ? next.set(k, v) : next.delete(k)));
    if (patch.page === undefined) next.delete('page');
    setSp(next);
  };

  return (
    <div className="container page">
      <div className="layout">
        <aside className="card filters" style={{ alignSelf: 'start' }}>
          <h3>Bộ lọc</h3>
          <label htmlFor="cat">Danh mục</label>
          <select id="cat" value={sp.get('category') || ''} onChange={(e) => update({ category: e.target.value })}>
            <option value="">Tất cả</option>
            {cats.map((c) => <option key={c.id} value={c.slug}>{c.name}</option>)}
          </select>
          <label htmlFor="min">Giá từ (đ)</label>
          <input id="min" type="number" min="0" value={price.min} onChange={(e) => setPrice({ ...price, min: e.target.value })} />
          <label htmlFor="max">Đến (đ)</label>
          <input id="max" type="number" min="0" value={price.max} onChange={(e) => setPrice({ ...price, max: e.target.value })} />
          <button className="btn block" style={{ marginTop: 14 }} onClick={() => update({ minPrice: price.min, maxPrice: price.max })}>Áp dụng</button>
          <button className="btn ghost block" style={{ marginTop: 8 }} onClick={() => { setPrice({ min: '', max: '' }); setSp({}); }}>Xóa bộ lọc</button>
        </aside>

        <section>
          <div className="row between wrap" style={{ marginBottom: 16 }}>
            <div>
              <h2 style={{ margin: 0 }}>{sp.get('q') ? `Kết quả cho "${sp.get('q')}"` : 'Sản phẩm'}</h2>
              <span className="muted">{data.total} sản phẩm</span>
            </div>
            <select style={{ width: 200 }} aria-label="Sắp xếp" value={sp.get('sort') || 'newest'} onChange={(e) => update({ sort: e.target.value })}>
              <option value="newest">Mới nhất</option>
              <option value="price_asc">Giá tăng dần</option>
              <option value="price_desc">Giá giảm dần</option>
              <option value="name">Tên A-Z</option>
            </select>
          </div>

          {loading ? <div className="empty">Đang tải...</div>
            : data.items.length === 0 ? <div className="empty">Không có sản phẩm phù hợp. Thử đổi từ khóa hoặc bỏ bớt bộ lọc.</div>
            : <div className="grid">{data.items.map((p) => <ProductCard key={p.id} product={p} />)}</div>}

          {data.totalPages > 1 && (
            <div className="pager">
              {Array.from({ length: data.totalPages }, (_, i) => i + 1).map((n) => (
                <button key={n} className={n === page ? 'on' : ''} onClick={() => update({ page: n })}>{n}</button>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
