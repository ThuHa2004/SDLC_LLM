// Lịch sử tạo web cho NGƯỜI DÙNG: nhóm theo website (hội thoại), mỗi website liệt kê mọi lần tạo/sửa.
// Không trả mã run, template, cổng hay lỗi kỹ thuật (chỉ câu lỗi thân thiện).
const pool = require('../db');
const { publicError } = require('../utils/publicRun');
const domainManager = require('./domainManager');

const IN_PROGRESS = ['queued', 'planning', 'coding', 'testing', 'starting'];
const parse = (v) => { if (!v) return {}; if (typeof v === 'object') return v; try { return JSON.parse(v); } catch (_) { return {}; } };
// Kết quả của 1 lần: đang xử lý / thành công / không thành công
const result = (status) => (IN_PROGRESS.includes(status) ? 'working' : status === 'failed' ? 'failed' : 'done');

// Tên website: site_name trong Spec đã xác nhận mới nhất, không có thì dùng tiêu đề hội thoại
function siteName(spec, title) {
  const name = String(spec.site_name || '').trim();
  if (name) return name;
  const t = String(title || '').trim();
  return t ? (t.length > 50 ? `${t.slice(0, 50).trimEnd()}…` : t) : 'Website chưa đặt tên';
}

async function forUser(userId, conversationId = null) {
  const [convs] = await pool.query(
    `SELECT c.id, c.title, c.created_at, c.updated_at,
       (SELECT s.content FROM specs s WHERE s.conversation_id=c.id
        ORDER BY (COALESCE(JSON_UNQUOTE(JSON_EXTRACT(s.content,'$.site_name')),'') <> '') DESC,
                 (s.status='confirmed') DESC, s.id DESC LIMIT 1) AS spec
     FROM conversations c
     WHERE c.user_id=? ${conversationId ? 'AND c.id=?' : ''} AND EXISTS (SELECT 1 FROM runs r WHERE r.conversation_id=c.id)`,
    conversationId ? [userId, conversationId] : [userId]);
  if (!convs.length) return [];
  const ids = convs.map((c) => c.id);
  const [runs] = await pool.query(
    `SELECT id, conversation_id, request, status, port, error, started_at, finished_at FROM runs
     WHERE conversation_id IN (?) ORDER BY id`, [ids]);
  // Lần sửa cũ (trước khi có cột request): lấy tin nhắn người dùng gần nhất trước lúc bắt đầu
  const [msgs] = await pool.query(
    `SELECT conversation_id, content, created_at FROM messages
     WHERE conversation_id IN (?) AND role='user' ORDER BY id`, [ids]);

  const sites = await Promise.all(convs.map(async(c) => {
    const spec = parse(c.spec);
    const mine = runs.filter((r) => r.conversation_id === c.id);
    const attempts = mine.map((r, i) => {
      let request = r.request;
      if (!request && i > 0) {
        const before = msgs.filter((m) => m.conversation_id === c.id && new Date(m.created_at) <= new Date(r.started_at));
        request = before.length ? before[before.length - 1].content : '';
      }
      const res = result(r.status);
      return {
        id: r.id,                          // chỉ dùng làm đường dẫn "Xem chi tiết", giao diện không hiển thị
        no: i + 1,
        kind: i === 0 ? 'create' : 'revise',
        request: i === 0 ? '' : String(request || '').slice(0, 500),
        result: res,
        live: r.status === 'running',
        message: res === 'failed' ? publicError(r.error) : null,
        started_at: r.started_at,
        finished_at: r.finished_at,
      };
    });
    const running = mine.filter(r => r.status === 'running');

    let live = running[running.length - 1] || null;
    let previewUrl = null;

    // Tìm đúng Run đang sở hữu định tuyến công khai.
    for (const candidate of [...running].reverse()) {
      try {
        const url = await domainManager
          .getActivePreviewUrl(candidate.id);

        if (url) {
          live = candidate;
          previewUrl = url;
          break;
        }
      } catch (err) {
        console.error(
          `[history-preview] run_${candidate.id}:`,
          err.message
        );
      }
    }

    const last = attempts[attempts.length - 1];
    return {
      conversation_id: c.id,
      name: siteName(spec, c.title),
      tagline: spec.tagline || '',
      created_at: c.created_at,
      updated_at: last?.started_at || c.updated_at,
      live: !!live,
      port: live?.port || null,           // để nút "Mở website"
      preview_url: previewUrl,
      working: attempts.some((a) => a.result === 'working'),
      versions: attempts.filter((a) => a.result !== 'failed').length,
      attempts: attempts.reverse(),        // mới nhất trước
    };
  }));
  return sites.sort((a, b) => new Date(b.updated_at) - new Date(a.updated_at));
}

module.exports = { forUser, siteName };
