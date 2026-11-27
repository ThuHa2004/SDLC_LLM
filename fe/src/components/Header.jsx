import React, { useEffect, useState } from 'react';
import { NavLink, Link, useNavigate, useLocation } from 'react-router-dom';
import { Icon, Logo } from './Icon.jsx';
import useDrawer, { BurgerIcon } from './useDrawer.jsx';

export default function Header() {
  const nav = useNavigate();
  const { pathname } = useLocation();
  const { open, toggle, close } = useDrawer('.side a');
  const [hasSide, setHasSide] = useState(false);

  // Chỉ hiện nút 3 gạch ở trang có sidebar (.side) — trang Lịch sử không có
  useEffect(() => {
    const check = () => setHasSide(!!document.querySelector('.side'));
    check();
    const mo = new MutationObserver(check);
    mo.observe(document.body, { childList: true, subtree: true });
    return () => mo.disconnect();
  }, [pathname]);
  useEffect(() => { close(); }, [pathname]); // eslint-disable-line react-hooks/exhaustive-deps

  let user = null;
  try { user = JSON.parse(localStorage.getItem('user')); } catch (e) { /* ignore */ }
  const cls = ({ isActive }) => `navlink ${isActive ? 'on' : ''}`;
  return (
    <header className="topbar">
      {hasSide && (
        <button type="button" className="burger" onClick={toggle}
          aria-label={open ? 'Đóng danh sách trò chuyện' : 'Mở danh sách trò chuyện'} aria-expanded={open}>
          <BurgerIcon />
        </button>
      )}
      <Link to="/" className="brand"><Logo /></Link>
      <nav>
        <NavLink to="/" end className={cls} aria-label="Trò chuyện"><Icon name="chat" size={16} />Trò chuyện</NavLink>
        <NavLink to="/history" className={cls} aria-label="Lịch sử"><Icon name="clock" size={16} />Lịch sử</NavLink>
        <span className="vsep" />
        <span className="avatar-u" title={user?.name}>{(user?.name || user?.email || '?')[0].toUpperCase()}</span>
        <button className="btn small ghost" aria-label="Đăng xuất" onClick={() => { localStorage.clear(); nav('/login'); }}>
          <Icon name="out" size={15} />Đăng xuất
        </button>
      </nav>
      <div className={`drawer-backdrop ${open ? 'show' : ''}`} onClick={close} />
    </header>
  );
}