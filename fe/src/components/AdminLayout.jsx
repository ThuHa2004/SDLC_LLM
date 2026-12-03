import React from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import { Icon, Logo } from './Icon.jsx';
import useDrawer, { BurgerIcon } from './useDrawer.jsx';

export default function AdminLayout({ title, subtitle, actions, children }) {
    const nav = useNavigate();
    const { open, toggle, close } = useDrawer('.adm-side a');
    let user = null;
    try { user = JSON.parse(localStorage.getItem('user')); } catch (e) { /* ignore */ }
    const cls = ({ isActive }) => `adm-link ${isActive ? 'on' : ''}`;
    return (
        <div className="adm">
            {/* Thanh trên cùng — chỉ hiện trên mobile */}
            <div className="mbar">
                <button type="button" className="burger" onClick={toggle}
                    aria-label={open ? 'Đóng menu' : 'Mở menu'} aria-expanded={open}>
                    <BurgerIcon />
                </button>
                <Logo size={28} />
            </div>
            <div className={`drawer-backdrop ${open ? 'show' : ''}`} onClick={close} />
            <aside className={`adm-side ${open ? 'open' : ''}`}>
                <Logo size={30} />
                <span className="tag adm-tag">Admin</span>
                <NavLink to="/admin" end className={cls}><Icon name="grid" />Tổng quan</NavLink>
                <NavLink to="/admin/users" className={cls}><Icon name="users" />Người dùng</NavLink>
                <NavLink to="/admin/conversations" className={cls}><Icon name="chat" />Hội thoại</NavLink>
                <NavLink to="/admin/settings" className={cls}><Icon name="gear" />Cấu hình hệ thống</NavLink>
                <div className="adm-foot">
                    <div className="muted small">{user?.name} · {user?.email}</div>
                    <button className="adm-link" onClick={() => { localStorage.clear(); nav('/login'); }}><Icon name="out" />Đăng xuất</button>
                </div>
            </aside>
            <main className="adm-main">
                <div className="adm-head">
                    <div><h2>{title}</h2>{subtitle && <p className="muted">{subtitle}</p>}</div>
                    {actions}
                </div>
                {children}
            </main>
        </div>
    );
}