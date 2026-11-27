import { useEffect, useState } from 'react';
import { api, formatVND } from '../../api/client';
import { AdminTabs } from './Dashboard';

const EMPTY = { name: '', description: '', price: '', salePrice: '', stock: 0, imageUrl: '', categoryId: '', isFeatured: false, isActive: true };

export default function ProductManage() {
  const [tab, setTab] = useState('products');
  const [products, setProducts] = useState([]);
  const [cats, setCats] = useState([]);
  const [form, setForm] = useState(null);
  const [catForm, setCatForm] = useState({ id: null, name: '', description: '' });
  const [err, setErr] = useState('');
  const [q, setQ] = useState('');

  const loadProducts = () => api(`/products?includeInactive=1&limit=100&sort=newest${q ? `&q=${encodeURIComponent(q)}` : ''}`).then((d) => setProducts(d.items)).catch((e) => setErr(e.message));
  const loadCats = () => api('/categories').then(setCats).catch((e) => setErr(e.message));
  useEffect(() => { loadProducts(); loadCats(); }, []);

  const saveProduct = async (e) => {
    e.preventDefault(); setErr('');
    try {
      const body = { ...form, price: Number(form.price), salePrice: form.salePrice === '' ? null : Number(form.salePrice), stock: Number(form.stock) };
      await api(form.id ? `/products/${form.id}` : '/products', { method: form.id ? 'PUT' : 'POST', body });
      setForm(null); loadProducts();
    } catch (e2) { setErr(e2.message); }
  };
  const delProduct = async (p) => {
    if (!confirm(`Xóa "${p.name}"?`)) return;
    try { await api(`/products/${p.id}`, { method: 'DELETE' }); loadProducts(); } catch (e) { setErr(e.message); }
  };

  const saveCat = async (e) => {
    e.preventDefault(); setErr('');
    try {
      await api(catForm.id ? `/categories/${catForm.id}` : '/categories', { method: catForm.id ? 'PUT' : 'POST', body: catForm });
      setCatForm({ id: null, name: '', description: '' }); loadCats();
    } catch (e2) { setErr(e2.message); }
  };
  const delCat = async (c) => {
    if (!confirm(`Xóa danh mục "${c.name}"? Sản phẩm thuộc danh mục sẽ chuyển thành chưa phân loại.`)) return;
    try { await api(`/categories/${c.id}`, { method: 'DELETE' }); loadCats(); loadProducts(); } catch (e) { setErr(e.message); }
  };

  const set = (k) => (e) => setForm({ ...form, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });

  return (
    <div className="container page">
      <h1>Quản trị</h1>
      <AdminTabs />
      <div className="tabs">
        <button className={tab === 'products' ? 'active' : ''} onClick={() => setTab('products')}>Sản phẩm</button>
        <button className={tab === 'categories' ? 'active' : ''} onClick={() => setTab('categories')}>Danh mục</button>
      </div>
      {err && <div className="alert error">{err}</div>}

      {tab === 'products' && (<>
        <div className="row between wrap" style={{ marginBottom: 14 }}>
          <form className="row" onSubmit={(e) => { e.preventDefault(); loadProducts(); }}>
            <input style={{ width: 260 }} placeholder="Tìm theo tên" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Tìm sản phẩm" />
            <button className="btn ghost">Tìm</button>
          </form>
          <button className="btn" onClick={() => setForm({ ...EMPTY })}>Thêm sản phẩm</button>
        </div>
        <div className="scroll-x"><table>
          <thead><tr><th>Sản phẩm</th><th>Danh mục</th><th>Giá</th><th>Tồn kho</th><th>Trạng thái</th><th /></tr></thead>
          <tbody>
            {products.map((p) => (
              <tr key={p.id}>
                <td>{p.name}{p.isFeatured && <span className="pill" style={{ marginLeft: 8 }}>Nổi bật</span>}</td>
                <td>{p.categoryName || <span className="muted">Chưa phân loại</span>}</td>
                <td>{formatVND(p.finalPrice)}{p.salePrice != null && <span className="old">{formatVND(p.price)}</span>}</td>
                <td style={{ color: p.stock <= 5 ? 'var(--danger)' : undefined }}>{p.stock}</td>
                <td><span className={`pill ${p.isActive ? '' : 'cancelled'}`}>{p.isActive ? 'Đang bán' : 'Ẩn'}</span></td>
                <td className="right"><div className="row" style={{ justifyContent: 'flex-end' }}>
                  <button className="btn sm ghost" onClick={() => setForm({ ...p, salePrice: p.salePrice ?? '', categoryId: p.categoryId ?? '', imageUrl: p.imageUrl ?? '', description: p.description ?? '' })}>Sửa</button>
                  <button className="btn sm danger" onClick={() => delProduct(p)}>Xóa</button></div></td>
              </tr>
            ))}
          </tbody>
        </table></div>
      </>)}

      {tab === 'categories' && (
        <div className="two-col">
          <div className="scroll-x"><table>
            <thead><tr><th>Danh mục</th><th>Số sản phẩm</th><th /></tr></thead>
            <tbody>{cats.map((c) => (
              <tr key={c.id}><td>{c.name}<br /><span className="muted">{c.description}</span></td><td>{c.productCount}</td>
                <td className="right"><div className="row" style={{ justifyContent: 'flex-end' }}>
                  <button className="btn sm ghost" onClick={() => setCatForm({ id: c.id, name: c.name, description: c.description || '' })}>Sửa</button>
                  <button className="btn sm danger" onClick={() => delCat(c)}>Xóa</button></div></td></tr>
            ))}</tbody>
          </table></div>
          <form className="card" onSubmit={saveCat}>
            <h3>{catForm.id ? 'Sửa danh mục' : 'Thêm danh mục'}</h3>
            <div className="field"><label htmlFor="cn">Tên danh mục</label><input id="cn" required value={catForm.name} onChange={(e) => setCatForm({ ...catForm, name: e.target.value })} /></div>
            <div className="field"><label htmlFor="cd">Mô tả</label><input id="cd" value={catForm.description} onChange={(e) => setCatForm({ ...catForm, description: e.target.value })} /></div>
            <div className="row"><button className="btn">Lưu danh mục</button>
              {catForm.id && <button type="button" className="btn ghost" onClick={() => setCatForm({ id: null, name: '', description: '' })}>Hủy</button>}</div>
          </form>
        </div>
      )}

      {form && (
        <div className="modal-bg" onMouseDown={(e) => e.target === e.currentTarget && setForm(null)}>
          <form className="modal" onSubmit={saveProduct}>
            <h2>{form.id ? 'Sửa sản phẩm' : 'Thêm sản phẩm'}</h2>
            <div className="field"><label htmlFor="pn">Tên sản phẩm</label><input id="pn" required value={form.name} onChange={set('name')} /></div>
            <div className="cols">
              <div className="field"><label htmlFor="pp">Giá gốc (đ)</label><input id="pp" type="number" min="0" required value={form.price} onChange={set('price')} /></div>
              <div className="field"><label htmlFor="ps">Giá khuyến mãi (đ)</label><input id="ps" type="number" min="0" value={form.salePrice} onChange={set('salePrice')} /></div>
              <div className="field"><label htmlFor="pst">Tồn kho</label><input id="pst" type="number" min="0" required value={form.stock} onChange={set('stock')} /></div>
              <div className="field"><label htmlFor="pc">Danh mục</label>
                <select id="pc" value={form.categoryId} onChange={set('categoryId')}><option value="">Chưa phân loại</option>
                  {cats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div>
            </div>
            <div className="field"><label htmlFor="pi">Đường dẫn ảnh</label><input id="pi" placeholder="https://..." value={form.imageUrl} onChange={set('imageUrl')} /></div>
            <div className="field"><label htmlFor="pd">Mô tả</label><textarea id="pd" value={form.description} onChange={set('description')} /></div>
            <div className="row wrap" style={{ marginBottom: 16 }}>
              <label className="row" style={{ margin: 0 }}><input type="checkbox" style={{ width: 'auto' }} checked={form.isFeatured} onChange={set('isFeatured')} /> Sản phẩm nổi bật</label>
              <label className="row" style={{ margin: 0 }}><input type="checkbox" style={{ width: 'auto' }} checked={form.isActive} onChange={set('isActive')} /> Đang bán</label>
            </div>
            <div className="row" style={{ justifyContent: 'flex-end' }}>
              <button type="button" className="btn ghost" onClick={() => setForm(null)}>Hủy</button>
              <button className="btn">Lưu sản phẩm</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
