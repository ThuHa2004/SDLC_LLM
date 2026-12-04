// Preview manager: Docker Compose build, startup, diagnostics, and safe retries.
const { execFile } = require('child_process');
const fs = require('fs');
const path = require('path');
const runModel = require('../models/runModel');
const pool = require('../db');
const settings = require('./settings');
const domainManager = require('./domainManager');

const OUTPUTS = process.env.OUTPUTS_DIR || '/app/outputs';
// Dải cổng preview: admin chỉnh trong Cấu hình hệ thống (mặc định lấy PREVIEW_PORT_MIN/MAX trong .env)
async function portRange() {
  const s = await settings.all();
  return [s['preview.port_min'], s['preview.port_max']];
}
const LBL = 'com.docker.compose.project';
const projectName = (runId) => `run_${runId}`;
const projectDir = (runId) => path.join(OUTPUTS, projectName(runId));
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const tail = (value, n = 6000) => String(value || '').slice(-n);

// Sửa không cho biến của Studi lọt vào compose
const SECRET_ENV = /^(DB_|MYSQL_|JWT_|INTERNAL_|ADMIN_|DEEPSEEK|AI_URL|PORT_WEB$|COMPOSE_)/;
const cleanEnv = () => Object.fromEntries(
  Object.entries(process.env).filter(([k]) => !SECRET_ENV.test(k))
);

function sh(args, opts = {}) {
  return new Promise((resolve) => {
    execFile('docker', args, {
      maxBuffer: 20 * 1024 * 1024,
      timeout: opts.timeout ?? 900000,
      cwd: opts.cwd,
      env: cleanEnv(),            // <-- thêm dòng này
    }, (err, stdout, stderr) => resolve({
      ok: !err,
      code: err?.code ?? 0,
      signal: err?.signal ?? null,
      killed: err?.killed ?? false,
      errorMessage: err?.message ?? '',
      out: `${stdout || ''}\n${stderr || ''}`.trim(),
    }));
  });
}

async function listPreviewProjects() {
  const r = await sh(['ps', '-a', '--format', `{{.Label "${LBL}"}}`]);
  if (!r.ok) throw new Error(`Không liệt kê được Docker projects: ${tail(r.out, 700)}`);
  return [...new Set(r.out.split('\n').map((s) => s.trim()).filter((s) => /^run_\d+$/.test(s)))];
}

async function usedHostPorts() {
  const r = await sh(['ps', '--format', '{{.Ports}}']);
  if (!r.ok) throw new Error(`Không đọc được Docker ports: ${tail(r.out, 700)}`);
  const used = new Set();
  for (const match of r.out.matchAll(/:(\d+)->/g)) used.add(Number(match[1]));
  return used;
}

async function isRunning(runId) {
  const r = await sh(['ps', '-q', '--filter', `label=${LBL}=${projectName(runId)}`,
    '--filter', 'label=com.docker.compose.service=web', '--filter', 'status=running']);
  return r.ok && /[0-9a-f]{6,}/.test(r.out);
}

// Preserve volumes by default. Use removeVolumes only for an explicit reset.
async function removeProject(name, { removeVolumes = false } = {}) {
  if (!/^run_\d+$/.test(name)) {
    throw new Error('Invalid preview project name');
  }

  const runId = Number(name.slice(4));

  // Gỡ định tuyến trước khi dừng container.
  const run = await runModel.get(runId);

  if (run) {
    await domainManager.unregisterRoute(runId);
  }

  const dir = projectDir(runId);
  const hasCompose = fs.existsSync(path.join(dir, 'docker-compose.yml'));
  if (hasCompose) {
    const args = ['compose', '-p', name, 'down', '--remove-orphans'];
    if (removeVolumes) args.push('-v');
    const down = await sh(args, { cwd: dir, timeout: 120000 });
    if (!down.ok) console.warn('[preview] compose down:', tail(down.out, 600));
  }
  const left = await sh(['ps', '-aq', '--filter', `label=${LBL}=${name}`]);
  if (!left.ok) throw new Error(`Không tìm được container còn lại: ${tail(left.out, 500)}`);
  const ids = left.out.split('\n').map((s) => s.trim()).filter((s) => /^[0-9a-f]{6,}$/.test(s));
  if (ids.length) {
    const removed = await sh(['rm', '-f', ...ids]);
    if (!removed.ok) throw new Error(`Không xóa được container: ${tail(removed.out, 500)}`);
  }
}

// Xóa vĩnh viễn 1 run: container + volume dữ liệu web con + thư mục outputs/run_<id>. Lỗi Docker chỉ ghi log.
async function purgeRun(runId) {
  try {
    await removeProject(projectName(runId), {
      removeVolumes: true
    });
  } catch (e) {
    console.error(
      `[delete] ${projectName(runId)}:`,
      e.message
    );

    // Không tiếp tục xóa khi chưa dọn dẹp
    // định tuyến và container thành công.
    throw e;
  }

  fs.rmSync(projectDir(runId), {
    recursive: true,
    force: true
  });
}

async function stopRun(runId) {
  await removeProject(projectName(runId));
  await runModel.update(runId, { status: 'stopped', port: null });
}

async function stopAllExcept(exceptId) {
  for (const name of await listPreviewProjects()) {
    if (name !== projectName(exceptId)) await removeProject(name);
  }
  for (const run of await runModel.running()) {
    if (run.id !== exceptId) await runModel.update(run.id, { status: 'stopped', port: null });
  }
}

async function conversationOf(runId) {
  const [rows] = await pool.query('SELECT conversation_id FROM runs WHERE id = ?', [runId]);
  return rows[0]?.conversation_id ?? null;
}

async function savedPort(convId) {
  const [rows] = await pool.query('SELECT preview_port FROM conversations WHERE id = ?', [convId]);
  return Number(rows[0]?.preview_port) || null;
}

async function saveConvPort(convId, port) {
  await pool.query('UPDATE conversations SET preview_port = ? WHERE id = ?', [port, convId]);
}

// Cổng đã được hội thoại KHÁC giữ chỗ (kể cả khi web của nó đang tắt)
async function reservedPorts(exceptConvId) {
  const [rows] = await pool.query(
    'SELECT preview_port FROM conversations WHERE preview_port IS NOT NULL AND id <> ?',
    [exceptConvId ?? 0]);
  return new Set(rows.map((r) => Number(r.preview_port)));
}

// Tắt mọi run khác của CÙNG hội thoại để nhả cổng
async function stopSiblings(convId, runId) {
  const [rows] = await pool.query(
    'SELECT id, status FROM runs WHERE conversation_id = ? AND id <> ?', [convId, runId]);
  const existing = new Set(await listPreviewProjects());
  for (const r of rows) {
    if (!existing.has(projectName(r.id))) continue;
    await removeProject(projectName(r.id));
    if (['running', 'starting'].includes(r.status)) {
      await runModel.update(r.id, { status: 'stopped', port: null });
    }
  }
}

async function allocatePort(skip = new Set(), convId = null) {
  const reserved = await reservedPorts(convId);
  const used = new Set([...(await runModel.usedPorts()).map(Number), ...(await usedHostPorts()), ...reserved, ...skip]);
  const [min, max] = await portRange();
  for (let p = min; p <= max; p++) if (!used.has(p)) return p;
  throw new Error('Hết cổng preview trống');
}

// Giới hạn số web con chạy đồng thời (preview.max_running; 0 = không giới hạn):
// đủ chỗ thì thôi, thiếu thì tắt các web của hội thoại KHÁC đã bật lâu nhất. Dữ liệu (volume) vẫn giữ.
async function enforceMaxRunning(convId) {
  const limit = (await settings.all())['preview.max_running'];
  if (!limit) return;
  const [rows] = await pool.query(
    `SELECT id FROM runs WHERE status IN ('running','starting') AND conversation_id <> ?
     ORDER BY COALESCE(finished_at, started_at) ASC, id ASC`, [convId ?? 0]);
  const extra = rows.length - (limit - 1);
  for (const r of rows.slice(0, Math.max(0, extra))) {
    console.log(`[preview] Vượt giới hạn ${limit} web chạy cùng lúc -> tắt run_${r.id}`);
    await stopRun(r.id);
  }
}

function writeEnv(runId, port) {
  const file = path.join(projectDir(runId), '.env');
  const entries = fs.existsSync(file) ? fs.readFileSync(file, 'utf8').split(/\r?\n/) : [];
  const values = new Map();
  for (const line of entries) {
    const m = line.match(/^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/);
    if (m) values.set(m[1], m[2]);
  }
  values.set('COMPOSE_PROJECT_NAME', projectName(runId));
  values.set('PORT_WEB', String(port));
  if (!values.has('DB_ROOT_PASS')) values.set('DB_ROOT_PASS', 'rootpass');
  if (!values.has('DB_NAME')) values.set('DB_NAME', 'shop');
  if (!values.has('JWT_SECRET')) values.set('JWT_SECRET', require('crypto').randomBytes(32).toString('hex'));
  fs.writeFileSync(
    file,
    [...values].map(([k, v]) => `${k}=${v}`).join('\n') + '\n',
    { mode: 0o640 }
  );
}

const INFRA = [
  /failed to fetch anonymous token/i,
  /failed to authorize[^\n]*docker/i,
  /(?:auth|registry-1)\.docker\.io[^\n]*(?:timeout|failed|refused|unavailable|error)/i,
  /toomanyrequests/i, /temporary failure in name resolution/i,
  /no such host/i, /network is unreachable/i,
  /cannot connect to the docker daemon/i, /docker daemon is not running/i,
  /TLS handshake timeout/i, /i\/o timeout/i,
  /failed to resolve source metadata.*(?:docker\.io|timeout)/i,
];
const PORT_ERROR = /port is already allocated|address already in use|bind: address already in use/i;
function infrastructure(log) { return INFRA.some((re) => re.test(log)); }

function parseErrors(log) {
  const value = String(log || '');
  if (infrastructure(value)) {
    return [{ file: '(hạ tầng)', message: `Docker registry / mạng / daemon gặp lỗi:\n${tail(value, 2000)}` }];
  }
  if (PORT_ERROR.test(value)) {
    return [{ file: '(hạ tầng)', message: `Cổng host đang bị chiếm:\n${tail(value, 1500)}` }];
  }
  const lines = value.split(/\r?\n/);
  const errors = [];
  const seen = new Set();
  const fileRe = /(?:^|[\s('"/])((?:web|api|db)\/[\w.\-\/[\]]+\.(?:jsx?|tsx?|json|sql|css|html|vue|py)|docker-compose\.ya?ml|(?:web|api)\/Dockerfile)(?::(\d+)(?::\d+)?)?/i;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!/error|cannot|failed|unexpected|syntax|not found|denied|ERR!|traceback/i.test(line)) continue;
    const context = lines.slice(Math.max(0, i - 2), Math.min(lines.length, i + 5)).join('\n');
    const match = context.match(fileRe);
    const file = match ? match[1] : '(chung)';
    const key = `${file}:${line.trim()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    errors.push({ file, message: tail(context, 1300) });
    if (errors.length >= 10) break;
  }
  if (!errors.length) errors.push({ file: '(chung)', message: tail(value, 1800) || 'Không có log lỗi' });
  return errors;
}

// Sửa waiteHttp để đợi container thật sự healthy
async function waitHttp(url, seconds, accept = (s) => s >= 200 && s < 400) {
  const deadline = Date.now() + seconds * 1000;
  while (Date.now() < deadline) {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(2500), redirect: 'manual' });
      if (accept(r.status)) return true;
    } catch (_) { /* retry */ }
    await sleep(2000);
  }
  return false;
}

async function buildAndStart(runId, { forTesting = false } = {}) {
  const dir = projectDir(runId);
  if (!fs.existsSync(path.join(dir, 'docker-compose.yml'))) {
    return { ok: false, errors: [{ file: 'docker-compose.yml', message: 'Không tìm thấy docker-compose.yml' }], log: '' };
  }
  try {
    // Mỗi cuộc trò chuyện dùng 1 cổng cố định: tắt các run khác của hội thoại để nhả cổng.
    const convId = await conversationOf(runId);
    if (convId) await stopSiblings(convId, runId);
    await removeProject(projectName(runId));
    await enforceMaxRunning(convId);

    const skip = new Set();
    let port = convId ? await savedPort(convId) : null;
    if (port && (await usedHostPorts()).has(port)) port = null;   // cổng bị tiến trình lạ chiếm
    if (port) {                                                    // admin đã đổi dải cổng
      const [min, max] = await portRange();
      if (port < min || port > max) port = null;
    }
    if (!port) port = await allocatePort(skip, convId);

    let up;
    for (let attempt = 0; attempt < 3; attempt++) {
      if (convId) await saveConvPort(convId, port);
      writeEnv(runId, port);
      await runModel.update(runId, { port, project_name: projectName(runId), status: 'starting' });
      up = await sh(['compose', '-p', projectName(runId), 'up', '-d', '--build',
                     '--wait', '--wait-timeout', '120'], { cwd: dir, timeout: 900000 });
      if (up.ok || !PORT_ERROR.test(up.out)) break;
      skip.add(port);
      await removeProject(projectName(runId));
      if (attempt < 2) port = await allocatePort(skip, convId);
    }
    if (!up.ok) {
      const diag = await sh(['compose', '-p', projectName(runId), 'logs', '--tail', '80', 'api', 'db'],
                        { cwd: dir, timeout: 30000 });
      const fullLog = `${up.errorMessage || ''}\n${up.out}\n${diag.out}`;
      console.error('[preview] Docker build/up failed:', JSON.stringify({
        runId, exitCode: up.code, signal: up.signal, killed: up.killed,
        errorMessage: up.errorMessage, tail: tail(up.out, 12000)
      }));
      const errors = up.killed
        ? [{ file: '(hạ tầng)', message: `Docker CLI bị timeout/killed: ${up.errorMessage}` }]
        : parseErrors(fullLog);
      return { ok: false, errors, log: tail(fullLog, 12000) };
    }

    const bases = [`http://host.docker.internal:${port}`, `http://172.17.0.1:${port}`];
    let base = null;
    for (const b of bases) { if (await waitHttp(b + '/', 45)) { base = b; break; } }
    // Nginx lên chưa đủ: phải thấy API sau nginx trả lời (không 5xx).
    const healthy = !!base && await waitHttp(base + '/api/products', 60, (s) => s < 500);

    if (!healthy) {
      const logs = await sh(['compose', '-p', projectName(runId), 'logs', '--tail', '150'], { cwd: dir });
      const combined = `${up.out}\n${logs.out}\nPreview HTTP health check failed at port ${port}`;
      return { ok: false, errors: parseErrors(combined), log: tail(combined) };
    }
    
    if (forTesting) {
      await runModel.update(runId, {
        status: 'testing',
        current_agent: 'tester',
        finished_at: null
      });
    } else {
      await runModel.update(runId, {
        status: 'running',
        finished_at: new Date()
      });
    }

    // Chuẩn bị tên miền cho website.
    // Chưa kích hoạt public route tại bước này.
    let previewSlug = null;

    try {
      const domain = await domainManager.ensureSlugForRun(runId);

      previewSlug = domain.slug;

      console.log(
        `[domain] run_${runId}: slug=${previewSlug}`
      );
    } catch (domainError) {
      console.error(
        `[domain] Cannot allocate slug for run_${runId}:`,
        domainError.message
      );
    }

    // Lỗi cấp tên miền không làm thay đổi
    // kết quả build website hiện tại.
    return {
      ok: true,
      errors: [],
      log: tail(up.out),
      port,
      preview_slug: previewSlug
    };
  } catch (err) {
    const message = `Preview manager exception: ${err.message}`;
    return { ok: false, errors: [{ file: '(hạ tầng)', message }], log: message };
  }
}

// Dọn dữ liệu do bộ kiểm thử chức năng (AI service, app/qa) tạo ra trong DB của web con:
// tài khoản qa-*@autotest.local (đơn, giỏ, thanh toán đi theo ON DELETE CASCADE / cột user_id)
// và sản phẩm/danh mục tên bắt đầu bằng [AUTOTEST]. Chủ shop không thấy dữ liệu test trong preview.
const QA_USERS = "SELECT id FROM users WHERE email LIKE 'qa-%@autotest.local'";

async function dbExec(runId, sql) {
  // sh -c "...": SQL không được chứa dấu nháy kép, $ hay backtick (chỉ dùng chuỗi cố định + tên bảng đã kiểm tra)
  const cmd = `mysql -uroot -p"$MYSQL_ROOT_PASSWORD" "$MYSQL_DATABASE" --force -N -B -e "${sql}"`;
  return sh(['compose', '-p', projectName(runId), 'exec', '-T', 'db', 'sh', '-c', cmd],
    { cwd: projectDir(runId), timeout: 60000 });
}

async function cleanupTestData(runId) {
  if (!fs.existsSync(path.join(projectDir(runId), 'docker-compose.yml'))) {
    return { ok: false, log: 'Không tìm thấy project' };
  }
  const list = await dbExec(runId,
    "SELECT TABLE_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() " +
    "AND COLUMN_NAME='user_id' AND TABLE_NAME<>'users'");
  if (!list.ok) return { ok: false, log: tail(list.out, 600) };
  const tables = list.out.split('\n').map((t) => t.trim()).filter((t) => /^\w+$/.test(t));
  const sql = [
    ...tables.map((t) => `DELETE FROM ${t} WHERE user_id IN (${QA_USERS});`),
    "DELETE FROM users WHERE email LIKE 'qa-%@autotest.local';",
    "DELETE FROM products WHERE name LIKE '[AUTOTEST]%';",
    "DELETE FROM categories WHERE name LIKE '[AUTOTEST]%';",
  ].join(' ');
  const r = await dbExec(runId, sql);
  const out = r.out.split('\n').filter((l) => !/Using a password/i.test(l)).join('\n');
  return { ok: r.ok, log: `tables(user_id)=${tables.join(',') || '-'} ${tail(out, 600)}`.trim() };
}


async function reconcile() {
  console.log('[reconcile] Starting preview recovery');

  const summary = {
    restored: 0,
    published: 0,
    legacy: 0,
    skipped: 0,
    failed: 0
  };

  const candidates = await runModel.reconcileCandidates();

  for (const run of candidates) {
    const name = projectName(run.id);
    const dir = projectDir(run.id);

    try {
      // Không can thiệp vào tác vụ AI có thể vẫn đang chạy.
      if (['starting', 'testing'].includes(run.status)) {
        console.warn(
          `[reconcile] ${name}: unfinished task, skipped`
        );

        // Gỡ public route nếu tác vụ chưa hoàn thành
        // đang sở hữu tên miền.
        await domainManager.unregisterRoute(run.id);

        summary.skipped++;
        continue;
      }

      // Chỉ khôi phục website đã hoàn thành QA.
      const eligible =
        run.status === 'running' &&
        run.report?.ok === true &&
        run.current_agent == null;

      if (!eligible) {
        await domainManager.unregisterRoute(run.id);

        console.warn(
          `[reconcile] ${name}: not eligible for recovery`
        );

        summary.skipped++;
        continue;
      }

      // Kiểm tra source code.
      if (!fs.existsSync(
        path.join(dir, 'docker-compose.yml')
      )) {
        throw new Error('Missing docker-compose.yml');
      }

      if (!fs.existsSync(path.join(dir, '.env'))) {
        throw new Error('Missing preview .env');
      }

      // Kiểm tra port.
      const port = await domainManager.validatePort(
        run.port
      );

      if (port !== Number(run.preview_port)) {
        throw new Error(
          'Run port differs from conversation port'
        );
      }

      const [conflicts] = await pool.query(
        `SELECT id
         FROM conversations
         WHERE preview_port = ?
           AND id <> ?`,
        [port, run.conversation_id]
      );

      if (conflicts.length) {
        throw new Error('Preview port ownership conflict');
      }

      // Không khôi phục Run cũ nếu Run khác
      // đang sở hữu tên miền của Conversation.
      if (
        run.preview_active_run_id &&
        Number(run.preview_active_run_id) !== Number(run.id)
      ) {
        console.warn(
          `[reconcile] ${name}: another run owns route`
        );

        summary.skipped++;
        continue;
      }

      // Khởi động container từ image hiện có.
      // Không build lại source code.
      const up = await sh([
        'compose',
        '-p',
        name,
        'up',
        '-d',
        '--no-build',
        '--wait',
        '--wait-timeout',
        '120'
      ], {
        cwd: dir,
        timeout: 180000
      });

      if (!up.ok) {
        throw new Error(
          `Docker startup failed: ${tail(up.out, 500)}`
        );
      }

      // Xác nhận container thực tế sở hữu đúng port.
      await domainManager.verifyRunPort(run.id, port);

      // Kiểm tra HTTP website.
      const bases = [
        `http://host.docker.internal:${port}`,
        `http://172.17.0.1:${port}`
      ];

      let base = null;

      for (const url of bases) {
        if (await waitHttp(url + '/', 20)) {
          base = url;
          break;
        }
      }

      if (!base) {
        throw new Error('Website HTTP health check failed');
      }

      // Kiểm tra API đối với template ecommerce.
      if (
        String(run.template || '')
          .startsWith('ecommerce_basic')
      ) {
        const apiHealthy = await waitHttp(
          base + '/api/products',
          30,
          status => status >= 200 && status < 300
        );

        if (!apiHealthy) {
          throw new Error('Website API health check failed');
        }
      }

      summary.restored++;

      // Website cũ hoặc website chưa từng được public:
      // không tự ý cấp hoặc kích hoạt tên miền.
      const shouldPublish =
        Boolean(run.preview_slug) &&
        Number(run.preview_active_run_id) === Number(run.id) &&
        ['active', 'pending', 'error'].includes(
          run.preview_route_status
        );

      if (!shouldPublish) {
        console.log(
          `[reconcile] ${name}: restored without public route`
        );

        summary.legacy++;
        continue;
      }

      // Tạo lại hoặc đồng bộ định tuyến hiện có.
      const publication = await publishPreview(run.id);

      if (!publication.ok) {
        await domainManager.unregisterRoute(run.id);

        console.error(
          `[reconcile] ${name}: publication failed`
        );

        summary.failed++;
        continue;
      }

      summary.published++;

      console.log(
        `[reconcile] ${name}: restored successfully`,
        publication.preview_url
      );

    } catch (error) {
      summary.failed++;

      console.error(
        `[reconcile] ${name}:`,
        error.message
      );

      // Gỡ định tuyến trước, tránh port cũ
      // trỏ nhầm sang website khác.
      try {
        await domainManager.unregisterRoute(run.id);

        // Giữ nguyên source code và volume.
        if (
          run.status === 'running' &&
          run.current_agent == null
        ) {
          await stopRun(run.id);
        }
      } catch (cleanupError) {
        console.error(
          `[reconcile] ${name}: cleanup failed`,
          cleanupError.message
        );

        // Không tiếp tục khôi phục các website khác
        // khi việc gỡ định tuyến chưa an toàn.
        throw cleanupError;
      }
    }
  }

  console.log(
    '[reconcile] Completed:',
    JSON.stringify(summary)
  );

  return summary;
}


// Kích hoạt tên miền sau khi website sẵn sàng.
async function publishPreview(runId) {
  try {
    const result = await domainManager.registerRoute(runId);

    console.log(
      `[preview] Published run_${runId}:`,
      result.preview_url
    );

    return result;

  } catch (error) {
    console.error(
      `[preview] Publish failed for run_${runId}:`,
      error.message
    );

    // Lỗi public domain không đồng nghĩa
    // với lỗi sinh source code.
    return {
      ok: false,
      preview_url: null,
      error: 'Không thể kích hoạt tên miền công khai'
    };
  }
}

async function restorePreview(runId) {
  const run = await runModel.get(runId);

  if (!run) {
    return {
      ok: false,
      error: 'Không tìm thấy phiên bản cần khôi phục'
    };
  }

  // Chỉ khôi phục phiên bản đã từng kiểm thử thành công.
  if (run.report?.ok !== true) {
    return {
      ok: false,
      error: 'Phiên bản chưa hoàn thành kiểm thử'
    };
  }

  console.log(`[rollback] Restoring run_${runId}`);

  const report = await buildAndStart(runId, {
    forTesting: false
  });

  if (!report.ok) {
    console.error(
      `[rollback] Build failed for run_${runId}`
    );

    return report;
  }

  await runModel.update(runId, {
    status: 'running',
    current_agent: null,
    port: report.port,
    error: null
  });

  const publication = await publishPreview(runId);

  if (!publication.ok) {
    console.error(
      `[rollback] Domain restore failed for run_${runId}`
    );

    return {
      ok: false,
      port: report.port,
      container_restored: true,
      preview_url: null,
      error: 'Container đã khôi phục nhưng tên miền chưa hoạt động'
    };
  }

  console.log(
    `[rollback] Restored run_${runId}:`,
    publication.preview_url
  );

  return {
    ok: true,
    port: report.port,
    preview_url: publication.preview_url
  };
}

module.exports = {
  purgeRun,
  portRange,
  enforceMaxRunning,
  cleanupTestData,
  projectName,
  projectDir,
  stopRun,
  stopAllExcept,
  allocatePort,
  buildAndStart,
  reconcile,
  isRunning,
  listPreviewProjects,
  usedHostPorts,
  removeProject,
  parseErrors,
  publishPreview,
  restorePreview
};