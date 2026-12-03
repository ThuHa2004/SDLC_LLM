import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import AdminLayout from '../../components/AdminLayout.jsx';
import { Icon } from '../../components/Icon.jsx';
import { get, put, del, errMsg } from '../../api/client.js';

export default function AdminUsers() {
    const [users, setUsers] = useState([]);
    const [q, setQ] = useState('');
    const [err, setErr] = useState('');
    const [msg, setMsg] = useState('');
    const [toDel, setToDel] = useState(null);      // người dùng đang chờ xác nhận xóa
    const [typed, setTyped] = useState('');
    const [deleting, setDeleting] = useState(false);
    const me = JSON.parse(localStorage.getItem('user') || '{}');
    const load = () => get('/admin/users').then(setUsers).catch((e) => setErr(errMsg(e)));
    useEffect(() => { load(); }, []);

    const setRole = async (u, role) => {
        setErr('');
        try { await put(`/admin/users/${u.id}/role`, { role }); load(); } catch (e) { setErr(errMsg(e)); }
    };
    const askDelete = (u) => { setToDel(u); setTyped(''); setErr(''); setMsg(''); };
    const doDelete = async () => {
        setDeleting(true); setErr('');
        try {
            await del(`/admin/users/${toDel.id}`);
            setMsg(`Đã xóa người dùng ${toDel.name || toDel.email} cùng ${toDel.conversations} hội thoại và ${toDel.runs} lần tạo web.`);
            setToDel(null); load();
        } catch (e) { setErr(errMsg(e)); setToDel(null); } finally { setDeleting(false); }
    };
    const list = users.filter((u) => `${u.name} ${u.email}`.toLowerCase().includes(q.toLowerCase()));

    return (
        <AdminLayout title="Quản lý người dùng" subtitle="Xem ai đã tạo bao nhiêu hội thoại và web.">
            {err && <div className="error" role="alert">{err}</div>}
            {msg && <div className="set-ok" role="status">{msg}</div>}
            <div className="field"><Icon name="search" /><input aria-label="Tìm kiếm" placeholder="Tìm theo tên hoặc email" value={q} onChange={(e) => setQ(e.target.value)} /></div>
            <table className="tbl">
                <thead><tr><th>Người dùng</th><th>Vai trò</th><th>Hội thoại</th><th>Run</th><th></th></tr></thead>
                <tbody>
                    {list.map((u) => (
                        <tr key={u.id}>
                            <td><div className="who"><span className="avatar-u">{u.name?.[0]?.toUpperCase()}</span><div><b>{u.name}</b>{!!u.google && <span className="tag gtag" title={u.has_password ? 'Đăng nhập bằng mật khẩu hoặc Google' : 'Chỉ đăng nhập bằng Google'}>Google</span>}<div className="muted small">{u.email}</div></div></div></td>
                            <td>
                                <select aria-label="Vai trò" value={u.role} disabled={u.id === me.id} onChange={(e) => setRole(u, e.target.value)} className="sel-role">
                                    <option value="user">user</option><option value="admin">admin</option>
                                </select>
                            </td>
                            <td>{u.conversations}</td><td>{u.runs}</td>
                            <td>
                                <div className="row" style={{ marginTop: 0, flexWrap: 'nowrap' }}>
                                    <Link to={`/admin/conversations?user_id=${u.id}`}>Xem hội thoại</Link>
                                    {u.id !== me.id && (
                                        <button type="button" className="btn small danger" onClick={() => askDelete(u)}
                                            aria-label={`Xóa ${u.email}`}><Icon name="trash" size={14} />Xóa</button>
                                    )}
                                </div>
                            </td>
                        </tr>
                    ))}
                </tbody>
            </table>

            {toDel && (
                <div className="modal-back" onClick={() => !deleting && setToDel(null)}>
                    <div className="modal" role="dialog" aria-modal="true" aria-labelledby="del-title" onClick={(e) => e.stopPropagation()}>
                        <h3 id="del-title">Xóa người dùng {toDel.name}?</h3>
                        <p>Thao tác này <b>không thể hoàn tác</b>. Sẽ xóa vĩnh viễn:</p>
                        <ul>
                            <li>Tài khoản <b>{toDel.email}</b>{toDel.role === 'admin' ? ' (quản trị viên)' : ''}. Người này bị đăng xuất ngay.</li>
                            <li>{toDel.conversations} hội thoại cùng tin nhắn và yêu cầu (Spec).</li>
                            <li>{toDel.runs} lần tạo web: web xem trước đang chạy sẽ tắt; mã nguồn và dữ liệu của các web đó bị xóa.</li>
                        </ul>
                        <label className="small">Gõ email <b>{toDel.email}</b> để xác nhận</label>
                        <input autoFocus value={typed} onChange={(e) => setTyped(e.target.value)} placeholder={toDel.email} />
                        <div className="row" style={{ justifyContent: 'flex-end' }}>
                            <button type="button" className="btn ghost" disabled={deleting} onClick={() => setToDel(null)}>Hủy</button>
                            <button type="button" className="btn danger" disabled={deleting || typed.trim().toLowerCase() !== toDel.email.toLowerCase()} onClick={doDelete}>
                                <Icon name="trash" size={14} />{deleting ? 'Đang xóa…' : 'Xóa vĩnh viễn'}
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </AdminLayout>
    );
}