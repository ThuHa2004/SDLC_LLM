import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import Header from '../components/Header.jsx';
import ChatBox from '../components/ChatBox.jsx';
import SpecEditor from '../components/SpecEditor.jsx';
import ProgressBar from '../components/ProgressBar.jsx';
import TestReport from '../components/TestReport.jsx';
import PreviewFrame from '../components/PreviewFrame.jsx';
import { Icon } from '../components/Icon.jsx';
import { get, post, put, del, errMsg, downloadZip } from '../api/client.js';

const FINISHED = ['failed', 'stopped', 'ready'];

export default function ChatPage() {
  const { id } = useParams();
  const nav = useNavigate();
  const [convs, setConvs] = useState([]);
  const [messages, setMessages] = useState([]);
  const [spec, setSpec] = useState(null);
  const [ready, setReady] = useState(false);
  const [missing, setMissing] = useState([]);   // thông tin trợ lý còn cần hỏi
  const [run, setRun] = useState(null);
  const [tab, setTab] = useState('spec');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  // Hội thoại vừa tạo trong send(): bỏ qua lần nạp đầu để không xóa tin nhắn đang hiển thị
  const justCreated = useRef(null);
  const [isSidebarOpen, setIsSidebarOpen] = useState(true); // Thêm dòng này

  // Chế độ bảo trì do admin bật trong Cấu hình hệ thống
  const [notice, setNotice] = useState('');
  useEffect(() => {
    const load = () => get('/auth/config').then((c) => setNotice(c.maintenance ? c.maintenance_message : '')).catch(() => { });
    load();
    const t = setInterval(load, 60000);
    return () => clearInterval(t);
  }, []);

  const loadList = useCallback(() => get('/conversations').then(setConvs).catch(() => { }), []);
  useEffect(() => { loadList(); }, [loadList]);

  // Nạp hội thoại + spec + run gần nhất của hội thoại này
  useEffect(() => {
    setErr(''); setRun(null); setTab('spec'); setMissing([]);
    if (!id) { setMessages([]); setSpec(null); setReady(false); return; }
    if (justCreated.current === String(id)) { justCreated.current = null; return; }
    get(`/conversations/${id}`).then((d) => {
      setMessages(d.messages);
      setSpec(d.spec);
      setReady(['spec_ready', 'generating', 'done'].includes(d.conversation.status));
      if (d.run) {
        setTab('run');
        // /runs/:id còn tự sửa trạng thái nếu container đã tắt (hiện nút "Bật lại web")
        get(`/runs/${d.run.id}`).then(setRun).catch(() => setRun(d.run));
      }
    }).catch((e) => setErr(errMsg(e)));
  }, [id]);

  // Theo dõi tiến trình tạo web
  useEffect(() => {
    if (!run || FINISHED.includes(run.status)) return undefined;
    if (run.status === 'running' && !run.current_agent) return undefined;
    const t = setInterval(() => get(`/runs/${run.id}`).then(setRun).catch(() => { }), 3000);
    return () => clearInterval(t);
  }, [run]);

  const send = async (text) => {
    setErr(''); setBusy(true);
    try {
      let cid = id;
      if (!cid) {
        const c = await post('/conversations', {});
        cid = c.id;
        justCreated.current = String(cid);
        nav(`/c/${cid}`, { replace: true });
      }
      setMessages((m) => [...m, { role: 'user', content: text }]);
      const r = await post(`/conversations/${cid}/messages`, { content: text });
      setMessages((m) => [...m, { role: 'assistant', content: r.reply }]);
      if (r.spec) setSpec(r.spec);
      setReady(r.ready);
      setMissing(r.missing || []);
      if (r.action === 'revise' && r.run_id) {
        setRun({ id: r.run_id, status: 'queued', current_agent: 'planner', view: 'user' });
        setTab('run');
      }
      if (r.ready) setTab('spec');
      loadList();
    } catch (e) { setErr(errMsg(e)); } finally { setBusy(false); }
  };

  const saveSpec = async (content) => {
    setBusy(true);
    try { setSpec(await put(`/specs/${spec.id}`, { content })); setReady(true); } catch (e) { setErr(errMsg(e)); } finally { setBusy(false); }
  };

  const confirmAndGenerate = async (edited) => {
    setErr(''); setBusy(true);
    try {
      let s = spec;
      if (edited) s = await put(`/specs/${spec.id}`, { content: edited });
      await post(`/specs/${s.id}/confirm`);
      setSpec({ ...s, status: 'confirmed' });
      const r = await post('/generate', { conversation_id: Number(id) });
      setRun({ id: r.run_id, status: 'queued', current_agent: 'planner' });
      setTab('run');
    } catch (e) { setErr(errMsg(e)); } finally { setBusy(false); }
  };

  const stop = async () => {
    try { await post(`/generate/${run.id}/stop`); setRun(await get(`/runs/${run.id}`)); } catch (e) { setErr(errMsg(e)); }
  };
  const restart = async () => {
    setErr(''); setBusy(true);
    try { await post(`/generate/${run.id}/start`); setRun(await get(`/runs/${run.id}`)); } catch (e) { setErr(errMsg(e)); } finally { setBusy(false); }
  };
  const removeConv = async (cid) => {
    if (!confirm('Xóa cuộc trò chuyện này?')) return;
    await del(`/conversations/${cid}`);
    if (String(cid) === String(id)) nav('/');
    loadList();
  };

  const showPreview = run && run.status === 'running' && run.port;

  return (
  <div className="app">
    <Header />
    
    {/* Nút Toggle Sidebar (có thể đặt góc trên cùng bên trái) */}
    <button 
      className="toggle-sidebar-btn" 
      onClick={() => setIsSidebarOpen(!isSidebarOpen)}
      style={{ position: 'absolute', top: '10px', left: '10px', zIndex: 100 }}
    >
      <Icon name={isSidebarOpen ? "close" : "menu"} size={20} />
    </button>

    <div className="layout">
      {/* Cập nhật class cho Sidebar dựa vào state */}
      <aside className={`side ${isSidebarOpen ? '' : 'collapsed'}`} style={{ display: isSidebarOpen ? 'flex' : 'none' }}>
        <button className="btn" onClick={() => nav('/')}><Icon name="plus" size={16} />Cuộc trò chuyện mới</button>
        <div className="side-title">Gần đây</div>
        <div className="conv-list">
        {convs.map((c) => (
          <div key={c.id} className={`conv ${String(c.id) === String(id) ? 'sel' : ''}`}>
            <Link to={`/c/${c.id}`}>
              <Icon name="chat" size={16} />
              <span style={{ marginLeft: '8px' }}>{c.title}</span>
            </Link>
            
            {/* Nút X: Chặn nổi bọt sự kiện và gọi hàm removeConv */}
            <button 
              className="x" 
              onClick={(e) => { 
                e.preventDefault(); 
                e.stopPropagation(); 
                removeConv(c.id); 
              }} 
              title="Xóa dự án" 
              aria-label="Xóa cuộc trò chuyện"
            >
              ✕
            </button>
          </div>
        ))}
      </div>
      
      </aside>

      <main className="center">
        {notice && <div className="set-banner" role="status">{notice}</div>}
        <ChatBox messages={messages} onSend={send} busy={busy} />
        {err && <div className="error pad" role="alert">{err}</div>}
      </main>

      <section className="right">
        <div className="tabs">
          <button className={tab === 'spec' ? 'on' : ''} onClick={() => setTab('spec')}>Yêu cầu</button>
          <button className={tab === 'run' ? 'on' : ''} onClick={() => setTab('run')} disabled={!run}>Tiến trình & Preview</button>
        </div>
        
        {/* LOGIC MỚI: Chỉ hiển thị SpecEditor khi 'ready' là true, ngược lại hiển thị thông báo */}
        {tab === 'spec' && (
          ready ? (
            <SpecEditor spec={spec} ready={ready} busy={busy} onSave={saveSpec} onConfirm={confirmAndGenerate} />
          ) : (
            <div className="waiting-spec-msg" style={{ padding: '40px 20px', textAlign: 'center', color: '#666' }}>
              <h3>Hệ thống đang thu thập thông tin</h3>
              <p>Hãy tiếp tục trò chuyện với AI ở khung bên trái. Bảng yêu cầu sẽ tự động xuất hiện khi hệ thống thu thập đủ thông tin để tạo website.</p>
              {missing.length > 0 && (
                <div style={{ textAlign: 'left', marginTop: 16 }}>
                  <strong>Trợ lý sẽ hỏi thêm về:</strong>
                  <ul>{missing.map((m) => <li key={m}>{m}</li>)}</ul>
                </div>
              )}
            </div>
          )
        )}

        {tab === 'run' && run && (
          <div className="pad">
            <ProgressBar run={run} />
            <TestReport run={run} />
            {showPreview && <PreviewFrame port={run.port} />}
            <div className="row">
              {run.status === 'running' && <button className="btn small ghost" onClick={stop}><Icon name="power" size={15} />Tắt web</button>}
              {run.status === 'stopped' && <button className="btn small" onClick={restart} disabled={busy}><Icon name="play" size={14} />Bật lại web</button>}
              <button className="btn small ghost" onClick={() => downloadZip(run.id).catch((e) => setErr(errMsg(e)))} disabled={!['running', 'stopped'].includes(run.status)} title="Mã nguồn đầy đủ kèm hướng dẫn cài đặt và sử dụng"><Icon name="dl" size={15} />Tải mã nguồn & hướng dẫn</button>
              <Link className="btn small ghost" to={`/runs/${run.id}`}><Icon name="code" size={15} />Xem file</Link>
            </div>
          </div>
        )}
      </section>
    </div>
  </div>
);

//   return (
//     <div className="app">
//       <Header />
//       <div className="layout">
//         <aside className="side">
//           <button className="btn" onClick={() => nav('/')}><Icon name="plus" size={16} />Cuộc trò chuyện mới</button>
//           <div className="side-title">Gần đây</div>
//           <div className="conv-list">
//             {convs.map((c) => (
//               <div key={c.id} className={`conv ${String(c.id) === String(id) ? 'sel' : ''}`}>
//                 <Link to={`/c/${c.id}`}><Icon name="chat" size={16} /><span>{c.title}</span></Link>
//                 <button className="x" onClick={() => removeConv(c.id)} title="Xóa" aria-label="Xóa cuộc trò chuyện"><Icon name="trash" size={14} /></button>
//               </div>
//             ))}
//           </div>
//         </aside>

//         <main className="center">
//           <ChatBox messages={messages} onSend={send} busy={busy} />
//           {err && <div className="error pad" role="alert">{err}</div>}
//         </main>

//         <section className="right">
//           <div className="tabs">
//             <button className={tab === 'spec' ? 'on' : ''} onClick={() => setTab('spec')}>Yêu cầu</button>
//             <button className={tab === 'run' ? 'on' : ''} onClick={() => setTab('run')} disabled={!run}>Tiến trình & Preview</button>
//           </div>
//           {tab === 'spec' && <SpecEditor spec={spec} ready={ready} busy={busy} onSave={saveSpec} onConfirm={confirmAndGenerate} />}
//           {tab === 'run' && run && (
//             <div className="pad">
//               <ProgressBar run={run} />
//               {showPreview && <PreviewFrame port={run.port} />}
//               <div className="row">
//                 {run.status === 'running' && <button className="btn small ghost" onClick={stop}><Icon name="power" size={15} />Tắt web</button>}
//                 {run.status === 'stopped' && <button className="btn small" onClick={restart} disabled={busy}><Icon name="play" size={14} />Bật lại web</button>}
//                 <button className="btn small ghost" onClick={() => downloadZip(run.id)} disabled={!['running', 'stopped', 'failed', 'ready'].includes(run.status)}><Icon name="dl" size={15} />Tải ZIP</button>
//                 <Link className="btn small ghost" to={`/runs/${run.id}`}><Icon name="code" size={15} />Xem file</Link>
//               </div>
//             </div>
//           )}
//         </section>
//       </div>
//     </div>
//   );
}
