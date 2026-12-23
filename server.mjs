// UI/AI Editor — «оболочка» над живой HTML-страницей.
// Без зависимостей: node server.mjs (порт 5181 по умолчанию, или PORT=…)
//  - отдаёт оболочку из ./public (по /__shell/…)
//  - открывает локальный .html в iframe на этом же хосте (/local-res/<token>/…), скрипты страницы работают
//  - отдаёт соседние ресурсы страницы (css/js/картинки/шрифты) и поддерживает корневые URL вида /assets/…
//  - сохраняет правки страницы в ./data/state/<id>.html (оригинал не трогается), синхронизирует окна (SSE),
//    принимает запросы агенту (data/agent-request.json) и замечания (data/comments.json)
//  - делает снимки JS-страниц для миниатюры в диалоге «Открыть» (headless Chrome/Edge через CDP)
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(__dirname, 'public');
const HOST = process.env.HOST || '127.0.0.1';
const BASE_PORT = Number(process.env.PORT || 5181);
const SHELL_PREFIX = '/__shell/';
let activePort = BASE_PORT;
const hostForUrl = (!HOST || HOST === '0.0.0.0' || HOST === '::') ? '127.0.0.1' : HOST;

// данные редактора: сохранённые состояния страниц, запрос агенту, замечания
const DATA_DIR = process.env.UI_LIVE_DATA ? path.resolve(process.env.UI_LIVE_DATA) : path.join(__dirname, 'data');
const STATE_DIR = path.join(DATA_DIR, 'state');
const REQ_FILE = path.join(DATA_DIR, 'agent-request.json');
const QUEUE_FILE = path.join(DATA_DIR, 'agent-request-queue.json');
const COMMENTS_FILE = path.join(DATA_DIR, 'comments.json');

const MIME = {
  '.html': 'text/html; charset=utf-8', '.htm': 'text/html; charset=utf-8', '.xhtml': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.avif': 'image/avif',
  '.bmp': 'image/bmp', '.woff': 'font/woff', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.otf': 'font/otf',
  '.eot': 'application/vnd.ms-fontobject', '.xml': 'application/xml; charset=utf-8', '.txt': 'text/plain; charset=utf-8',
  '.mp4': 'video/mp4', '.webm': 'video/webm', '.mp3': 'audio/mpeg', '.map': 'application/json',
  '.md': 'text/markdown; charset=utf-8', '.markdown': 'text/markdown; charset=utf-8',
};
const HTML_EXTS = new Set(['.html', '.htm', '.xhtml']);
const MD_EXTS = new Set(['.md', '.markdown']);
const localDirs = new Map();   // token -> папка открытой страницы
let lastFsDir = null;

function tokenForDir(dir) {
  for (const [t, d] of localDirs) if (d === dir) return t;
  const t = 't_' + Math.random().toString(36).slice(2, 10);
  localDirs.set(t, dir);
  if (localDirs.size > 60) localDirs.delete(localDirs.keys().next().value);
  return t;
}

function parseHtmlPath(raw) {
  const s = String(raw || '').trim();
  if (!s) return { error: 'Не указан путь к файлу', reason: 'no-path', code: 400 };
  const file = path.resolve(s);
  let st;
  try { st = fs.statSync(file); } catch { return { error: 'Файл не найден', reason: 'not-found', code: 404 }; }
  if (!st.isFile()) return { error: 'Это не файл', reason: 'not-file', code: 400 };
  const ext = path.extname(file).toLowerCase();
  if (!HTML_EXTS.has(ext)) return { error: 'Поддерживаются только .html, .htm и .xhtml', reason: 'bad-ext-html', code: 400 };
  if (st.size > 6 * 1024 * 1024) return { error: 'Файл слишком большой (больше 6 МБ)', reason: 'too-big', code: 400 };
  return { file, st, dir: path.dirname(file), name: path.basename(file), ext };
}

// Путь для «Открыть»: HTML-страница или Markdown-документ
function parseOpenPath(raw) {
  const s = String(raw || '').trim();
  if (!s) return { error: 'Не указан путь к файлу', reason: 'no-path', code: 400 };
  const file = path.resolve(s);
  let st;
  try { st = fs.statSync(file); } catch { return { error: 'Файл не найден', reason: 'not-found', code: 404 }; }
  if (!st.isFile()) return { error: 'Это не файл', reason: 'not-file', code: 400 };
  const ext = path.extname(file).toLowerCase();
  const kind = HTML_EXTS.has(ext) ? 'html' : MD_EXTS.has(ext) ? 'md' : '';
  if (!kind) return { error: 'Поддерживаются только .html, .htm, .xhtml и .md', reason: 'bad-ext', code: 400 };
  if (st.size > 6 * 1024 * 1024) return { error: 'Файл слишком большой (больше 6 МБ)', reason: 'too-big', code: 400 };
  return { file, st, dir: path.dirname(file), name: path.basename(file), ext, kind };
}

function fsPlaces() {
  const home = os.homedir();
  // name — русская подпись (как было); key — стабильный ключ для перевода в интерфейсе (ru/en)
  const list = [
    { key: 'home', name: 'Домашняя', path: home },
    { key: 'desktop', name: 'Рабочий стол', path: path.join(home, 'Desktop') },
    { key: 'documents', name: 'Документы', path: path.join(home, 'Documents') },
    { key: 'downloads', name: 'Загрузки', path: path.join(home, 'Downloads') },
  ];
  const out = list.filter((pl) => { try { return fs.statSync(pl.path).isDirectory(); } catch { return false; } });
  if (process.platform === 'win32') {
    try { if (fs.existsSync('C:\\')) out.push({ key: 'drive', name: 'Диск C:', path: 'C:\\' }); } catch {}
  } else out.push({ key: 'root', name: '/', path: '/' });
  const seen = new Set();
  return out.filter((pl) => (seen.has(pl.path) ? false : (seen.add(pl.path), true)));
}

// ---------- сохранение состояния страниц (./data/state) ----------
const pages = new Map();   // id -> { id, path, name, dir, rev, html, pendingRaw, hasSaved, updatedAt, clients:Set<res> }
function normPathKey(file) {
  const s = path.resolve(file);
  return process.platform === 'win32' ? s.toLowerCase() : s;
}
function pageIdFor(file) {
  return crypto.createHash('sha1').update(normPathKey(file)).digest('hex').slice(0, 12);
}
function stateHtmlPath(id) { return path.join(STATE_DIR, id + '.html'); }
function stateMetaPath(id) { return path.join(STATE_DIR, id + '.json'); }

function getPage(file, name) {
  const id = pageIdFor(file);
  let pg = pages.get(id);
  if (pg) { if (name) pg.name = name; return pg; }
  const resolved = path.resolve(file);
  pg = {
    id, path: resolved, name: name || path.basename(resolved), dir: path.dirname(resolved),
    rev: 0, html: null, pendingRaw: null, hasSaved: false, updatedAt: 0, clients: new Set(),
  };
  try {
    const meta = JSON.parse(fs.readFileSync(stateMetaPath(id), 'utf8'));
    if (meta && typeof meta === 'object') {
      pg.rev = Math.max(0, Math.round(+meta.rev || 0));
      pg.updatedAt = +meta.updatedAt || 0;
      if (!name && typeof meta.name === 'string') pg.name = meta.name;
    }
  } catch {}
  try {
    const raw = fs.readFileSync(stateHtmlPath(id), 'utf8');
    if (raw) { pg.html = raw; pg.hasSaved = true; }
  } catch {}
  pages.set(id, pg);
  return pg;
}
function writeMeta(pg) {
  const meta = { path: pg.path, name: pg.name, rev: pg.rev, updatedAt: pg.updatedAt };
  try { fs.writeFileSync(stateMetaPath(pg.id), JSON.stringify(meta, null, 2) + '\n', 'utf8'); } catch {}
}
function sleepSync(ms) { try { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); } catch {} }
function writeStateFile(pg, html) {
  let lastErr = null;
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      fs.mkdirSync(STATE_DIR, { recursive: true });
      // Пишем напрямую: rename поверх существующего файла на Windows бывает EPERM (файл держит антивирус/индексатор)
      fs.writeFileSync(stateHtmlPath(pg.id), html, 'utf8');
      writeMeta(pg);
      pg.html = html; pg.hasSaved = true; pg.pendingRaw = null;
      return true;
    } catch (e) { lastErr = e; sleepSync(70); }
  }
  console.error('[state] ошибка записи:', lastErr && lastErr.message);
  return false;
}

// ---------- журнал версий файла (./data/versions/<id>/) ----------
// Снимки содержимого: оригинал при открытии, черновик (автосохранение не чаще раза в минуту),
// перед удалением черновика, сохранение в оригинал. Хранятся последние VERSION_KEEP версий.
const VERSIONS_DIR = path.join(DATA_DIR, 'versions');
const VERSION_KEEP = 10;
function versionDirFor(file) { return path.join(VERSIONS_DIR, pageIdFor(file)); }
function versionIndexPath(file) { return path.join(versionDirFor(file), 'index.json'); }
function readVersionIndex(file) {
  try {
    const j = JSON.parse(fs.readFileSync(versionIndexPath(file), 'utf8'));
    if (j && Array.isArray(j.items)) return j;
  } catch {}
  return { path: path.resolve(file), name: path.basename(file), items: [] };
}
function writeVersionIndex(file, idx) {
  try {
    fs.mkdirSync(versionDirFor(file), { recursive: true });
    fs.writeFileSync(versionIndexPath(file), JSON.stringify(idx, null, 2) + '\n', 'utf8');
  } catch (e) { console.error('[versions] ошибка индекса:', e.message); }
}
function hashText(s) { return crypto.createHash('sha1').update(String(s)).digest('hex').slice(0, 16); }
// добавить снимок в журнал; если такое содержимое (по хешу) уже есть — не дублируем,
// а обновляем подпись/время и поднимаем снимок наверх (последнее событие — самое свежее)
function addVersion(file, name, content, kind, label) {
  if (typeof content !== 'string' || !content) return null;
  try {
    const idx = readVersionIndex(file);
    const h = hashText(content);
    const same = idx.items.find((it) => it && it.hash === h);
    if (same) {
      same.kind = kind || same.kind;
      same.label = label || same.label;
      same.ts = Date.now();
      same.size = Buffer.byteLength(content, 'utf8');
      idx.items = idx.items.filter((it) => it !== same);
      idx.items.push(same);
      writeVersionIndex(file, idx);
      return same.id;
    }
    const ts = Date.now();
    const id = 'v_' + ts.toString(36) + '_' + crypto.randomBytes(3).toString('hex');
    const ext = MD_EXTS.has(path.extname(file).toLowerCase()) ? '.md' : '.html';
    fs.mkdirSync(versionDirFor(file), { recursive: true });
    fs.writeFileSync(path.join(versionDirFor(file), id + ext), content, 'utf8');
    idx.path = path.resolve(file);
    idx.name = name || path.basename(file);
    idx.items.push({ id, ts, kind: kind || 'draft', label: label || '', size: Buffer.byteLength(content, 'utf8'), hash: h, file: id + ext });
    while (idx.items.length > VERSION_KEEP) {
      const old = idx.items.shift();
      try { fs.unlinkSync(path.join(versionDirFor(file), old.file)); } catch {}
    }
    writeVersionIndex(file, idx);
    return id;
  } catch (e) { console.error('[versions] не удалось сохранить версию:', e.message); return null; }
}
function listVersions(file) {
  const idx = readVersionIndex(file);
  return idx.items.slice().reverse().map((it) => ({ id: it.id, ts: it.ts, kind: it.kind, label: it.label, size: it.size }));
}
function readVersionContent(file, versionId) {
  const idx = readVersionIndex(file);
  const it = idx.items.find((x) => x && x.id === versionId);
  if (!it) return null;
  try {
    const content = fs.readFileSync(path.join(versionDirFor(file), it.file), 'utf8');
    return { item: { id: it.id, ts: it.ts, kind: it.kind, label: it.label, size: it.size }, content };
  } catch { return null; }
}
// снимок черновика в журнал; если черновик совпадает с оригиналом на диске — сохранять нечего
function snapshotDraft(pg, label) {
  if (!pg || !pg.hasSaved || pg.html == null) return;
  let disk = null;
  try { disk = fs.readFileSync(pg.path, 'utf8'); } catch {}
  if (disk != null && disk === pg.html) return;
  addVersion(pg.path, pg.name, pg.html, 'draft', label);
}

// ---------- список последних открытых файлов (./data/recent.json) ----------
const RECENT_FILE = path.join(DATA_DIR, 'recent.json');
const RECENT_KEEP = 10;
let recent = [];
try {
  const rj = JSON.parse(fs.readFileSync(RECENT_FILE, 'utf8'));
  if (Array.isArray(rj)) recent = rj.filter((x) => x && typeof x.path === 'string');
} catch {}
function saveRecent() { writeJsonFile(RECENT_FILE, recent); }
function rememberRecent(file, name, kind) {
  const key = normPathKey(file);
  recent = recent.filter((x) => normPathKey(x.path) !== key);
  recent.unshift({ path: path.resolve(file), name: name || path.basename(file), kind: kind === 'md' ? 'md' : 'html', openedAt: Date.now() });
  if (recent.length > RECENT_KEEP) recent.length = RECENT_KEEP;
  saveRecent();
}
function recentAlive() {
  const out = [];
  for (const it of recent) {
    try { if (fs.statSync(it.path).isFile()) out.push(it); } catch {}
  }
  return out.slice(0, RECENT_KEEP);
}

// ---------- запрос агенту и замечания (./data/*.json) ----------
function loadJson(file, fallback) {
  try { const v = JSON.parse(fs.readFileSync(file, 'utf8')); return v == null ? fallback : v; } catch { return fallback; }
}
function writeJsonFile(file, value) {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(file, JSON.stringify(value, null, 2) + '\n', 'utf8');
    return true;
  } catch (e) { console.error('[data] ошибка записи ' + path.basename(file) + ':', e.message); return false; }
}
let request = loadJson(REQ_FILE, null);
if (!request || typeof request !== 'object' || !request.id) request = null;
// Очередь запросов: замечания, отправленные пока предыдущий запрос ещё в работе (new/paused).
// Хранятся со status 'queued'; при завершении активного запроса следующий становится активным (new).
let requestQueue = loadJson(QUEUE_FILE, []);
if (!Array.isArray(requestQueue)) requestQueue = [];
requestQueue = requestQueue.filter((q) => q && typeof q === 'object' && q.id && q.status === 'queued');
let comments = loadJson(COMMENTS_FILE, []);
if (!Array.isArray(comments)) comments = [];
function writeRequestFile() { writeJsonFile(REQ_FILE, request); }
function writeQueueFile() { writeJsonFile(QUEUE_FILE, requestQueue); }
function writeCommentsFile() { writeJsonFile(COMMENTS_FILE, comments); }
function pageComments(id) { return comments.filter((c) => c && c.page === id); }
function pageQueue(id) { return requestQueue.filter((q) => q && q.page === id); }
function queueSummary() {
  return requestQueue.map((q) => ({ id: q.id, status: q.status, kind: q.kind || 'comments', page: q.page, pageName: q.pageName || '', text: q.text || '', createdAt: q.createdAt, comments: (q.comments || []).length, silent: !!q.silent }));
}
function newId(prefix) { return prefix + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 7); }
// Страницы, для которых последний запрос агенту отменён: поздние правки агента в их state-файл
// отклоняем, пока для страницы не создадут новый запрос. Снимается при новом запросе или перезапуске.
const stalePages = new Set();
function requestActive() { return !!(request && (request.status === 'new' || request.status === 'paused')); }
// Отмена активного запроса страницы останавливает и её очередь; замечания из очереди возвращаются в панель.
function cancelQueuedForPage(pg, reason) {
  const mine = pageQueue(pg.id);
  if (!mine.length) return 0;
  requestQueue = requestQueue.filter((q) => !(q && q.page === pg.id));
  const have = new Set(comments.map((c) => c && c.id));
  let restored = 0;
  for (const q of mine) {
    for (const c of q.comments || []) {
      if (c && c.id && !have.has(c.id)) { comments.push(c); have.add(c.id); restored++; }
    }
  }
  writeQueueFile();
  if (restored) { writeCommentsFile(); broadcastComments(pg); }
  broadcastQueue();
  console.log(`[request] очередь отменена (${reason}): ${mine.length} шт.${restored ? ', замечаний возвращено в панель: ' + restored : ''}`);
  return mine.length;
}
function cancelRequestForPage(pg, reason) {
  let changed = false;
  if (request && request.page === pg.id && (request.status === 'new' || request.status === 'paused')) {
    request = { ...request, status: 'cancelled', cancelReason: reason, cancelledAt: new Date().toISOString() };
    stalePages.add(pg.id);
    writeRequestFile();
    broadcastRequest();
    console.log(`[request] отменён (${reason}): ${request.id}`);
    changed = true;
  }
  if (cancelQueuedForPage(pg, reason)) changed = true;
  return changed;
}
function startRequest(pg, fields) {
  stalePages.delete(pg.id);
  request = {
    id: newId('req_'), createdAt: new Date().toISOString(), status: 'new',
    baseRev: pg.rev, ...fields,
    page: pg.id, pageName: pg.name, path: pg.path, stateFile: stateHtmlPath(pg.id),
  };
  writeRequestFile();
  broadcastRequest();
  return request;
}
function queueRequest(pg, fields) {
  const now = new Date().toISOString();
  const q = {
    id: newId('req_'), createdAt: now, queuedAt: now, status: 'queued', ...fields,
    page: pg.id, pageName: pg.name, path: pg.path, stateFile: stateHtmlPath(pg.id),
  };
  requestQueue.push(q);
  writeQueueFile();
  broadcastQueue();
  return q;
}
// Следующий запрос из очереди становится активным: status new, baseRev — текущая ревизия страницы.
// Страницы, которых сейчас нет в памяти сервера, ждут в очереди (не теряются).
function promoteNextQueued() {
  if (requestActive()) return false;
  const idx = requestQueue.findIndex((q) => q && pages.has(q.page));
  if (idx < 0) return false;
  const [q] = requestQueue.splice(idx, 1);
  const pg = pages.get(q.page);
  stalePages.delete(pg.id);
  request = { ...q, status: 'new', baseRev: pg.rev, activatedAt: new Date().toISOString() };
  writeQueueFile();
  writeRequestFile();
  broadcastRequest();
  broadcastQueue();
  console.log(`[request] из очереди: ${request.id} ${pg.name}`);
  return true;
}

// ---------- SSE: синхронизация окон ----------
function sseSend(res, obj) { try { res.write('data: ' + JSON.stringify(obj) + '\n\n'); } catch {} }
function broadcastPage(pg, obj) { for (const res of [...pg.clients]) sseSend(res, obj); }
function broadcastRequest() {
  const pg = request && request.page ? pages.get(request.page) : null;
  if (pg) broadcastPage(pg, { type: 'request', request: request && request.page === pg.id ? request : null });
}
function broadcastComments(pg) {
  broadcastPage(pg, { type: 'comments', page: pg.id, comments: pageComments(pg.id) });
}
function broadcastQueue() {
  const queue = queueSummary();
  for (const pg of pages.values()) broadcastPage(pg, { type: 'queue', queue });
}

// Внешние правки файла состояния (их делает агент): fs.watch на папку state + короткая «устойчивая»
// перечитка файла (чтобы не поймать недописанный файл); редкий опрос — страховка от пропущенных событий.
const stateCheckTimers = new Map();
function stateCheckDelay(pg, ms) {
  const prev = stateCheckTimers.get(pg.id);
  if (prev) clearTimeout(prev);
  const t = setTimeout(() => { stateCheckTimers.delete(pg.id); checkStateFile(pg); }, ms);
  if (t.unref) t.unref();
  stateCheckTimers.set(pg.id, t);
}
function rejectExternalState(pg, raw, why) {
  pg.pendingRaw = null;
  if (pg.hasSaved && pg.html != null) writeStateFile(pg, pg.html);
  else {
    try { fs.unlinkSync(stateHtmlPath(pg.id)); } catch {}
    try { fs.unlinkSync(stateMetaPath(pg.id)); } catch {}
  }
  console.log(`[state] внешняя правка отклонена: ${pg.name} (${why})`);
}
function checkStateFile(pg) {
  if (!pg) return;
  fs.readFile(stateHtmlPath(pg.id), 'utf8', (err, raw) => {
    if (pages.get(pg.id) !== pg) return;
    if (err) { if (!pg.hasSaved) pg.pendingRaw = null; return; }
    if (pg.hasSaved && raw === pg.html) { pg.pendingRaw = null; return; }
    if (raw !== pg.pendingRaw) { pg.pendingRaw = raw; stateCheckDelay(pg, 70); return; }   // ждём, пока файл «устоится»
    if (!raw.trim()) return;
    // правка от агента принимается, только если запрос ещё в работе и страница не менялась после отправки
    if (stalePages.has(pg.id)) return rejectExternalState(pg, raw, 'запрос отменён');
    if (request && request.page === pg.id && request.status !== 'done') {
      const fresh = request.status === 'new' && (request.baseRev == null || request.baseRev === pg.rev);
      if (!fresh) return rejectExternalState(pg, raw, `запрос ${request.status}${request.cancelReason ? ': ' + request.cancelReason : ''}`);
    }
    pg.html = raw; pg.hasSaved = true; pg.pendingRaw = null; pg.rev++; pg.updatedAt = Date.now();
    writeMeta(pg);
    console.log(`[state] внешнее изменение загружено: ${pg.name}, rev=${pg.rev}`);
    broadcastPage(pg, { type: 'state', rev: pg.rev, by: 'file', page: pg.id });
    // если агент правил файл в ответ на запрос (выравнивание/замечания) — закрываем запрос
    if (request && request.status === 'new' && request.page === pg.id) {
      request = { ...request, status: 'done', doneAt: new Date().toISOString() };
      writeRequestFile();
      broadcastRequest();
      console.log(`[request] выполнен агентом: ${request.id}`);
      promoteNextQueued();
    }
  });
}
let stateWatcher = null;
function initStateWatch() {
  try { fs.mkdirSync(STATE_DIR, { recursive: true }); } catch {}
  if (stateWatcher) return;
  try {
    stateWatcher = fs.watch(STATE_DIR, (ev, fn) => {
      const name = String(fn || '');
      if (!name.endsWith('.html')) return;
      const pg = pages.get(name.slice(0, -5));
      if (pg) stateCheckDelay(pg, 35);
    });
    stateWatcher.on('error', () => { try { stateWatcher.close(); } catch {} stateWatcher = null; });
  } catch (e) { console.warn('[state] fs.watch недоступен:', e.message); }
}
initStateWatch();
setInterval(() => { for (const pg of pages.values()) checkStateFile(pg); }, 5000).unref?.();

// ---------- отрисовка JS-страниц в headless Chrome/Edge (снимок для миниатюры) ----------
function findBrowser() {
  const env = String(process.env.UI_EDITOR_BROWSER || process.env.UI_STUDIO_BROWSER || '').trim();
  if (env) { try { if (fs.statSync(env).isFile()) return env; } catch {} }
  const cands = [];
  if (process.platform === 'win32') {
    const roots = [process.env.PROGRAMFILES, process.env['PROGRAMFILES(X86)'], process.env.LOCALAPPDATA].filter(Boolean);
    for (const r of roots) {
      cands.push(path.join(r, 'Google', 'Chrome', 'Application', 'chrome.exe'));
      cands.push(path.join(r, 'Microsoft', 'Edge', 'Application', 'msedge.exe'));
      cands.push(path.join(r, 'Chromium', 'Application', 'chrome.exe'));
    }
  } else if (process.platform === 'darwin') {
    cands.push('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge', '/Applications/Chromium.app/Contents/MacOS/Chromium');
  } else {
    cands.push('/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/microsoft-edge', '/usr/bin/microsoft-edge-stable');
  }
  for (const c of cands) { try { if (fs.statSync(c).isFile()) return c; } catch {} }
  return null;
}
function rmTempDir(dir) {
  try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 8, retryDelay: 150 }); }
  catch { setTimeout(() => { try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 4, retryDelay: 200 }); } catch {} }, 1500).unref?.(); }
}
const sleepMs = (ms) => new Promise((r) => setTimeout(r, ms));
function killBrowser(cp) {
  try {
    if (!cp) return;
    if (process.platform === 'win32' && cp.pid) spawnSync('taskkill', ['/pid', String(cp.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
    else cp.kill('SIGKILL');
  } catch {}
}
function getJson(port, pathname) {
  return new Promise((resolve, reject) => {
    const req = http.get({ host: '127.0.0.1', port, path: pathname, timeout: 4000 }, (res) => {
      let s = '';
      res.setEncoding('utf8');
      res.on('data', (c) => { s += c; });
      res.on('end', () => { try { resolve(JSON.parse(s)); } catch (e) { reject(e); } });
    });
    req.on('error', reject);
    req.on('timeout', () => { req.destroy(new Error('timeout')); });
  });
}
// Открывает url в headless Chrome/Edge через CDP: ждёт загрузку и «успокоение» DOM, забирает PNG-снимок.
function renderShot(url, { w = 1280, h = 800, timeoutMs = 16000 } = {}) {
  return new Promise((resolve) => {
    const exe = findBrowser();
    if (!exe) return resolve({ ok: false, error: 'no-browser' });
    if (typeof WebSocket !== 'function') return resolve({ ok: false, error: 'no-websocket' });
    let prof;
    try { prof = fs.mkdtempSync(path.join(os.tmpdir(), 'ui-ai-editor-br-')); }
    catch { return resolve({ ok: false, error: 'tmp' }); }
    let cp = null, ws = null, done = false, timer = null;
    const finish = (r) => {
      if (done) return; done = true;
      clearTimeout(timer);
      try { if (ws) ws.close(); } catch {}
      killBrowser(cp);
      rmTempDir(prof);
      resolve(r);
    };
    const args = [
      '--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run', '--no-default-browser-check',
      '--disable-extensions', '--disable-sync', '--disable-background-networking', '--mute-audio', '--disable-breakpad',
      '--remote-debugging-port=0', '--user-data-dir=' + prof, 'about:blank',
    ];
    try { cp = spawn(exe, args, { stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true }); }
    catch { rmTempDir(prof); return resolve({ ok: false, error: 'spawn' }); }
    timer = setTimeout(() => finish({ ok: false, error: 'timeout' }), timeoutMs);
    cp.on('error', () => finish({ ok: false, error: 'spawn' }));
    cp.on('close', () => { if (!done) finish({ ok: false, error: 'exit' }); });
    let errBuf = '', started = false;
    cp.stderr.on('data', (c) => {
      if (started) return;
      errBuf += c.toString();
      const m = errBuf.match(/DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)\//);
      if (m) { started = true; run(parseInt(m[1], 10)).catch((e) => finish({ ok: false, error: 'cdp', detail: e && e.message })); }
    });

    async function run(port) {
      let list = null;
      for (let i = 0; i < 25 && !list; i++) {
        try { list = await getJson(port, '/json/list'); } catch { await sleepMs(100); }
      }
      const target = (list || []).find((t) => t.type === 'page' && t.webSocketDebuggerUrl) || (list || []).find((t) => t.webSocketDebuggerUrl);
      if (!target) throw new Error('no page target');
      ws = new WebSocket(target.webSocketDebuggerUrl);
      let seq = 0;
      const waits = new Map();
      const send = (method, params = {}) => new Promise((res, rej) => {
        const id = ++seq;
        waits.set(id, { res, rej });
        try { ws.send(JSON.stringify({ id, method, params })); } catch (e) { waits.delete(id); rej(e); }
      });
      const opened = new Promise((res, rej) => {
        ws.addEventListener('open', () => res(), { once: true });
        ws.addEventListener('error', () => rej(new Error('ws error')), { once: true });
        ws.addEventListener('close', () => rej(new Error('ws closed')), { once: true });
      });
      ws.addEventListener('message', (ev) => {
        let msg; try { msg = JSON.parse(String(ev.data)); } catch { return; }
        if (msg.id && waits.has(msg.id)) {
          const wt = waits.get(msg.id); waits.delete(msg.id);
          if (msg.error) wt.rej(new Error(msg.error.message || 'cdp error')); else wt.res(msg.result || {});
        }
      });
      await opened;
      await send('Page.enable');
      await send('Runtime.enable');
      try { await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false }); } catch {}
      await send('Page.navigate', { url });
      // ждём: readyState complete + содержимое DOM не меняется ~0.5 c (но не дольше 6 c)
      const t0 = Date.now();
      let lastSig = '', stable = 0;
      while (Date.now() - t0 < 6000) {
        await sleepMs(180);
        let v = '';
        try {
          const r = await send('Runtime.evaluate', { returnByValue: true, expression: "(function(){try{var b=document.body;return document.readyState+'|'+(b?b.innerText.length:0)+'|'+document.querySelectorAll('*').length+'|'+performance.getEntriesByType('resource').length}catch(e){return 'err'}})()" });
          v = r && r.result && typeof r.result.value === 'string' ? r.result.value : '';
        } catch { continue; }
        if (!v || v === 'err') continue;
        if (v === lastSig) stable++; else { stable = 0; lastSig = v; }
        if (v.indexOf('complete|') === 0 && stable >= 3) break;
      }
      let file = null;
      try {
        const sr = await send('Page.captureScreenshot', { format: 'png', fromSurface: true });
        if (sr && sr.data) file = Buffer.from(sr.data, 'base64');
      } catch {}
      finish({ ok: !!file, file, error: file ? null : 'empty' });
    }
  });
}
const thumbCache = new Map();   // "путь|mtime|rev|h" -> png
const THUMB_W = 1280;

function readBody(req, limit = 2 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', (c) => { size += c.length; if (size > limit) { reject(new Error('too large')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}
function json(res, code, obj) {
  res.writeHead(code, { 'Content-Type': MIME['.json'], 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(obj));
}
function sendFile(res, file) {
  fs.readFile(file, (err, buf) => {
    if (err) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('not found'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    res.end(buf);
  });
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    const p = url.pathname;

    // ---- список папок/файлов для диалога «Открыть» ----
    if (req.method === 'GET' && p === '/__live/fs') {
      const q = (url.searchParams.get('dir') || '').trim();
      let target = q ? path.resolve(q) : (lastFsDir || os.homedir());
      let selected = null, st = null;
      try { st = fs.statSync(target); } catch { st = null; }
      const fail = (error, dir) => json(res, 200, { ok: false, error, dir: dir || target, parent: null, places: fsPlaces(), dirs: [], files: [] });
      if (!st) return fail('not-found');
      if (st.isFile()) {
        const ext = path.extname(target).toLowerCase();
        if (!HTML_EXTS.has(ext) && !MD_EXTS.has(ext)) return fail('not-html', path.dirname(target));
        selected = target; target = path.dirname(target);
      } else if (!st.isDirectory()) return fail('not-found');
      let entries;
      try { entries = fs.readdirSync(target, { withFileTypes: true }); } catch { return fail('denied'); }
      const dirs = [], files = [];
      for (const d of entries) {
        if (d.name.startsWith('.')) continue;
        if (d.name === 'node_modules' || d.name === '$RECYCLE.BIN' || d.name === 'System Volume Information') continue;
        const full = path.join(target, d.name);
        let isDir = d.isDirectory(), isFile = d.isFile();
        if (d.isSymbolicLink()) { try { const s2 = fs.statSync(full); isDir = s2.isDirectory(); isFile = s2.isFile(); } catch { continue; } }
        if (isDir) { dirs.push({ name: d.name, path: full }); continue; }
        const ext = path.extname(d.name).toLowerCase();
        if (isFile && (HTML_EXTS.has(ext) || MD_EXTS.has(ext))) {
          let size = 0, mtime = 0;
          try { const st2 = fs.statSync(full); size = st2.size; mtime = Math.round(st2.mtimeMs); } catch {}
          files.push({ name: d.name, path: full, size, mtime, kind: HTML_EXTS.has(ext) ? 'html' : 'md' });
        }
      }
      const cmp = (a, b) => a.name.localeCompare(b.name, 'ru', { numeric: true, sensitivity: 'base' });
      dirs.sort(cmp); files.sort(cmp);
      const par = path.dirname(target);
      lastFsDir = target;
      // token — чтобы диалог «Открыть» мог показать миниатюру файла из /local-res/<token>/…
      const token = tokenForDir(target);
      return json(res, 200, { ok: true, dir: target, parent: par !== target ? par : null, sep: path.sep, token, places: fsPlaces(), dirs: dirs.slice(0, 500), files: files.slice(0, 500), select: selected });
    }

    // ---- открыть страницу: выдать URL для iframe ----
    if (req.method === 'POST' && p === '/__live/open') {
      let body = {};
      try { body = JSON.parse(await readBody(req)); } catch {}
      const info = parseOpenPath(body.path);
      if (info.error) return json(res, info.code, { ok: false, error: info.error, reason: info.reason || '' });
      const token = tokenForDir(info.dir);
      lastFsDir = info.dir;
      if (info.kind === 'md') {
        // Markdown: отдаём текст файла — редактор работает с ним на клиенте, сохраняет через /__live/md-save
        let content = '';
        try { content = fs.readFileSync(info.file, 'utf8'); } catch { return json(res, 500, { ok: false, error: 'read' }); }
        addVersion(info.file, info.name, content, 'open', 'Оригинал при открытии');
        rememberRecent(info.file, info.name, 'md');
        console.log(`[open] ${info.file} (Markdown)`);
        return json(res, 200, {
          ok: true, kind: 'md', path: info.file, name: info.name, baseName: path.basename(info.file, info.ext),
          size: info.st.size, mtime: Math.round(info.st.mtimeMs), content,
        });
      }
      const pg = getPage(info.file, info.name);
      let origContent = null;
      try { origContent = fs.readFileSync(info.file, 'utf8'); } catch {}
      // fresh: явное открытие файла — открыть оригинал с диска, а черновик этой страницы (если был) отбросить.
      // Без fresh (восстановление вкладки после F5, ?open= без fresh) черновик подставляется как раньше.
      if (body.fresh) {
        const hadDraft = pg.hasSaved || pg.html != null;
        // черновик перед принудительным открытием заново — в журнал версий, чтобы его можно было вернуть
        if (hadDraft && pg.html != null && (origContent == null || pg.html !== origContent)) {
          addVersion(info.file, info.name, pg.html, 'draft', 'Черновик перед открытием заново');
        }
        try { fs.unlinkSync(stateHtmlPath(pg.id)); } catch {}
        try { fs.unlinkSync(stateMetaPath(pg.id)); } catch {}
        pg.hasSaved = false; pg.html = null; pg.pendingRaw = null; pg.lastDraftSnap = 0;
        if (hadDraft) {
          pg.rev++; pg.updatedAt = Date.now();
          cancelRequestForPage(pg, 'user-edit');
          broadcastPage(pg, { type: 'state', rev: pg.rev, by: String(body.clientId || 'reset'), page: pg.id, reset: true });
          console.log(`[open] черновик отброшен: ${pg.name}`);
        }
      }
      // снимок оригинала при открытии (одинаковое содержимое в журнал повторно не пишется)
      if (origContent != null) addVersion(info.file, info.name, origContent, 'open', 'Оригинал при открытии');
      rememberRecent(info.file, info.name, 'html');
      if (!requestActive() && pageQueue(pg.id).length) promoteNextQueued();
      console.log(`[open] ${info.file}${pg.hasSaved ? ` · сохранённые правки rev=${pg.rev}` : ''}${body.fresh ? ' (оригинал)' : ''}`);
      return json(res, 200, {
        ok: true, kind: 'html', path: info.file, name: info.name, baseName: path.basename(info.file, info.ext),
        url: '/local-res/' + token + '/' + encodeURIComponent(info.name),
        page: pg.id, rev: pg.rev, saved: pg.hasSaved, updatedAt: pg.updatedAt, stateFile: stateHtmlPath(pg.id),
      });
    }

    // ---- последние открытые файлы (для панели «Последние» в диалоге «Открыть») ----
    if (req.method === 'GET' && p === '/__live/recent') {
      return json(res, 200, { ok: true, items: recentAlive() });
    }

    // ---- журнал версий файла: список снимков ----
    if (req.method === 'GET' && p === '/__live/versions') {
      const q = (url.searchParams.get('path') || '').trim();
      if (!q) return json(res, 400, { ok: false, error: 'bad-request' });
      const file = path.resolve(q);
      return json(res, 200, { ok: true, path: file, name: path.basename(file), items: listVersions(file) });
    }

    // ---- вернуть версию из журнала: HTML — в черновик, Markdown — текстом в редактор ----
    if (req.method === 'POST' && p === '/__live/version-restore') {
      let body = {};
      try { body = JSON.parse(await readBody(req, 32 * 1024 * 1024)); } catch {}
      const versionId = String((body && body.versionId) || '');
      let pg0 = pages.get(String((body && body.page) || ''));
      let file = pg0 ? pg0.path : '';
      if (!file && body && typeof body.path === 'string' && body.path.trim()) file = path.resolve(body.path.trim());
      if (!file || !versionId) return json(res, 400, { ok: false, error: 'bad-request' });
      const v = readVersionContent(file, versionId);
      if (!v) return json(res, 404, { ok: false, error: 'no-version' });
      const ext = path.extname(file).toLowerCase();
      if (MD_EXTS.has(ext)) {
        console.log(`[versions] версия загружена в редактор (Markdown): ${path.basename(file)} · ${v.item.label}`);
        return json(res, 200, { ok: true, kind: 'md', content: v.content, item: v.item });
      }
      if (!HTML_EXTS.has(ext)) return json(res, 400, { ok: false, error: 'bad-kind' });
      const pg = pg0 || getPage(file, body && typeof body.name === 'string' ? body.name : '');
      // текущий черновик перед заменой — тоже в журнал, чтобы возврат можно было отменить
      if (pg.hasSaved && pg.html != null && pg.html !== v.content) snapshotDraft(pg, 'Черновик перед возвратом версии');
      pg.rev++; pg.updatedAt = Date.now();
      if (!writeStateFile(pg, v.content)) return json(res, 500, { ok: false, error: 'write' });
      cancelRequestForPage(pg, 'user-edit');
      broadcastPage(pg, { type: 'state', rev: pg.rev, by: String((body && body.clientId) || 'version'), page: pg.id });
      console.log(`[versions] версия возвращена в черновик: ${pg.name} · ${v.item.label}`);
      return json(res, 200, { ok: true, kind: 'html', rev: pg.rev, item: v.item });
    }

    // ---- сохранить Markdown в оригинал (с резервной копией .bak) ----
    if (req.method === 'POST' && p === '/__live/md-save') {
      let body = {};
      try { body = JSON.parse(await readBody(req, 32 * 1024 * 1024)); } catch {}
      if (!body || typeof body.path !== 'string' || !body.path.trim() || typeof body.content !== 'string') return json(res, 400, { ok: false, error: 'bad-request' });
      const content = body.content;
      if (content.length > 24 * 1024 * 1024) return json(res, 413, { ok: false, error: 'too-large' });
      const file = path.resolve(body.path);
      const ext = path.extname(file).toLowerCase();
      if (!MD_EXTS.has(ext)) return json(res, 400, { ok: false, error: 'not-md' });
      let st = null; try { st = fs.statSync(file); } catch {}
      if (!st || !st.isFile()) return json(res, 404, { ok: false, error: 'no-file' });
      let origNow = null; try { origNow = fs.readFileSync(file, 'utf8'); } catch {}
      // резервная копия: самый первый оригинал сохраняем один раз, следующие сохранения её не перезаписывают
      const origExt = path.extname(file), baseName = path.basename(file, origExt);
      const backup = path.join(path.dirname(file), baseName + '.bak' + origExt);
      const backupName = path.basename(backup);
      try {
        if (!fs.existsSync(backup)) fs.copyFileSync(file, backup);
      } catch (e) {
        console.error('[md] не удалось сделать резервную копию:', e.message);
        return json(res, 500, { ok: false, error: 'backup' });
      }
      let wrote = false, lastErr = null;
      for (let a = 0; a < 4 && !wrote; a++) {
        try { fs.writeFileSync(file, content, 'utf8'); wrote = true; }
        catch (e) { lastErr = e; sleepSync(70); }
      }
      if (!wrote) { console.error('[md] ошибка записи оригинала:', lastErr && lastErr.message); return json(res, 500, { ok: false, error: 'write' }); }
      if (origNow != null && origNow !== content) addVersion(file, path.basename(file), origNow, 'original', 'Оригинал перед сохранением');
      addVersion(file, path.basename(file), content, 'save', 'Сохранено в оригинал');
      console.log(`[md] правки записаны в оригинал: ${file} (резервная копия: ${backupName})`);
      return json(res, 200, { ok: true, backup: backupName, path: file });
    }

    if (req.method === 'GET' && p === '/__live/health') return json(res, 200, { ok: true, rev: 0, pages: pages.size });

    // ---- текущий запрос агенту и очередь (read-only; для моста в чат и наблюдателей) ----
    if (req.method === 'GET' && p === '/__live/agent-request') return json(res, 200, { ok: true, request: request || null, queue: queueSummary() });

    // ---- остановка сервера (действие «Остановить» в харнесе / ui-ai-editor stop) ----
    // Принимается только POST с JSON: «простой» межсайтовый POST из чужой вкладки не пройдёт (нужен предварительный CORS-запрос).
    if (req.method === 'POST' && p === '/__live/shutdown') {
      if (!String(req.headers['content-type'] || '').toLowerCase().includes('application/json')) {
        return json(res, 415, { ok: false, error: 'json-required' });
      }
      console.log('[server] остановка по запросу');
      json(res, 200, { ok: true });
      setTimeout(shutdownServer, 80);
      return;
    }

    // ---- сохранение правок страницы (автосохранение из окна) ----
    if (req.method === 'POST' && p === '/__live/state') {
      let body = {};
      try { body = JSON.parse(await readBody(req, 32 * 1024 * 1024)); } catch {}
      if (!body || typeof body.path !== 'string' || !body.path.trim() || typeof body.html !== 'string') return json(res, 400, { ok: false, error: 'bad-request' });
      const html = body.html;
      if (html.length > 24 * 1024 * 1024) return json(res, 413, { ok: false, error: 'too-large' });
      const pg = getPage(body.path, typeof body.name === 'string' ? body.name : '');
      if (pg.hasSaved && pg.html === html) return json(res, 200, { ok: true, rev: pg.rev, same: true, updatedAt: pg.updatedAt });
      pg.rev++; pg.updatedAt = Date.now();
      if (!writeStateFile(pg, html)) return json(res, 500, { ok: false, error: 'write' });
      // снимок черновика в журнал версий — не чаще раза в минуту на файл
      const nowMs = Date.now();
      if (!pg.lastDraftSnap || nowMs - pg.lastDraftSnap >= 60000) {
        pg.lastDraftSnap = nowMs;
        snapshotDraft(pg, 'Черновик (автосохранение)');
      }
      cancelRequestForPage(pg, 'user-edit');
      broadcastPage(pg, { type: 'state', rev: pg.rev, by: String(body.clientId || 'edit'), page: pg.id });
      return json(res, 200, { ok: true, rev: pg.rev, updatedAt: pg.updatedAt });
    }

    // ---- «Сохранить в оригинал»: записать правки в исходный файл (со страховочной копией) ----
    if (req.method === 'POST' && p === '/__live/state-commit') {
      let body = {};
      try { body = JSON.parse(await readBody(req, 32 * 1024 * 1024)); } catch {}
      if (!body || typeof body.html !== 'string' || !body.html.trim()) return json(res, 400, { ok: false, error: 'bad-request' });
      const html = body.html;
      if (html.length > 24 * 1024 * 1024) return json(res, 413, { ok: false, error: 'too-large' });
      let pg = pages.get(String(body.page || ''));
      if (!pg && typeof body.path === 'string' && body.path.trim()) pg = getPage(body.path, typeof body.name === 'string' ? body.name : '');
      if (!pg) return json(res, 400, { ok: false, error: 'no-page' });
      if (!HTML_EXTS.has(path.extname(pg.path).toLowerCase())) return json(res, 400, { ok: false, error: 'not-html' });
      let st = null; try { st = fs.statSync(pg.path); } catch {}
      if (!st || !st.isFile()) return json(res, 404, { ok: false, error: 'no-file' });
      let origNow = null; try { origNow = fs.readFileSync(pg.path, 'utf8'); } catch {}
      // резервная копия: самый первый оригинал сохраняем один раз, следующие сохранения её не перезаписывают
      const ext = path.extname(pg.path), baseName = path.basename(pg.path, ext);
      const backup = path.join(path.dirname(pg.path), baseName + '.bak' + ext);
      const backupName = path.basename(backup);
      try {
        if (!fs.existsSync(backup)) fs.copyFileSync(pg.path, backup);
      } catch (e) {
        console.error('[commit] не удалось сделать резервную копию:', e.message);
        return json(res, 500, { ok: false, error: 'backup' });
      }
      let wrote = false, lastErr = null;
      for (let a = 0; a < 4 && !wrote; a++) {
        try { fs.writeFileSync(pg.path, html, 'utf8'); wrote = true; }
        catch (e) { lastErr = e; sleepSync(70); }
      }
      if (!wrote) { console.error('[commit] ошибка записи оригинала:', lastErr && lastErr.message); return json(res, 500, { ok: false, error: 'write' }); }
      if (origNow != null && origNow !== html) addVersion(pg.path, pg.name, origNow, 'original', 'Оригинал перед сохранением');
      addVersion(pg.path, pg.name, html, 'save', 'Сохранено в оригинал');
      // сохранённое состояние редактора для этой страницы больше не нужно — источник теперь сам оригинал
      try { fs.unlinkSync(stateHtmlPath(pg.id)); } catch {}
      try { fs.unlinkSync(stateMetaPath(pg.id)); } catch {}
      pg.hasSaved = false; pg.html = null; pg.pendingRaw = null; pg.lastDraftSnap = 0;
      pg.rev++; pg.updatedAt = Date.now();
      cancelRequestForPage(pg, 'user-edit');
      console.log(`[commit] правки записаны в оригинал: ${pg.path} (резервная копия: ${backupName})`);
      broadcastPage(pg, { type: 'state', rev: pg.rev, by: String(body.clientId || 'commit'), page: pg.id, committed: true });
      return json(res, 200, { ok: true, rev: pg.rev, backup: backupName, path: pg.path });
    }

    // ---- сброс всех правок страницы (вернуть оригинал) ----
    if (req.method === 'POST' && p === '/__live/state-reset') {
      let body = {};
      try { body = JSON.parse(await readBody(req)); } catch {}
      const pg = pages.get(String(body.page || ''));
      if (!pg) return json(res, 400, { ok: false, error: 'no-page' });
      // черновик перед удалением — в журнал версий (его можно вернуть через «Версии файла»)
      snapshotDraft(pg, 'Черновик перед сбросом');
      try { fs.unlinkSync(stateHtmlPath(pg.id)); } catch {}
      try { fs.unlinkSync(stateMetaPath(pg.id)); } catch {}
      pg.hasSaved = false; pg.html = null; pg.pendingRaw = null; pg.lastDraftSnap = 0;
      pg.rev++; pg.updatedAt = Date.now();
      cancelRequestForPage(pg, 'user-edit');
      console.log(`[state] правки сброшены: ${pg.name}, rev=${pg.rev}`);
      broadcastPage(pg, { type: 'state', rev: pg.rev, by: String(body.clientId || 'reset'), page: pg.id, reset: true });
      return json(res, 200, { ok: true, rev: pg.rev });
    }

    // ---- события окна: SSE (hello, state, clients, request, comments) ----
    if (req.method === 'GET' && p === '/__live/events') {
      const wantId = String(url.searchParams.get('page') || '');
      let pg = pages.get(wantId);
      // после перезапуска сервера страница могла ещё не открываться заново — поднимаем её с диска по пути
      if (!pg) {
        const pp = String(url.searchParams.get('path') || '').trim();
        if (pp) { const cand = getPage(pp, String(url.searchParams.get('name') || '')); if (cand.id === wantId) pg = cand; }
      }
      if (!pg) return json(res, 404, { ok: false, error: 'no-page' });
      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform', 'Connection': 'keep-alive', 'X-Accel-Buffering': 'no',
      });
      res.write('retry: 1500\n\n');
      pg.clients.add(res);
      sseSend(res, {
        type: 'hello', page: pg.id, rev: pg.rev, clients: pg.clients.size, updatedAt: pg.updatedAt,
        request: request && request.page === pg.id ? request : null,
        queue: queueSummary(),
        comments: pageComments(pg.id),
      });
      broadcastPage(pg, { type: 'clients', clients: pg.clients.size, page: pg.id });
      const ping = setInterval(() => { try { res.write(': ping\n\n'); } catch {} }, 15000);
      req.on('close', () => {
        clearInterval(ping);
        pg.clients.delete(res);
        broadcastPage(pg, { type: 'clients', clients: pg.clients.size, page: pg.id });
      });
      return;
    }

    // ---- запрос агенту (кнопка «Сделать красиво» / Shift+клик по ✨) ----
    if (req.method === 'POST' && p === '/__live/agent-request') {
      let body = {};
      try { body = JSON.parse(await readBody(req)); } catch {}
      const pg = pages.get(String(body.page || ''));
      if (!pg) return json(res, 400, { ok: false, error: 'no-page' });
      if (requestActive()) return json(res, 409, { ok: false, error: 'busy', request });
      const selection = (Array.isArray(body.selection) ? body.selection : []).filter((s) => typeof s === 'string' && s).slice(0, 300).map((s) => s.slice(0, 500));
      const text = String(body.text || 'Автовыравнивание').trim().slice(0, 1500) || 'Автовыравнивание';
      const device = body.device === 'mobile' ? 'mobile' : 'desktop';
      const reqObj = startRequest(pg, { kind: 'polish', text, selection, device });
      console.log(`[request] ${reqObj.id} ${pg.name}: ${text.slice(0, 90)}`);
      return json(res, 200, { ok: true, request: reqObj });
    }

    // ---- управление запросом агенту: пауза / продолжить / остановить ----
    if (req.method === 'POST' && p === '/__live/request-action') {
      let body = {};
      try { body = JSON.parse(await readBody(req)); } catch {}
      const pg = pages.get(String(body.page || ''));
      if (!pg) return json(res, 400, { ok: false, error: 'no-page' });
      if (!request || request.page !== pg.id) return json(res, 404, { ok: false, error: 'no-request' });
      const action = String(body.action || '');
      const now = new Date().toISOString();
      if (action === 'pause') {
        if (request.status === 'new') request = { ...request, status: 'paused', pausedAt: now };
      } else if (action === 'resume') {
        if (request.status === 'paused') {
          if (request.baseRev != null && request.baseRev !== pg.rev) {
            request = { ...request, status: 'cancelled', cancelReason: 'user-edit', cancelledAt: now };
            stalePages.add(pg.id);
            cancelQueuedForPage(pg, 'user-edit');
          } else request = { ...request, status: 'new', resumedAt: now };
        }
      } else if (action === 'cancel') {
        if (request.status === 'new' || request.status === 'paused') {
          request = { ...request, status: 'cancelled', cancelReason: 'user', cancelledAt: now };
          stalePages.add(pg.id);
          cancelQueuedForPage(pg, 'user');
        }
      } else return json(res, 400, { ok: false, error: 'bad-action' });
      writeRequestFile();
      broadcastRequest();
      console.log(`[request] ${action}: ${request.id} → ${request.status}`);
      return json(res, 200, { ok: true, request });
    }

    // ---- замечания: add / delete / send ----
    if (req.method === 'POST' && p === '/__live/comment') {
      let body = {};
      try { body = JSON.parse(await readBody(req)); } catch {}
      const pg = pages.get(String(body.page || ''));
      if (!pg) return json(res, 400, { ok: false, error: 'no-page' });
      const action = String(body.action || '');
      if (action === 'add') {
        const text = String(body.text || '').trim().slice(0, 1000);
        if (!text) return json(res, 400, { ok: false, error: 'empty' });
        const target = (Array.isArray(body.target) ? body.target : []).filter((s) => typeof s === 'string' && s).slice(0, 300).map((s) => s.slice(0, 400));
        if (!target.length) return json(res, 400, { ok: false, error: 'no-target' });
        const targetLabel = String(body.targetLabel || '').slice(0, 400);
        const cm = { id: newId('cm_'), createdAt: new Date().toISOString(), page: pg.id, target, targetLabel, text };
        comments.push(cm);
        writeCommentsFile();
        console.log(`[comments] добавлено (${pg.name}): ${text.slice(0, 60)}`);
        broadcastComments(pg);
        return json(res, 200, { ok: true, comments: pageComments(pg.id), comment: cm });
      }
      if (action === 'delete') {
        const id = String(body.id || '');
        const before = comments.length;
        comments = comments.filter((c) => !(c && c.id === id && c.page === pg.id));
        if (comments.length !== before) { writeCommentsFile(); broadcastComments(pg); }
        return json(res, 200, { ok: true, comments: pageComments(pg.id) });
      }
      if (action === 'send' || action === 'copy') {
        // copy — «Скопировать в чат для Агента»: запрос помечается silent, монитор/мост его не объявляют;
        // пользователь сам вставляет текст в чат харнесса и отправляет вручную.
        const silent = action === 'copy';
        const batch = pageComments(pg.id);
        if (!batch.length) return json(res, 200, { ok: false, error: 'no-comments', comments: [] });
        const lines = batch.map((c, i) => `${i + 1}) ${c.targetLabel || 'элемент'}: ${String(c.text || '').replace(/\s+/g, ' ').trim()}`);
        let text = `Замечания к странице (${batch.length}): ` + lines.join(' | ');
        if (text.length > 1500) text = text.slice(0, 1497) + '…';
        const sel = [];
        for (const c of batch) for (const t of c.target || []) if (!sel.includes(t)) sel.push(t);
        const fields = {
          kind: 'comments', text, selection: sel.slice(0, 300).map((s) => s.slice(0, 500)),
          device: body.device === 'mobile' ? 'mobile' : 'desktop', comments: batch,
        };
        if (silent) fields.silent = true;
        // Если агент ещё занят предыдущим запросом (new/paused) — замечания встают в очередь.
        const queued = requestActive() || requestQueue.length > 0;
        const reqObj = queued ? queueRequest(pg, fields) : startRequest(pg, fields);
        comments = comments.filter((c) => c.page !== pg.id);
        writeCommentsFile();
        const mark = silent ? ' [в чат, тихо]' : '';
        if (queued) {
          console.log(`[request] ${reqObj.id} ${pg.name}: замечания (${batch.length})${mark} → в очередь (${pageQueue(pg.id).length})`);
          if (!requestActive()) promoteNextQueued();
        } else {
          console.log(`[request] ${reqObj.id} ${pg.name}: замечания (${batch.length})${mark}`);
        }
        broadcastComments(pg);
        const out = { ok: true, request: reqObj, queued, queue: queueSummary(), comments: [] };
        if (silent) out.copyText = `UI/AI Editor${pg.name ? ' (' + pg.name + ')' : ''}: ${text}`;
        return json(res, 200, out);
      }
      return json(res, 400, { ok: false, error: 'bad-action' });
    }

    // ---- снимок страницы для миниатюры в диалоге «Открыть» (когда она рисуется скриптами) ----
    if (req.method === 'GET' && p === '/__live/thumb') {
      const info = parseHtmlPath(url.searchParams.get('path'));
      if (info.error) { res.writeHead(info.code === 404 ? 404 : 400, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end(info.error); }
      let hq = Math.round(parseFloat(url.searchParams.get('h')) || 800);
      hq = Math.max(400, Math.min(2400, hq));
      const token = tokenForDir(info.dir);
      const pg = getPage(info.file, info.name);
      let mtime = 0; try { mtime = fs.statSync(info.file).mtimeMs; } catch {}
      const key = info.file + '|' + mtime + '|' + pg.rev + '|' + (pg.hasSaved ? 1 : 0) + '|' + hq;
      let png = thumbCache.get(key);
      if (!png) {
        const pageUrl = 'http://' + hostForUrl + ':' + activePort + '/local-res/' + token + '/' + encodeURIComponent(info.name);
        const r = await renderShot(pageUrl, { w: THUMB_W, h: hq, timeoutMs: 16000 });
        if (!r.ok || !r.file) {
          console.error(`[thumb] не вышло: ${r.error || 'нет файла'} (${info.name})`);
          res.writeHead(502, { 'Content-Type': 'text/plain; charset=utf-8' });
          return res.end(r.error === 'no-browser' ? 'no-browser' : 'shot-failed');
        }
        png = r.file;
        thumbCache.set(key, png);
        while (thumbCache.size > 24) thumbCache.delete(thumbCache.keys().next().value);
      }
      res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'no-store', 'Content-Length': png.length });
      return res.end(png);
    }

    // ---- ресурсы папки открытой страницы ----
    if (req.method === 'GET' && p.startsWith('/local-res/')) {
      const rest = p.slice('/local-res/'.length);
      const slash = rest.indexOf('/');
      if (slash < 0) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('not found'); }
      const token = rest.slice(0, slash);
      const baseDir = localDirs.get(token);
      if (!baseDir) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('not found'); }
      let rel; try { rel = decodeURIComponent(rest.slice(slash + 1)); } catch { res.writeHead(400); return res.end('bad path'); }
      const file = path.resolve(baseDir, rel);
      if (file !== baseDir && !file.startsWith(baseDir + path.sep)) { res.writeHead(403); return res.end('forbidden'); }
      // страница, у которой есть сохранённые правки, отдаётся из ./data/state (оригинал на диске не меняется)
      const pg = pages.get(pageIdFor(file));
      if (pg && pg.hasSaved && pg.html != null && HTML_EXTS.has(path.extname(file).toLowerCase())) {
        res.writeHead(200, { 'Content-Type': MIME['.html'], 'Cache-Control': 'no-store' });
        return res.end(pg.html);
      }
      return sendFile(res, file);
    }

    // ---- статика оболочки: / и /__shell/<файл> ----
    if (req.method === 'GET' && (p === '/' || p.startsWith(SHELL_PREFIX))) {
      const rel = p === '/' ? 'index.html' : p.slice(SHELL_PREFIX.length);
      const file = path.resolve(PUBLIC_DIR, rel);
      if (file !== PUBLIC_DIR && !file.startsWith(PUBLIC_DIR + path.sep)) { res.writeHead(403); return res.end('forbidden'); }
      return sendFile(res, file);
    }

    // ---- корневые URL страницы («/assets/x.js» — так собирает Vite): берём из папки по Referer ----
    if (req.method === 'GET') {
      const m = String(req.headers.referer || '').match(/\/local-res\/(t_[a-z0-9]+)\//);
      const baseDir = m && localDirs.get(m[1]);
      if (baseDir) {
        let dec = ''; try { dec = decodeURIComponent(p); } catch {}
        const alt = dec ? path.resolve(baseDir, '.' + dec) : '';
        if (alt && alt !== baseDir && alt.startsWith(baseDir + path.sep)) return sendFile(res, alt);
      }
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('not found');
    }

    res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('method not allowed');
  } catch (e) {
    console.error('[http] ошибка:', e.message);
    try { res.writeHead(500); res.end('error'); } catch {}
  }
});

// Плавная остановка: закрыть наблюдатель, таймеры и SSE-потоки, затем сам сервер.
let shuttingDown = false;
function shutdownServer() {
  if (shuttingDown) return;
  shuttingDown = true;
  try { if (stateWatcher) stateWatcher.close(); } catch {}
  for (const t of stateCheckTimers.values()) clearTimeout(t);
  stateCheckTimers.clear();
  for (const pg of pages.values()) {
    for (const r of [...pg.clients]) { try { r.end(); } catch {} }
    pg.clients.clear();
  }
  setTimeout(() => process.exit(0), 400);   // страховка, если соединения не закроются сами
  try { server.close(() => process.exit(0)); server.closeAllConnections?.(); }
  catch { process.exit(0); }
}

function listen(port, attempt = 0) {
  server.once('error', (err) => {
    if (err.code === 'EADDRINUSE' && attempt < 12) listen(port + 1, attempt + 1);
    else { console.error('[server] ошибка:', err.message); process.exit(1); }
  });
  server.listen(port, HOST, () => {
    activePort = port;
    console.log(`UI/AI Editor: http://localhost:${port}`);
    console.log(`Правки сохраняются в ${STATE_DIR}, запрос агенту — ${REQ_FILE}`);
  });
}
listen(BASE_PORT);
