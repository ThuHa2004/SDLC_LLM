import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { get, post, errMsg } from '../api/client.js';
import { Icon, Logo, BotAvatar, UserAvatar } from '../components/Icon.jsx';

export default function LoginPage() {
  const nav = useNavigate();
  const [mode, setMode] = useState('login');
  const [f, setF] = useState({ name: '', email: '', password: '' });
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  // Admin có thể tắt đăng ký / bật bảo trì (Cấu hình hệ thống)
  const [cfg, setCfg] = useState({ allow_registration: true, maintenance: false });
  useEffect(() => { get('/auth/config').then(setCfg).catch(() => { }); }, []);
  useEffect(() => { if (!cfg.allow_registration && mode === 'register') setMode('login'); }, [cfg, mode]);

  const done = (d) => {
    localStorage.setItem('token', d.token);
    localStorage.setItem('user', JSON.stringify(d.user));
    nav(d.user?.role === 'admin' ? '/admin' : '/', { replace: true });
  };

  // Nút "Đăng nhập với Google" (Google Identity Services) — chỉ hiện khi admin đã bật và nhập Client ID
  const gBtn = useRef(null);
  useEffect(() => {
    const clientId = cfg.google_client_id;
    if (!clientId || !gBtn.current) return;
    const render = () => {
      window.google.accounts.id.initialize({
        client_id: clientId,
        callback: async ({ credential }) => {
          setErr(''); setBusy(true);
          try { done(await post('/auth/google', { credential })); } catch (ex) { setErr(errMsg(ex)); } finally { setBusy(false); }
        },
      });
      window.google.accounts.id.renderButton(gBtn.current, {
        theme: 'outline', size: 'large', text: 'signin_with', shape: 'rectangular', locale: 'vi',
        width: Math.min(gBtn.current.offsetWidth || 360, 400),
      });
    };
    if (window.google?.accounts?.id) { render(); return; }
    let tag = document.getElementById('gsi-script');
    if (!tag) {
      tag = document.createElement('script');
      tag.id = 'gsi-script'; tag.src = 'https://accounts.google.com/gsi/client'; tag.async = true;
      document.head.appendChild(tag);
    }
    tag.addEventListener('load', render);
    tag.addEventListener('error', () => setErr('Không tải được dịch vụ đăng nhập Google. Kiểm tra kết nối mạng.'));
    return () => tag.removeEventListener('load', render);
  }, [cfg.google_client_id]);

  const submit = async (e) => {
    e.preventDefault();
    setErr(''); setBusy(true);
    try {
      const d = await post(mode === 'login' ? '/auth/login' : '/auth/register', f);
      done(d);
    } catch (ex) { setErr(errMsg(ex)); } finally { setBusy(false); }
  };

  return (
    <div className="auth-split">
      <div className="auth-form">
        <form onSubmit={submit}>
          <Logo size={40} />
          <h1>{mode === 'login' ? 'Chào mừng trở lại' : 'Tạo tài khoản'}</h1>
          <p className="muted">Trò chuyện để AI tạo website bán hàng cho bạn.</p>
          {cfg.maintenance && <div className="set-banner" role="status">{cfg.maintenance_message}</div>}
          {mode === 'register' && (
            <div className="field"><Icon name="user" /><input aria-label="Họ tên" placeholder="Họ tên" value={f.name} onChange={set('name')} /></div>
          )}
          <div className="field"><Icon name="mail" /><input aria-label="Email" type="email" placeholder="Email" required value={f.email} onChange={set('email')} /></div>
          <div className="field"><Icon name="lock" /><input aria-label="Mật khẩu" type="password" placeholder="Mật khẩu (từ 6 ký tự)" required minLength={6} value={f.password} onChange={set('password')} /></div>
          {err && <div className="error" role="alert">{err}</div>}
          <button className="btn lg" disabled={busy}>{mode === 'login' ? 'Đăng nhập' : 'Đăng ký'}</button>
          {cfg.google_client_id && (
            <>
              <div className="or"><span>hoặc</span></div>
              <div ref={gBtn} className="gbtn" />
            </>
          )}
          {cfg.allow_registration ? (
            <button type="button" className="btn ghost lg" onClick={() => setMode(mode === 'login' ? 'register' : 'login')}>
              {mode === 'login' ? 'Chưa có tài khoản? Đăng ký' : 'Đã có tài khoản? Đăng nhập'}
            </button>
          ) : <p className="muted small">Hệ thống hiện chưa mở đăng ký. Liên hệ quản trị viên để được cấp tài khoản.</p>}
        </form>
      </div>
      <div className="auth-art" aria-hidden="true">
        <div className="art-card">
          <div className="msg user"><div className="bubble">Tôi muốn web bán cà phê rang xay</div><UserAvatar /></div>
          <div className="msg assistant"><BotAvatar /><div className="bubble">Tuyệt! Cửa hàng của bạn tên là gì?</div></div>
          <div className="art-run"><Icon name="bolt" size={20} /><span>AI đang viết code…</span></div>
        </div>
        <div className="art-steps"><span>Lên kế hoạch</span><span>Viết code</span><span>Chạy web</span></div>
      </div>
    </div>
  );
}