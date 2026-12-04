// Domain Manager
// Quản lý tên miền và định tuyến Preview cho website con.

const fs = require('fs').promises;
const path = require('path');
const { execFile } = require('child_process');
const { promisify } = require('util');
const crypto = require('crypto');

const pool = require('../db');
const specs = require('../models/specModel');
const settings = require('./settings');

const execFileAsync = promisify(execFile);

const DOMAIN = process.env.PREVIEW_PUBLIC_DOMAIN || '';
const ROUTES_DIR = process.env.PREVIEW_ROUTES_DIR || '';
const PROXY_CONTAINER =
  process.env.PREVIEW_PROXY_CONTAINER || 'preview-proxy';

const RESERVED = new Set([
  'www',
  'admin',
  'api',
  'mail',
  'studio',
  'auth',
  'preview',
  'ftp',
  'ns1',
  'ns2',
  'test',
  'demo-shop'
]);

// Tuần tự hóa thao tác định tuyến trong Data Service.
let routeQueue = Promise.resolve();

function serialize(task) {
  const next = routeQueue.then(task);
  routeQueue = next.catch(() => {});
  return next;
}

// Kiểm tra cấu hình môi trường.
function assertConfig() {
  if (
    !DOMAIN ||
    !/^[a-z0-9.-]+$/.test(DOMAIN) ||
    !ROUTES_DIR ||
    !path.isAbsolute(ROUTES_DIR)
  ) {
    throw new Error('Preview domain config is invalid');
  }
}

// Kiểm tra ID hợp lệ.
function validId(value) {
  const id = Number(value);

  if (!Number.isSafeInteger(id) || id <= 0) {
    throw new Error('Invalid ID');
  }

  return id;
}

// Chuẩn hóa tên website thành slug.
function normalizeSlug(value) {
  let slug = String(value || '')
    .trim()
    .toLowerCase()
    .replace(/đ/g, 'd')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 55)
    .replace(/-+$/g, '');

  if (!slug) slug = 'website';

  if (RESERVED.has(slug)) {
    slug = `web-${slug}`;
  }

  return slug;
}

// Kiểm tra slug trước khi đưa vào Nginx.
function validateSlug(slug) {
  if (
    typeof slug !== 'string' ||
    slug.length > 63 ||
    !/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(slug) ||
    RESERVED.has(slug)
  ) {
    throw new Error('Invalid preview slug');
  }

  return slug;
}

// Tạo URL từ slug đã được kiểm tra.
function getPreviewUrl(slug) {
  assertConfig();

  return `https://${validateSlug(slug)}.${DOMAIN}`;
}

// Lấy tên website từ Spec tương ứng với Run.
async function getSiteName(runId) {
  runId = validId(runId);

  const [rows] = await pool.query(
    `SELECT r.spec_id, r.conversation_id, c.title
     FROM runs r
     JOIN conversations c ON c.id = r.conversation_id
     WHERE r.id = ?`,
    [runId]
  );

  const row = rows[0];

  if (!row) {
    throw new Error('Run not found');
  }

  const spec = row.spec_id
    ? await specs.get(row.spec_id)
    : null;

  const name = String(
    spec?.content?.site_name || row.title || 'website'
  ).trim();

  return {
    conversationId: row.conversation_id,
    name
  };
}

// Cấp slug duy nhất cho Conversation.
// Nếu đã có slug thì giữ nguyên khi Feedback.
async function ensureSlug(conversationId, siteName) {
  conversationId = validId(conversationId);

  const base = normalizeSlug(siteName);

  for (let i = 1; i <= 1000; i++) {
    const [rows] = await pool.query(
      `SELECT preview_slug
       FROM conversations
       WHERE id = ?`,
      [conversationId]
    );

    if (!rows.length) {
      throw new Error('Conversation not found');
    }

    if (rows[0].preview_slug) {
      return validateSlug(rows[0].preview_slug);
    }

    const suffix = i === 1 ? '' : `-${i}`;

    const candidate =
      base.slice(0, 63 - suffix.length)
        .replace(/-+$/g, '') + suffix;

    try {
      const [result] = await pool.query(
        `UPDATE conversations
         SET preview_slug = ?
         WHERE id = ?
           AND preview_slug IS NULL`,
        [candidate, conversationId]
      );

      if (result.affectedRows === 1) {
        return candidate;
      }

      // Một request khác có thể đã cấp slug.
      // Vòng lặp tiếp theo sẽ đọc lại Database.
    } catch (err) {
      // UNIQUE trong MySQL ngăn cấp trùng slug.
      if (err.code !== 'ER_DUP_ENTRY') {
        throw err;
      }
    }
  }

  throw new Error('Cannot allocate preview slug');
}

// Cấp slug dựa trên Run.
async function ensureSlugForRun(runId) {
  const { conversationId, name } =
    await getSiteName(runId);

  const slug = await ensureSlug(
    conversationId,
    name
  );

  return {
    conversationId,
    slug,
    url: getPreviewUrl(slug)
  };
}

// Kiểm tra port thuộc phạm vi Preview cho phép.
async function validatePort(value) {
  const port = Number(value);
  const s = await settings.all();

  const min = Number(s['preview.port_min']);
  const max = Number(s['preview.port_max']);

  if (
    !Number.isInteger(port) ||
    !Number.isInteger(min) ||
    !Number.isInteger(max) ||
    port < 1 ||
    port > 65535 ||
    port < min ||
    port > max
  ) {
    throw new Error('Invalid preview port');
  }

  return port;
}

// Sinh cấu hình từ template cố định.
// Không sử dụng cấu hình Nginx do AI sinh.
function renderConfig(slug, port) {
  validateSlug(slug);

  return `
server {
    listen 127.0.0.1:9000;

    server_name ${slug}.${DOMAIN};

    location / {
        proxy_pass http://127.0.0.1:${port};

        proxy_http_version 1.1;

        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto https;
        proxy_set_header X-Forwarded-Host $host;

        proxy_connect_timeout 10s;
        proxy_send_timeout 120s;
        proxy_read_timeout 120s;
    }
}
`.trim() + '\n';
}

// Kiểm tra và reload Nginx.
async function reloadProxy() {
  await execFileAsync(
    'docker',
    ['exec', PROXY_CONTAINER, 'nginx', '-t'],
    { timeout: 15000 }
  );

  await execFileAsync(
    'docker',
    ['exec', PROXY_CONTAINER, 'nginx', '-s', 'reload'],
    { timeout: 15000 }
  );
}

// Đường dẫn file cấu hình theo Conversation.
function routeFile(conversationId) {
  assertConfig();

  return path.join(
    ROUTES_DIR,
    `conv_${validId(conversationId)}.conf`
  );
}

// Ghi file nguyên tử để Nginx không đọc file đang ghi dở.
async function atomicWrite(file, content) {
  const temp = `${file}.${crypto.randomUUID()}.tmp`;

  try {
    await fs.writeFile(temp, content, {
      mode: 0o644,
      flag: 'wx'
    });

    await fs.rename(temp, file);
  } finally {
    await fs.rm(temp, { force: true });
  }
}

async function readExisting(file) {
  try {
    return await fs.readFile(file, 'utf8');
  } catch (err) {
    if (err.code === 'ENOENT') return null;
    throw err;
  }
}

// Thay đổi file định tuyến và rollback nếu reload lỗi.
// Chỉ được gọi bên trong hàng đợi serialize().
async function applyRoute(file, content) {
  const previous = await readExisting(file);

  try {
    if (content === null) {
      await fs.rm(file, { force: true });
    } else {
      await atomicWrite(file, content);
    }

    await reloadProxy();
  } catch (err) {
    // Khôi phục cấu hình trước khi thay đổi.
    if (previous === null) {
      await fs.rm(file, { force: true });
    } else {
      await atomicWrite(file, previous);
    }

    try {
      await reloadProxy();
    } catch (rollbackError) {
      console.error(
        '[domain] Rollback reload failed:',
        rollbackError.message
      );
    }

    throw err;
  }
}

// Kiểm tra container web thực tế có thuộc Run này
// và có đang sử dụng đúng port được cấp hay không.
async function verifyRunPort(runId, port) {
  runId = validId(runId);
  port = await validatePort(port);

  const { stdout } = await execFileAsync(
    'docker',
    [
      'ps',
      '-q',
      '--filter',
      `label=com.docker.compose.project=run_${runId}`,
      '--filter',
      'label=com.docker.compose.service=web',
      '--filter',
      'status=running'
    ],
    { timeout: 15000 }
  );

  const ids = stdout.trim().split(/\s+/).filter(Boolean);

  if (ids.length !== 1) {
    throw new Error('Expected exactly one running web container');
  }

  const result = await execFileAsync(
    'docker',
    [
      'inspect',
      '--format',
      '{{json .NetworkSettings.Ports}}',
      ids[0]
    ],
    { timeout: 15000 }
  );

  const mappings = JSON.parse(result.stdout);

  const bindings = mappings['80/tcp'] || [];

  const matched = bindings.some(
    binding => Number(binding.HostPort) === port
  );

  if (!matched) {
    throw new Error('Preview port does not belong to this run');
  }

  return true;
}

async function getRunRoute(runId) {
  runId = validId(runId);

  const [rows] = await pool.query(
    `SELECT
        r.id AS run_id,
        r.status AS run_status,
        r.port AS run_port,
        c.id AS conversation_id,
        c.preview_port,
        c.preview_slug,
        c.preview_route_status,
        c.preview_active_run_id
     FROM runs r
     JOIN conversations c
       ON c.id = r.conversation_id
     WHERE r.id = ?`,
    [runId]
  );

  if (!rows.length) {
    throw new Error('Run not found');
  }

  return rows[0];
}

async function getActivePreviewUrl(runId) {
  const route = await getRunRoute(runId);

  if (
    route.run_status !== 'running' ||
    route.preview_route_status !== 'active' ||
    Number(route.preview_active_run_id) !== Number(runId) ||
    !route.preview_slug ||
    !route.run_port ||
    Number(route.run_port) !== Number(route.preview_port)
  ) {
    return null;
  }

  return getPreviewUrl(route.preview_slug);
}

// Kiểm tra Run có sở hữu port của Conversation.
async function assertRouteOwnership(runId) {
  runId = validId(runId);

  const route = await getRunRoute(runId);

  if (route.run_status !== 'running') {
    throw new Error('Run is not running');
  }

  const port = await validatePort(route.run_port);

  if (port !== Number(route.preview_port)) {
    throw new Error('Run port differs from conversation port');
  }

  // Không cho phép Conversation khác giữ cùng port.
  const [conflicts] = await pool.query(
    `SELECT id
     FROM conversations
     WHERE preview_port = ?
       AND id <> ?`,
    [port, route.conversation_id]
  );

  if (conflicts.length) {
    throw new Error('Preview port ownership conflict');
  }

  // Kiểm tra container Docker thực tế.
  await verifyRunPort(runId, port);

  return {
    ...route,
    port
  };
}

// Đăng ký tên miền công khai cho Run.
async function registerRoute(runId) {
  return serialize(async () => {
    assertConfig();

    runId = validId(runId);

    const route = await assertRouteOwnership(runId);

    const domain = await ensureSlugForRun(runId);

    const conversationId = domain.conversationId;
    const slug = domain.slug;
    const port = route.port;

    const file = routeFile(conversationId);

    // Không thay thế định tuyến của Run khác
    // nếu chưa được gỡ bỏ đúng quy trình.
    if (
      route.preview_active_run_id &&
      Number(route.preview_active_run_id) !== runId
    ) {
      throw new Error('Another run owns the active route');
    }

    await pool.query(
      `UPDATE conversations
       SET preview_route_status = 'pending',
           preview_active_run_id = ?
       WHERE id = ?`,
      [runId, conversationId]
    );

    try {
      // Kiểm tra lại trước khi kích hoạt.
      await assertRouteOwnership(runId);

      const content = renderConfig(slug, port);

      await applyRoute(file, content);

      await pool.query(
        `UPDATE conversations
         SET preview_route_status = 'active',
             preview_active_run_id = ?
         WHERE id = ?`,
        [runId, conversationId]
      );

      console.log(
        `[domain] Activated run_${runId}: ` +
        `${domain.url} -> ${port}`
      );

      return {
        ok: true,
        slug,
        port,
        preview_url: domain.url
      };

    } catch (err) {
      // Ưu tiên vô hiệu hóa định tuyến khi gặp lỗi.
      try {
        await applyRoute(file, null);
      } catch (cleanupError) {
        console.error(
          '[domain] Route cleanup failed:',
          cleanupError.message
        );
      }

      await pool.query(
        `UPDATE conversations
         SET preview_route_status = 'error'
         WHERE id = ?`,
        [conversationId]
      );

      throw err;
    }
  });
}

// Gỡ định tuyến nếu Run đang sở hữu tên miền.
async function unregisterRoute(runId) {
  return serialize(async () => {
    assertConfig();

    runId = validId(runId);

    const route = await getRunRoute(runId);

    const conversationId = route.conversation_id;

    // Không cho Run cũ gỡ tên miền của Run mới.
    if (
      Number(route.preview_active_run_id) !== runId
    ) {
      return {
        ok: true,
        skipped: true
      };
    }

    const file = routeFile(conversationId);

    try {
      await applyRoute(file, null);

      await pool.query(
        `UPDATE conversations
         SET preview_route_status = 'inactive',
             preview_active_run_id = NULL
         WHERE id = ?
           AND preview_active_run_id = ?`,
        [conversationId, runId]
      );

      console.log(
        `[domain] Deactivated run_${runId}`
      );

      return {
        ok: true,
        skipped: false
      };

    } catch (err) {
      await pool.query(
        `UPDATE conversations
         SET preview_route_status = 'error'
         WHERE id = ?`,
        [conversationId]
      );

      throw err;
    }
  });
}

// Xuất các hàm nền tảng.
module.exports = {
  normalizeSlug,
  getPreviewUrl,
  getSiteName,
  ensureSlug,
  ensureSlugForRun,
  validatePort,
  renderConfig,
  routeFile,
  applyRoute,
  serialize,
  reloadProxy,

  verifyRunPort,
  getRunRoute,
  getActivePreviewUrl,

  // Quản lý định tuyến công khai
  assertRouteOwnership,
  registerRoute,
  unregisterRoute
};