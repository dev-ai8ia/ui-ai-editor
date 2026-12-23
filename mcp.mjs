#!/usr/bin/env node
// UI/AI Editor — MCP-сервер (stdio, без зависимостей) для ИИ-агентов.
// Запуск: node mcp.mjs (или «ui-ai-editor mcp»). Инструменты: статус, запуск сервера, открыть файл,
// дождаться запроса пользователя, прочитать/записать состояние страницы, пауза/отмена запроса.
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import readline from 'node:readline';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = process.env.UI_LIVE_DATA ? path.resolve(process.env.UI_LIVE_DATA) : path.join(ROOT, 'data');
const REQ_FILE = path.join(DATA_DIR, 'agent-request.json');
const QUEUE_FILE = path.join(DATA_DIR, 'agent-request-queue.json');
const BASE_PORT = Number(process.env.PORT || 5181);
const VERSION = (() => { try { return JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version || '1.0.0'; } catch { return '1.0.0'; } })();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function readRequest() {
  try { const r = JSON.parse(fs.readFileSync(REQ_FILE, 'utf8')); return r && r.id ? r : null; } catch { return null; }
}
function readQueue() {
  try { const q = JSON.parse(fs.readFileSync(QUEUE_FILE, 'utf8')); return Array.isArray(q) ? q.filter((x) => x && x.id) : []; } catch { return []; }
}
function health(port, timeout = 500) {
  return new Promise((resolve) => {
    const req = http.get({ host: '127.0.0.1', port, path: '/__live/health', timeout }, (res) => {
      let s = '';
      res.setEncoding('utf8');
      res.on('data', (c) => { s += c; });
      res.on('end', () => { try { const j = JSON.parse(s); resolve(j && j.ok ? j : null); } catch { resolve(null); } });
    });
    req.on('error', () => resolve(null));
    req.on('timeout', () => { req.destroy(); resolve(null); });
  });
}
async function findServer() {
  for (let p = BASE_PORT; p <= BASE_PORT + 12; p++) if (await health(p)) return { port: p, url: 'http://127.0.0.1:' + p };
  return null;
}
async function api(method, pathname, body) {
  const srv = await findServer();
  if (!srv) throw new Error('Сервер UI/AI Editor не запущен (запусти: ui-ai-editor или node server.mjs)');
  const r = await fetch(srv.url + pathname, {
    method, headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const j = await r.json().catch(() => null);
  if (!j || !j.ok) throw new Error('Редактор ответил ошибкой: ' + ((j && j.error) || r.status));
  return j;
}

function waitForNewRequest(timeoutMs, afterId) {
  return new Promise((resolve) => {
    let done = false, watcher = null, iv = 0, to = 0;
    const finish = (v) => {
      if (done) return; done = true;
      if (iv) clearInterval(iv);
      if (to) clearTimeout(to);
      try { if (watcher) watcher.close(); } catch {}
      resolve(v);
    };
    const check = () => {
      const r = readRequest();
      if (r && r.status === 'new' && (!afterId || r.id !== afterId)) finish(r);
    };
    try {
      fs.mkdirSync(DATA_DIR, { recursive: true });
      watcher = fs.watch(DATA_DIR, (ev, fn) => { if (!fn || fn === 'agent-request.json') check(); });
      watcher.on('error', () => {});
    } catch {}
    iv = setInterval(check, 250);
    to = setTimeout(() => finish(null), timeoutMs);
    check();
  });
}

const TOOLS = [
  {
    name: 'editor_status',
    description: 'Состояние UI/AI Editor: запущен ли сервер, адрес, текущий запрос пользователя (agent-request) и папка данных. Если running=false — запусти сервер инструментом editor_start.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'editor_start',
    description: 'Проверить, запущен ли сервер UI/AI Editor, и запустить его в фоне, если нет. Вызывай сразу при старте скилла (в т.ч. /ui-ai-editor). Возвращает { running, started, url, dataDir }.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'editor_open',
    description: 'Открыть HTML- или MD-файл в UI/AI Editor. Возвращает данные страницы и editorUrl — адрес редактора с этим файлом. Если оболочка умеет показывать веб-страницу в своей боковой панели (встроенный браузер/панель предпросмотра) — покажи editorUrl там; иначе открой его в браузере пользователя. В чате всегда дай обе ссылки: «в боковой панели» и «в браузере».',
    inputSchema: { type: 'object', properties: { path: { type: 'string', description: 'Абсолютный путь к .html/.htm/.xhtml/.md файлу' } }, required: ['path'], additionalProperties: false },
  },
  {
    name: 'editor_wait_request',
    description: 'Ждать новый запрос от пользователя (кнопка «Сделать красиво» / Shift+клик по ✨ или отправленные замечания; сюда же приходит следующий запрос из очереди, когда предыдущий выполнен). Возвращает объект request со status=new, текстом, селекторами, stateFile и baseRev — или null при таймауте.',
    inputSchema: { type: 'object', properties: { timeoutSec: { type: 'number', description: 'Сколько ждать, секунд (по умолчанию 30, максимум 300)' }, afterId: { type: 'string', description: 'id уже обработанного запроса — его не возвращать' } }, additionalProperties: false },
  },
  {
    name: 'editor_get_request',
    description: 'Текущий запрос пользователя из data/agent-request.json (или null) и очередь следующих запросов (queue). Проверяй status: new — можно работать; paused — пауза; cancelled — остановлен, правки не применять; done — выполнен. Замечания, отправленные пока агент занят, лежат в queue со status queued и становятся активными по одному после завершения текущего запроса.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'editor_read_state',
    description: 'Прочитать текущий HTML страницы из stateFile запроса. Если сохранённого состояния ещё нет (exists=false), вернётся originalHtml из исходного файла — правь его и сохраняй через editor_write_state.',
    inputSchema: { type: 'object', properties: { requestId: { type: 'string', description: 'id запроса (по умолчанию — текущий)' } }, additionalProperties: false },
  },
  {
    name: 'editor_write_state',
    description: 'Записать исправленный HTML в stateFile запроса. Работает только для запроса со status=new; если запрос на паузе, отменён или страница менялась — вернёт ошибку, правка не применится. Редактор сам подхватит файл и обновит страницу у пользователя. Возвращает nextRequest — следующий запрос из очереди, если он уже стал активным (status=new): его тоже нужно обработать в этом же ответе, и так до пустой очереди.',
    inputSchema: { type: 'object', properties: { requestId: { type: 'string' }, html: { type: 'string' } }, required: ['requestId', 'html'], additionalProperties: false },
  },
  {
    name: 'editor_request_action',
    description: 'Управление запросом пользователя: pause — пауза, resume — продолжить, cancel — остановить (правки агента больше не принимаются).',
    inputSchema: { type: 'object', properties: { action: { type: 'string', enum: ['pause', 'resume', 'cancel'] } }, required: ['action'], additionalProperties: false },
  },
];

function writeStateFileSafe(file, html) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  let lastErr = null;
  for (let a = 0; a < 4; a++) {
    try { fs.writeFileSync(file, html, 'utf8'); return; } catch (e) { lastErr = e; try { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 70); } catch {} }
  }
  throw new Error('Не удалось записать файл состояния: ' + (lastErr && lastErr.message));
}

async function callTool(name, args) {
  args = args && typeof args === 'object' ? args : {};
  if (name === 'editor_status') {
    const srv = await findServer();
    return { server: srv ? srv.url : null, running: !!srv, dataDir: DATA_DIR, request: readRequest(), queue: readQueue() };
  }
  if (name === 'editor_start') {
    const already = await findServer();
    if (already) return { running: true, started: false, url: already.url, dataDir: DATA_DIR };
    const cli = path.join(ROOT, 'bin', 'ui-ai-editor.mjs');
    const env = { ...process.env, PORT: String(BASE_PORT), UI_LIVE_DATA: DATA_DIR };
    await new Promise((resolve) => {
      let done = false, timer = 0;
      const fin = () => { if (done) return; done = true; clearTimeout(timer); resolve(); };
      try {
        const child = spawn(process.execPath, [cli, '--no-browser', '--port', String(BASE_PORT), '--data', DATA_DIR], {
          cwd: ROOT, env, stdio: 'ignore', windowsHide: true,
        });
        child.on('exit', fin);
        child.on('error', fin);
      } catch { return fin(); }
      timer = setTimeout(() => { try { fin(); } catch {} }, 15000);
    });
    for (let i = 0; i < 60; i++) {
      const srv = await findServer();
      if (srv) return { running: true, started: true, url: srv.url, dataDir: DATA_DIR };
      await sleep(100);
    }
    throw new Error('Не удалось запустить сервер UI/AI Editor (порт ' + BASE_PORT + '). Запусти вручную: node bin/ui-ai-editor.mjs --no-browser');
  }
  if (name === 'editor_open') {
    if (typeof args.path !== 'string' || !args.path.trim()) throw new Error('Нужен path — путь к файлу');
    const abs = path.resolve(String(args.path).trim());
    const r = await api('POST', '/__live/open', { path: abs });
    const srv = await findServer();
    if (srv && r && typeof r === 'object') r.editorUrl = srv.url + '/?open=' + encodeURIComponent(abs);
    return r;
  }
  if (name === 'editor_wait_request') {
    const sec = Math.max(1, Math.min(300, Number(args.timeoutSec) || 30));
    const r = await waitForNewRequest(Math.round(sec * 1000), args.afterId ? String(args.afterId) : '');
    return { request: r };
  }
  if (name === 'editor_get_request') return { request: readRequest(), queue: readQueue() };
  if (name === 'editor_read_state') {
    const req = readRequest();
    if (!req) throw new Error('Нет активного запроса');
    if (args.requestId && String(args.requestId) !== req.id) throw new Error('Запрос с таким id не найден (текущий: ' + req.id + ')');
    const stateFile = req.stateFile || '';
    let html = null, exists = false;
    try { html = fs.readFileSync(stateFile, 'utf8'); exists = true; } catch {}
    const out = { requestId: req.id, status: req.status, stateFile, exists, html };
    if (!exists) {
      try { out.originalHtml = fs.readFileSync(req.path, 'utf8'); out.originalPath = req.path; } catch {}
    }
    return out;
  }
  if (name === 'editor_write_state') {
    const req = readRequest();
    if (!req) throw new Error('Нет активного запроса');
    if (String(args.requestId || '') !== req.id) throw new Error('Запрос с таким id не найден (текущий: ' + req.id + ')');
    if (req.status !== 'new') throw new Error('Запрос в статусе «' + req.status + '» — правку применять нельзя');
    if (typeof args.html !== 'string' || !args.html.trim()) throw new Error('Нужен html — содержимое страницы');
    if (args.html.length > 24 * 1024 * 1024) throw new Error('Слишком большой HTML (больше 24 МБ)');
    const stateFile = req.stateFile;
    writeStateFileSafe(stateFile, args.html);
    // Сервер подхватит файл примерно через 0.1–0.2 с: дождёмся, пока запрос закроется (done)
    // или станет активным следующий из очереди (new с другим id), и вернём его в nextRequest.
    let cur = readRequest();
    for (let i = 0; i < 20; i++) {
      cur = readRequest();
      if (!cur) break;
      if (cur.id !== req.id) break;
      const q = readQueue();
      if (cur.status === 'done' && !q.length) break;
      if (cur.status !== 'new' && cur.status !== 'done') break;
      await sleep(100);
    }
    const nextRequest = cur && cur.id !== req.id && cur.status === 'new' ? cur : null;
    return { ok: true, requestId: req.id, stateFile, bytes: Buffer.byteLength(args.html, 'utf8'), request: cur, nextRequest, queue: readQueue() };
  }
  if (name === 'editor_request_action') {
    const action = String(args.action || '');
    if (!['pause', 'resume', 'cancel'].includes(action)) throw new Error('action: pause | resume | cancel');
    const req = readRequest();
    if (!req) throw new Error('Нет активного запроса');
    const r = await api('POST', '/__live/request-action', { page: req.page, action });
    return { ok: true, request: r.request };
  }
  throw new Error('Неизвестный инструмент: ' + name);
}

function send(obj) { process.stdout.write(JSON.stringify(obj) + '\n'); }
function reply(id, result) { send({ jsonrpc: '2.0', id, result }); }
function replyError(id, code, message) { send({ jsonrpc: '2.0', id, error: { code, message } }); }

async function handleMessage(msg) {
  if (!msg || msg.jsonrpc !== '2.0') return;
  const { id, method, params } = msg;
  const isNotification = id === undefined || id === null;
  try {
    if (method === 'initialize') {
      const proto = (params && params.protocolVersion) || '2024-11-05';
      reply(id, { protocolVersion: proto, capabilities: { tools: {} }, serverInfo: { name: 'ui-ai-editor', version: VERSION } });
      return;
    }
    if (method === 'notifications/initialized' || method === 'notifications/cancelled') return;
    if (method === 'ping') { if (!isNotification) reply(id, {}); return; }
    if (method === 'tools/list') { reply(id, { tools: TOOLS }); return; }
    if (method === 'tools/call') {
      const name = params && params.name;
      if (!TOOLS.some((t) => t.name === name)) return replyError(id, -32602, 'Неизвестный инструмент: ' + name);
      try {
        const result = await callTool(name, params && params.arguments);
        reply(id, { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] });
      } catch (e) {
        reply(id, { content: [{ type: 'text', text: 'Ошибка: ' + (e && e.message ? e.message : String(e)) }], isError: true });
      }
      return;
    }
    if (!isNotification) replyError(id, -32601, 'Метод не найден: ' + method);
  } catch (e) {
    if (!isNotification) replyError(id, -32603, e && e.message ? e.message : 'internal error');
  }
}

const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
rl.on('line', (line) => {
  const s = line.trim();
  if (!s) return;
  let msg;
  try { msg = JSON.parse(s); } catch { return; }
  handleMessage(msg);
});
rl.on('close', () => process.exit(0));
