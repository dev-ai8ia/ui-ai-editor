#!/usr/bin/env node
// UI/AI Editor — запуск одной командой: ui-ai-editor [open <файл>] [--port N] [--data DIR] [--no-browser] | stop | mcp
// Сервер — один экземпляр: если уже работает, второй запуск его переиспользует; stop — останавливает его.
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SERVER = path.join(ROOT, 'server.mjs');
const MCP = path.join(ROOT, 'mcp.mjs');
const VERSION = (() => { try { return JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version || ''; } catch { return ''; } })();

const HELP = `UI/AI Editor ${VERSION ? 'v' + VERSION : ''}
  ui-ai-editor [файл]           запустить редактор и открыть его в браузере
  ui-ai-editor open <файл>      открыть HTML- или MD-файл
  ui-ai-editor stop             остановить работающий сервер
  ui-ai-editor mcp              запустить MCP-сервер (stdio) для ИИ-агента
Опции:
  --port N       порт (по умолчанию 5181 или env PORT)
  --data DIR     папка данных (по умолчанию ./data или env UI_LIVE_DATA)
  --no-browser   не открывать браузер
  -h, --help     эта справка
  -v, --version  версия`;

function parseArgs(argv) {
  const o = { cmd: '', file: '', port: Number(process.env.PORT || 5181), dataDir: process.env.UI_LIVE_DATA || '', noBrowser: false, help: false, version: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '-h' || a === '--help') o.help = true;
    else if (a === '-v' || a === '--version') o.version = true;
    else if (a === '--no-browser') o.noBrowser = true;
    else if (a === '--port') o.port = Number(argv[++i]);
    else if (a.startsWith('--port=')) o.port = Number(a.slice(7));
    else if (a === '--data') o.dataDir = argv[++i] || '';
    else if (a.startsWith('--data=')) o.dataDir = a.slice(7);
    else if (!o.cmd && (a === 'mcp' || a === 'open' || a === 'stop')) o.cmd = a;
    else if (!o.file && o.cmd !== 'mcp' && o.cmd !== 'stop') o.file = a;
  }
  if (!Number.isFinite(o.port) || o.port <= 0) o.port = 5181;
  return o;
}

function health(port, timeout = 600) {
  return new Promise((resolve) => {
    const req = http.get({ host: '127.0.0.1', port, path: '/__live/health', timeout }, (res) => {
      let s = '';
      res.setEncoding('utf8');
      res.on('data', (c) => { s += c; });
      res.on('end', () => { try { const j = JSON.parse(s); resolve(j && j.ok && typeof j.pages === 'number' ? j : null); } catch { resolve(null); } });
    });
    req.on('error', () => resolve(null));
    req.on('timeout', () => { req.destroy(); resolve(null); });
  });
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function findServer(basePort) {
  for (let p = basePort; p <= basePort + 12; p++) {
    if (await health(p)) return p;
  }
  return 0;
}

async function startServer(o) {
  const dataDir = o.dataDir ? path.resolve(o.dataDir) : path.join(ROOT, 'data');
  try { fs.mkdirSync(dataDir, { recursive: true }); } catch {}
  const logPath = path.join(dataDir, 'server.log');
  const env = { ...process.env, PORT: String(o.port) };
  if (o.dataDir) env.UI_LIVE_DATA = dataDir;
  else if (process.env.UI_LIVE_DATA) env.UI_LIVE_DATA = path.resolve(process.env.UI_LIVE_DATA);
  let fd = null;
  try { fd = fs.openSync(logPath, 'a'); } catch {}
  const child = spawn(process.execPath, [SERVER], {
    cwd: ROOT, env, detached: true, windowsHide: true,
    stdio: ['ignore', fd == null ? 'ignore' : fd, fd == null ? 'ignore' : fd],
  });
  child.unref();
  if (fd != null) { try { fs.closeSync(fd); } catch {} }
  for (let i = 0; i < 80; i++) {
    const p = await findServer(o.port);
    if (p) return { port: p, logPath };
    await sleep(80);
  }
  return null;
}

function openBrowser(url) {
  try {
    if (process.platform === 'win32') spawn('cmd.exe', ['/c', 'start', '', url], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
    else if (process.platform === 'darwin') spawn('open', [url], { detached: true, stdio: 'ignore' }).unref();
    else spawn('xdg-open', [url], { detached: true, stdio: 'ignore' }).unref();
  } catch {}
}

async function main() {
  const o = parseArgs(process.argv.slice(2));
  if (o.help) { console.log(HELP); return; }
  if (o.version) { console.log(VERSION || 'ui-ai-editor'); return; }

  if (o.cmd === 'mcp') {
    const env = { ...process.env };
    if (o.dataDir) env.UI_LIVE_DATA = path.resolve(o.dataDir);
    env.PORT = String(o.port);
    const child = spawn(process.execPath, [MCP], { cwd: ROOT, env, stdio: 'inherit' });
    child.on('exit', (code) => process.exit(code || 0));
    return;
  }

  if (o.cmd === 'stop') {
    const port = await findServer(o.port);
    if (!port) { console.log('Сервер не запущен.'); return; }
    let ok = false;
    try {
      const r = await fetch('http://127.0.0.1:' + port + '/__live/shutdown', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}',
      });
      const j = await r.json().catch(() => null);
      ok = !!(j && j.ok);
    } catch {}
    if (!ok) { console.error('Не удалось остановить сервер (порт ' + port + ').'); process.exit(1); }
    for (let i = 0; i < 40; i++) {
      if (!(await health(port))) { console.log('Сервер остановлен (порт ' + port + ').'); return; }
      await sleep(50);
    }
    console.error('Сервер не завершился (порт ' + port + ').'); process.exit(1);
  }

  let port = await findServer(o.port);
  let logPath = '';
  if (!port) {
    const started = await startServer(o);
    if (!started) { console.error('Не удалось запустить сервер UI/AI Editor. Порт: ' + o.port); process.exit(1); }
    port = started.port; logPath = started.logPath;
  }
  const base = 'http://127.0.0.1:' + port;
  console.log('UI/AI Editor: ' + base);
  if (logPath) console.log('Сервер запущен, лог: ' + logPath);

  let openParam = '';
  if (o.file) {
    const abs = path.resolve(process.cwd(), o.file);
    try {
      // fresh: явное открытие файла из командной строки — открываем оригинал с диска, а не черновик
      const r = await fetch(base + '/__live/open', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ path: abs, fresh: true }) });
      const j = await r.json();
      if (!j || !j.ok) { console.error('Не удалось открыть файл: ' + ((j && j.error) || 'ошибка')); process.exit(1); }
      openParam = '?open=' + encodeURIComponent(abs) + '&fresh=1';
      console.log('Файл: ' + abs);
    } catch (e) { console.error('Сервер не ответил: ' + e.message); process.exit(1); }
  }
  if (o.noBrowser) return;
  openBrowser(base + '/' + openParam);
  console.log('Браузер открыт. Чтобы остановить сервер: закройте процесс node с server.mjs (или перезагрузите компьютер).');
}

main().catch((e) => { console.error(e && e.message ? e.message : e); process.exit(1); });
