// Chuyển dữ liệu run sang dạng an toàn cho người dùng thường. Admin xem bản đầy đủ.
const FRIENDLY = [
  [/hạ tầng|docker|registry|smoke|timeout|i\/o|network|daemon|không gửi được|không bật lại/i,
    'Hệ thống đang gặp sự cố tạm thời khi khởi động bản xem trước. Bạn thử lại sau ít phút nhé.'],
  [/kế hoạch|plan|api_contract|trùng api|api lõi|ngoài plan|file editable/i,
    'Mình chưa xác định được cách sửa phù hợp cho yêu cầu này. Bạn thử mô tả cụ thể hơn hoặc chia nhỏ yêu cầu giúp mình nhé.'],
  [/build|bản vá|lần sửa|vẫn lỗi|không tạo được|không có thay đổi|y hệt/i,
    'Mình đã thử sửa nhưng website chưa chạy ổn. Phiên bản trước vẫn được giữ nguyên, bạn thử mô tả lại yêu cầu nhé.'],
];
const DEFAULT_MSG = 'Mình chưa hoàn thành được yêu cầu này. Bạn thử lại hoặc mô tả cụ thể hơn giúp mình nhé.';

function publicError(raw) {
  if (!raw) return null;
  const text = String(raw);
  for (const [re, msg] of FRIENDLY) if (re.test(text)) return msg;
  return DEFAULT_MSG;
}

function parseJson(v) {
  if (v == null) return null;
  if (typeof v === 'object') return v;
  try { return JSON.parse(v); } catch (_) { return null; }
}

const isAdmin = (user) => user?.role === 'admin';

function forUser(run, user) {
  if (!run) return run;
  if (isAdmin(user)) return { ...run, view: 'admin' };       // admin: giữ nguyên bản đầy đủ
  const out = { ...run, view: 'user' };
  if ('error' in out) out.error = publicError(out.error);
  if ('report' in out) {
    const r = parseJson(out.report);
    // bỏ log Docker, đường dẫn file, chi tiết lỗi; giữ tên ca kiểm thử (viết cho chủ shop) + kết quả
    out.report = r ? {
      ok: !!r.ok, port: r.port ?? null,
      summary: r.summary || null,
      tests: Array.isArray(r.tests) ? r.tests.map((t) => ({ group: t.group, name: t.name, status: t.status })) : [],
    } : null;
  }
  if ('plan' in out) out.plan = null;                          // Plan chứa tên file và hợp đồng API
  return out;
}

const MSG_LEAK = /\bRun\s*#?\d+\b|\b(?:web|api|db)\/[\w./\-]+|`[^`\n]+\.(?:jsx?|tsx?|css|html|json|sql|py)`|\.py:\d+|orchestrator|traceback|docker|smoke|api_contract|hạ tầng|HTTP \d{3}|SMOKE_TEST/i;
const MSG_NEUTRAL = 'Mình đã ghi nhận kết quả xử lý yêu cầu này. Bạn xem trạng thái ở tab “Tiến trình & Preview” nhé.';

// Tin của trợ lý có chi tiết kỹ thuật thì thay bằng câu trung tính (chỉ áp dụng cho user thường)
// Phần "PHÂN TÍCH GIẢI PHÁP" do code dựng từ manifest (có nêu công nghệ như Docker) -> không kiểm tra rò rỉ phần này
const ANALYSIS_MARK = 'PHÂN TÍCH GIẢI PHÁP';

function forUserMessage(m, user) {
  if (isAdmin(user) || !m || m.role !== 'assistant') return m;
  const checked = String(m.content || '').split(ANALYSIS_MARK)[0];
  if (!MSG_LEAK.test(checked)) return m;
  return { ...m, content: MSG_NEUTRAL };
}

// Bổ sung URL preview công khai cho Run.
async function forUserWithPreview(run, user) {
  if (!run) return run;

  const out = forUser(run, user);

  out.preview_url = null;

  if (run.status !== 'running' || !run.port) {
    return out;
  }

  try {
    const domainManager = require('../services/domainManager');

    out.preview_url =
      await domainManager.getActivePreviewUrl(run.id);

  } catch (err) {
    console.error(
      `[preview-api] run_${run.id}:`,
      err.message
    );
  }

  return out;
}

module.exports = {
  forUser,
  forUserWithPreview,
  publicError,
  isAdmin,
  forUserMessage
};