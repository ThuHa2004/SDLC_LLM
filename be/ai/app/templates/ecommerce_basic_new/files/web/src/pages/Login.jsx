import { useState } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';

export default function Login() {
  const { login, register } = useAuth();
  const nav = useNavigate();
  const loc = useLocation();
  const [mode, setMode] = useState('login');
  const [f, setF] = useState({ fullName: '', email: '', phone: '', password: '' });
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  const submit = async (e) => {
    e.preventDefault(); setErr(''); setBusy(true);
    try {
      const u = mode === 'login' ? await login(f.email, f.password) : await register(f);
      nav(loc.state?.from || (u.role === 'admin' ? '/admin' : '/'), { replace: true });
    } catch (e2) { setErr(e2.message); } finally { setBusy(false); }
  };

  return (
    <div className="container page" style={{ maxWidth: 440 }}>
      <div className="tabs">
        <button className={mode === 'login' ? 'active' : ''} onClick={() => setMode('login')}>Đăng nhập</button>
        <button className={mode === 'register' ? 'active' : ''} onClick={() => setMode('register')}>Tạo tài khoản</button>
      </div>
      <form className="card" onSubmit={submit}>
        {err && <div className="alert error">{err}</div>}
        {mode === 'register' && (<>
          <div className="field"><label htmlFor="fn">Họ và tên</label><input id="fn" required value={f.fullName} onChange={set('fullName')} /></div>
          <div className="field"><label htmlFor="ph">Số điện thoại</label><input id="ph" value={f.phone} onChange={set('phone')} /></div>
        </>)}
        <div className="field"><label htmlFor="em">Email</label><input id="em" type="email" required value={f.email} onChange={set('email')} /></div>
        <div className="field"><label htmlFor="pw">Mật khẩu</label><input id="pw" type="password" required minLength={6} value={f.password} onChange={set('password')} /></div>
        <button className="btn block" disabled={busy}>{mode === 'login' ? 'Đăng nhập' : 'Tạo tài khoản'}</button>
      </form>
    </div>
  );
}
