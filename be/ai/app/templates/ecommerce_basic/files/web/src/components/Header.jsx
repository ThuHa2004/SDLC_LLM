import { useState } from 'react';
import { Link, NavLink, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useCart } from '../context/CartContext';

export default function Header() {
  const { user, logout, isAdmin } = useAuth();
  const { count } = useCart();
  const nav = useNavigate();
  const [q, setQ] = useState('');

  const submit = (e) => { e.preventDefault(); nav(`/products?q=${encodeURIComponent(q.trim())}`); };

  return (
    <header className="header">
      <div className="container">
        <Link to="/" className="logo">Cửa hàng</Link>
        <form className="search" onSubmit={submit} role="search">
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Tìm sản phẩm" aria-label="Tìm sản phẩm" />
          <button className="btn" type="submit">Tìm</button>
        </form>
        <nav className="nav">
          <NavLink to="/products">Sản phẩm</NavLink>
          <NavLink to="/cart">Giỏ hàng{count > 0 && <span className="badge">{count}</span>}</NavLink>
          {user ? (
            <>
              <NavLink to="/orders">Đơn hàng</NavLink>
              {isAdmin && <NavLink to="/admin">Quản trị</NavLink>}
              <button className="link" onClick={() => { logout(); nav('/'); }}>Đăng xuất</button>
            </>
          ) : (
            <NavLink to="/login">Đăng nhập</NavLink>
          )}
        </nav>
      </div>
    </header>
  );
}
