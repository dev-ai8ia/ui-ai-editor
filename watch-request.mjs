// Наблюдатель за data/agent-request.json и data/agent-request-queue.json: печатает одну строку
// AGENT_REQUEST на каждый новый запрос (и на каждую порцию замечаний, вставшую в очередь).
// Запускается агентом в фоне (Monitor / фоновая задача), чтобы кнопки «Сделать красиво» /
// «Отправить агенту» будили агента, а текст замечаний сразу появлялся в чате.
// Запросы с silent:true («Скопировать в чат для Агента») не печатаются: пользователь сам
// вставляет их текст в чат и отправляет вручную.
// Слежение через fs.watch (событие сразу после записи файла) + редкий опрос как страховка.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DATA_DIR = process.env.UI_LIVE_DATA ? path.resolve(process.env.UI_LIVE_DATA) : path.join(path.dirname(fileURLToPath(import.meta.url)), 'data');
const FILE = path.join(DATA_DIR, 'agent-request.json');
const QUEUE_FILE = path.join(DATA_DIR, 'agent-request-queue.json');
const announced = new Set();

function printRequest(r, status) {
  if (!r || !r.id || r.silent || announced.has(r.id)) return false;
  announced.add(r.id);
  console.log('AGENT_REQUEST ' + JSON.stringify({
    id: r.id, kind: r.kind || 'polish', status, text: r.text, selection: r.selection || [], device: r.device || 'desktop',
    comments: r.comments || [], page: r.pageName || '', pagePath: r.path || '', stateFile: r.stateFile || '',
    baseRev: r.baseRev,
  }));
  return true;
}

function check() {
  let r = null;
  try { r = JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch {}
  if (r && r.status === 'new') printRequest(r, 'new');
  let q = [];
  try { q = JSON.parse(fs.readFileSync(QUEUE_FILE, 'utf8')); } catch {}
  if (Array.isArray(q)) for (const it of q) if (it && it.status === 'queued') printRequest(it, 'queued');
}

let timer = 0;
function schedule() { clearTimeout(timer); timer = setTimeout(check, 50); }
check();
try {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const watcher = fs.watch(DATA_DIR, (ev, fn) => {
    if (!fn || fn === 'agent-request.json' || fn === 'agent-request-queue.json') schedule();
  });
  watcher.on('error', () => {});
} catch {}
setInterval(check, 5000);
