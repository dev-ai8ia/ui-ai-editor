# Agent protocol reference

Detailed reference for the UI/AI Editor agent protocol. The short version is in `SKILL.md`.

## Startup: check the server and open the editor

Do this first on every activation of the skill (including `/ui-ai-editor`), before waiting for a request:

1. **Ensure the server is running.**
   - MCP: `editor_status` → if `running: false`, call `editor_start` (starts the server in the background if needed and returns `url`).
   - CLI (no MCP): `node bin/ui-ai-editor.mjs --no-browser` from the skill folder. It reuses a running server or starts a detached one, prints `UI/AI Editor: http://127.0.0.1:<port>`, and exits. Check `GET http://127.0.0.1:<port>/__live/health` → `{ "ok": true, ... }`.
2. **Open the editor where the harness allows.**
   - Preferred: the harness's own side panel (embedded browser / webview / preview panel) pointed at the editor URL; use `--no-browser` so a system browser does not pop up as well.
   - Fallback: the user's default browser (`start "" "<url>"` on Windows, `open "<url>"` on macOS, `xdg-open "<url>"` on Linux; CLI `node bin/ui-ai-editor.mjs <file>` without `--no-browser` does this).
   - Editor URL: `http://127.0.0.1:5181/` (or the port returned by the CLI / `editor_start` / `editor_open`, up to 5193). To show a file, append `?open=<encodeURIComponent(absolutePath)>` — an existing draft is restored; add `&fresh=1` only to force the original from disk (CLI `node bin/ui-ai-editor.mjs <file> --no-browser` does that and prints the URL). MCP `editor_open { path }` switches an already open editor to the file and returns `editorUrl` with the same `?open=` parameter.
3. **Offer both ways to open the editor** in the chat reply, in the user's language:
   - **Open in side panel** (RU «Открыть в боковой панели») → the editor URL;
   - **Open in browser** (RU «Открыть в браузере») → the same editor URL.

   This lets the user choose where to work without asking again. If the harness intercepts chat links to open its side panel, mention briefly how to open the system-browser copy (for example, context menu or Ctrl+click).

## Data directory

Default: `<skill folder>/data`. Override with `--data DIR` (CLI) or the `UI_LIVE_DATA` environment variable (all components read it: `server.mjs`, `mcp.mjs`, `watch-request.mjs`).

| Path | Owner | Purpose |
|---|---|---|
| `agent-request.json` | server writes, agent reads | Current request from the user to the agent (kept after completion). Do not edit. |
| `agent-request-queue.json` | server writes, agent reads | Queue of requests sent while the current one is still `new`/`paused` (`status: "queued"`); promoted one by one into `agent-request.json`. Do not edit. |
| `comments.json` | server | Pending page comments before they are sent. Do not edit. |
| `recent.json` | server | Recently opened files. Do not edit. |
| `state/<pageId>.html` | server + agent | The live page HTML (`stateFile` of a request). **The only file the agent writes.** |
| `state/<pageId>.json` | server | Page draft metadata. Do not edit. |
| `versions/<pageId>/` | server | Saved versions of the file. Do not edit. |
| `server.log` | CLI | Log of the detached server started by `bin/ui-ai-editor.mjs`. |

The original file (`path` in a request) is never modified by the editor or the agent. The user saves it from the UI (**Save → To original**); the editor makes a one-time `.bak` backup next to it.

## Request object

```json
{
  "id": "req_m9x1k2_a7b3c",
  "createdAt": "2026-12-21T10:15:00.000Z",
  "status": "new",
  "kind": "comments",
  "text": "Замечания к странице (2): 1) кнопка «Купить»: сделай контрастнее | 2) карточка тарифа: выровняй отступы",
  "selection": ["#buy-button", ".plan-card:nth-of-type(2)"],
  "device": "desktop",
  "comments": [
    { "id": "cm_m9x1k2_11aa", "createdAt": "2026-12-21T10:14:10.000Z", "page": "p_1234abcd", "target": ["#buy-button"], "targetLabel": "Кнопка «Купить»", "text": "Сделай контрастнее" },
    { "id": "cm_m9x1k2_22bb", "createdAt": "2026-12-21T10:14:40.000Z", "page": "p_1234abcd", "target": [".plan-card:nth-of-type(2)"], "targetLabel": "Карточка тарифа", "text": "Выровняй отступы" }
  ],
  "page": "p_1234abcd",
  "pageName": "index.html",
  "path": "C:\\work\\site\\index.html",
  "stateFile": "C:\\work\\ui-ai-editor\\data\\state\\p_1234abcd.html",
  "baseRev": 3
}
```

### Kinds

- `polish` — "Make it beautiful" / agent auto-align. `selection` holds the CSS selectors of the elements the user selected (empty array = whole page). Default `text` is «Автовыравнивание». The UI button is currently a stub (see `SKILL.md`), but a request of this kind can still exist, e.g. created through `POST /__live/agent-request`.
- `comments` — the user added comments to page elements and pressed **Send to agent (N)**. One request carries the whole batch in `comments`. For each comment: `target` = array of CSS selector paths, one per selected element (for example `#buy-button` or `body > section:nth-of-type(2) > button:nth-of-type(1)`; `1` is the element the comment is about), `targetLabel` = human-readable label shown in the UI (tag/id/class plus a short text snippet). `selection` is the deduplicated union of all `target` selectors. `text` is a summary string built by the server (always in Russian: `Замечания к странице (N): 1) <label>: <text> | ...`). The same request can be created by **Copy to chat for the agent** (RU «Скопировать в чат для Агента»): the editor copies `UI/AI Editor (<pageName>): <text>` to the clipboard and marks the request `silent: true`; the user pastes it into the chat input and sends it manually.

### Status values

| `status` | Meaning | Agent action |
|---|---|---|
| `new` | Active request waiting for the agent | Work on it and write to `stateFile` |
| `paused` | User paused the request | Wait; do not write. It may become `new` again (resume) or `cancelled` |
| `cancelled` | Stopped by the user (`cancelReason: "user"`) or because the page changed (`cancelReason: "user-edit"`) | Discard your result, do not write |
| `done` | The server accepted the agent's HTML (`doneAt` is set) | Nothing to do; wait for a new request (with a new `id`) |
| `queued` | In `agent-request-queue.json` only: comments sent while the active request was `new`/`paused` | Wait; the server promotes it to `new` in `agent-request.json` (same `id`, fresh `baseRev`) when the active request becomes `done` |

Extra fields: `pausedAt`, `resumedAt`, `cancelledAt`, `cancelReason`, `doneAt`, `queuedAt`, `activatedAt`, `silent` (boolean, `true` for requests from **Copy to chat for the agent**; kept when promoted from the queue; `watch-request.mjs` and optional chat adapters skip silent requests — the user pastes their text into the chat instead).

## Lifecycle and validation

1. When the user sends a request, the server creates a new object (any previous request is replaced), writes `agent-request.json`, and sends it to the browser over SSE. Exception: if a request is already active (`new` or `paused`), or the queue is not empty, a **comments** batch is not rejected — it is appended to `agent-request-queue.json` with `status: "queued"` and the page comments are cleared, so the user can send several comment batches while the agent is still busy. When the active request becomes `done`, the first queued request whose page is open in the server is promoted: `status: "new"`, same `id`, `baseRev` = current page revision. The **copy** action (`/__live/comment` `action: "copy"`) follows the same rules with `silent: true`, clears the comments and returns `copyText` (`UI/AI Editor (<pageName>): <text>`) for the clipboard; the user can copy several times (each becomes active if idle or is queued), paste all blocks into the chat input and send them manually. Such a request waits as `new` without any watcher line — when a chat message contains a pasted block, read `agent-request.json` / call `editor_get_request` and handle the active `new` request and then the queue.
2. While the request is `new`, changing the page in the browser (typing, a local edit, switching the file — anything that bumps the page revision) cancels it with `cancelReason: "user-edit"` and marks the page stale. The same happens on `resume` if the page revision no longer equals `baseRev`. Cancelling the active request (by the user or by `user-edit`) also cancels the queued requests of that page and returns their comments to the Comments panel, so the user can edit and send them again. A queued request for a page that is not open yet stays in the queue; it is promoted when the page is opened and no request is active.
3. The server watches `state/` (`fs.watch` + a 5 s poll as backup). An external write to `state/<pageId>.html` is checked as follows:
   - the file content must stay unchanged for about 70 ms (the write is not half-finished) and be non-empty;
   - the page must not be stale;
   - if a request for this page exists and its status is not `done`, the request must be `new` and `baseRev` must equal the current page revision.
4. If accepted: the page revision is bumped, the new HTML is broadcast to all open editor windows (`state` SSE event, `by: "file"`), the request becomes `done`, and the user can review the result and save it to the original file.
5. If rejected (request `paused`, `cancelled`, stale page, revision mismatch): the server restores the state file to the last accepted content (or deletes it if nothing was saved yet) and broadcasts nothing. The agent's HTML is lost — that is intentional, it protects newer user edits.
6. There is no "partial" write: always write the complete HTML document.

Because of step 3–4, **write once, when the result is complete** (MCP `editor_write_state` does this, and `watch-request.mjs`/MCP avoid the 70 ms "half file" trap automatically). If you write the file yourself, write the whole string in a single `writeFileSync` call rather than streaming.

## MCP server (`mcp.mjs`)

Run: `node mcp.mjs` or `node bin/ui-ai-editor.mjs mcp` (add `--port N` / `--data DIR` to match a non-default server). Transport: stdio, one JSON-RPC 2.0 message per line. Server info name: `ui-ai-editor`. Supported methods: `initialize`, `notifications/initialized`, `ping`, `tools/list`, `tools/call`. Tool results are returned as MCP text content with pretty-printed JSON; tool errors have `isError: true` and a text starting with `Ошибка: ` (Russian).

Server discovery: the MCP process checks `GET /__live/health` on ports `PORT..PORT+12` (`PORT` env or 5181 by default).

### Tools

| Tool | Arguments | Returns |
|---|---|---|
| `editor_status` | none | `{ server, running, dataDir, request, queue }` — `server` is the URL or `null` |
| `editor_start` | none | `{ running: true, started, url, dataDir }` — checks `GET /__live/health` on ports `PORT..PORT+12`; if no server answers, starts `bin/ui-ai-editor.mjs --no-browser` in the background with the same port and data folder, waits for health and returns `started: true` |
| `editor_open` | `{ path }` — absolute path to `.html/.htm/.xhtml/.md` | Result of `POST /__live/open` plus `editorUrl` (editor address with `?open=<path>`). HTML: `{ ok, kind:"html", path, name, baseName, url, page, rev, saved, updatedAt, stateFile, editorUrl }`. Markdown: `{ ok, kind:"md", path, name, baseName, size, mtime, content, editorUrl }`. `url` here is the iframe resource URL, not the editor address — show `editorUrl` in the harness side panel when possible, otherwise in the browser and in chat |
| `editor_wait_request` | `{ timeoutSec?: number, afterId?: string }` — `timeoutSec` 1..300, default 30 | `{ request }` — the request if a request with `status: "new"` and `id !== afterId` exists or appears before the timeout (a newly promoted queue item also appears here), otherwise `{ request: null }` |
| `editor_get_request` | none | `{ request, queue }` — content of `agent-request.json` or `null`, and the array of queued requests (each with `status: "queued"`) |
| `editor_read_state` | `{ requestId?: string }` — default: current request | `{ requestId, status, stateFile, exists, html }`; when `exists` is `false`, also `originalHtml` and `originalPath` from `path` |
| `editor_write_state` | `{ requestId, html }` (both required; `html` non-empty, ≤ 24 MB) | `{ ok: true, requestId, stateFile, bytes, request, nextRequest, queue }`. Refuses with an error if the request does not exist, the id differs, or `status !== "new"` |
| `editor_request_action` | `{ action: "pause" \| "resume" \| "cancel" }` | `{ ok: true, request }` — result of `POST /__live/request-action` for the current request's page |

`editor_write_state` writes the file and waits (up to ~2 s) until the server picks it up (about 100 ms plus the 70 ms stability window) and marks the request `done`. If another comment batch was queued, the server promotes it right away: the tool returns it in `nextRequest` (`status: "new"`, new `id`) and the agent must handle it too in the same turn, repeating until `nextRequest` is `null`. `request` is the content of `agent-request.json` at that moment; `queue` is the remaining queue.

## Comments → chat: universal delivery options

The core is harness-agnostic. Do not assume a particular harness or that a harness-specific adapter already exists. Use the least invasive option the current harness supports. Monitor both the active request and the queue: `GET /__live/agent-request` returns `request` (`status: "new"`) and `queue` (`status: "queued"`). Ports 5181–5193 (`UI_AI_EDITOR_PORT` sets the first; confirm with `GET /__live/health`).

1. **Background output arrives in chat and wakes the agent** (Monitor tool, background task streaming, hooks, notifications). On activation run `node watch-request.mjs` in the background for the session (`fs.watch` + 5 s poll on `agent-request.json` and `agent-request-queue.json`; re-arm when the monitor expires). Each new request or queued batch prints one `AGENT_REQUEST {...}` line into the chat. On `status: "new"` handle it immediately; on `status: "queued"` wait for promotion. Requests with `silent: true` are not printed; handle them when the user pastes the corresponding block into chat.
2. **MCP long-poll.** Use `editor_wait_request` with `afterId`; use `editor_get_request` when a pasted block or queued batch needs to be checked.
3. **Manual Copy to chat (always available).** The button under the comments list copies `UI/AI Editor (<pageName>): Замечания к странице (N): ...` to the clipboard, clears the panel, and creates the request with `silent: true` (active if idle, otherwise queued). Watchers and optional adapters do not announce silent requests. The user can accumulate several blocks, press Send, and the agent reads the active request (`editor_get_request` / `agent-request.json`), handles it and all queued ones (`nextRequest`).
4. **Optional chat adapter — only with explicit user approval.** If the harness exposes a documented extension/plugin API for the chat composer and automatic draft filling would help, explain the proposed local adapter to the user and ask whether to create or install it. Do not inspect private harness internals, build adapters silently, or install/enable anything without consent. A local adapter should:
   - poll `GET /__live/agent-request` about once a second and wait while the editor server is down;
   - append `UI/AI Editor (<pageName>): <text>` for each unhandled request (`new` or `queued`), preserving the existing draft, skipping `silent: true`, and remembering handled ids;
   - never submit the message automatically;
   - stay local and owner-only, not modify the harness's own app files, and be easy to remove.

If the user declines or the harness has no documented extension API, use one of the universal options above.

Because the request stays `new` until the agent writes to `stateFile`, the editor shows «Агент получил замечания…» while an optional adapter's message only sits in the chat draft.

## Watcher without MCP (`watch-request.mjs`)

```bash
UI_LIVE_DATA=/path/to/data node watch-request.mjs
```

It watches `agent-request.json` and `agent-request-queue.json` (`fs.watch` + 5 s poll) and prints one line per new request id and per queued comment batch:

```
AGENT_REQUEST {"id":"req_...","kind":"comments","status":"new","text":"...","selection":[...],"device":"desktop","comments":[...],"page":"index.html","pagePath":"C:\\work\\site\\index.html","stateFile":"...","baseRev":3}
AGENT_REQUEST {"id":"req_...","kind":"comments","status":"queued","text":"...","selection":[...],"device":"desktop","comments":[...],"page":"index.html","pagePath":"C:\\work\\site\\index.html","stateFile":"..."}
```

Requests with `status: "new"` (from `agent-request.json`) and queue items with `status: "queued"` (from `agent-request-queue.json`) are printed, except requests with `silent: true` (Copy to chat for the agent); the same id is printed once (when a queued item is promoted to `new`, it is not printed again). Note that `page` in this line is `pageName` (the file name), not the internal page id. After reading the line, still re-read `agent-request.json` before writing, because the request may have been paused or cancelled in the meantime; a `queued` line means the batch will become active after the current request is done.

## HTTP endpoints (server.mjs)

All on `http://127.0.0.1:<port>` (the server binds `HOST`, default `127.0.0.1`; if the port is busy it tries the next 12 ports). JSON in, JSON out.

- `GET /__live/health` → `{ ok: true, rev: 0, pages: <number> }`
- `GET /__live/agent-request` → `{ ok: true, request: <current request object or null>, queue: [<queued request summaries>] }` (read-only; used by optional chat adapters and external observers)
- `POST /__live/open` `{ path, fresh? }` → opens a file in the editor window; errors: `{ ok: false, error, reason? }`. Path must be `.html`, `.htm`, `.xhtml` or `.md` inside an allowed location.
- `POST /__live/agent-request` `{ page, text?, selection?, device? }` → `{ ok: true, request }` (kind `polish`); `400 no-page`, `409 busy` when a request is already `new`/`paused`. `page` is the internal page id returned by `/__live/open`.
- `POST /__live/request-action` `{ page, action: "pause" | "resume" | "cancel" }` → `{ ok: true, request }`; `cancel` also cancels the queued requests of that page and returns their comments to the Comments panel.
- `POST /__live/comment` `{ page, action: "add" | "delete" | "send" | "copy", ... }` → add (`text`, `target[]`, `targetLabel`), delete (`id`), send (`device?`) creates a `comments` request and clears the page comments (`200 { ok:false, error:"no-comments" }` if none), copy (`device?`) does the same with `silent: true` and adds `copyText` (`UI/AI Editor (<pageName>): <text>`) for the clipboard. If a request is already active (`new`/`paused`) or the queue is not empty, the batch is queued instead: the response is `{ ok: true, request: <queued request, status "queued">, queued: true, queue: [...] }`; otherwise `{ ok: true, request: <new request>, queued: false, queue: [] }`.
- `GET /__live/events` → SSE stream for the editor window (`hello`, `state`, `clients`, `request`, `queue`, `comments`; `hello` includes `request`, `queue`, `comments`).
- `POST /__live/shutdown` `{}` → stops the server.

## Editing guidance

- Return a full document: `<!doctype html>`, `<html>`, `<head>`, `<body>`. Keep the original doctype, `lang`, meta tags, scripts and styles you do not need to change.
- Do not add external resources (CDNs, fonts, images from the network) — the page is opened locally and the tool is offline-friendly.
- For `polish`: align edges, gaps and sizes of the selected elements (or the whole page), tidy text/headings/controls inside them, keep the existing visual style. When `selection` is empty, work on the page as a whole.
- For `comments`: address every item in `comments`. `target[0]` is the main element (if the user selected several elements for one comment, `target[1]`, `target[2]`… are the others). If a selector matches nothing or several elements, rely on `targetLabel` and the surrounding page context. Answer the comment in the language it is written in.
- `device: "mobile"` means the user previews a narrow viewport — check that the result also looks good at mobile width.
- HTML pages may run their own scripts; do not remove script tags unless the task asks for it. `.md` files never produce agent requests.
- Comments and request texts can be in Russian or English, regardless of the UI language (the RU/EN switch only changes the editor chrome).

## Troubleshooting

| Symptom | Cause / fix |
|---|---|
| MCP returns «Сервер UI/AI Editor не запущен» | Call `editor_start`, or run `node bin/ui-ai-editor.mjs --no-browser` from the skill folder. |
| Server is not running right after `/ui-ai-editor` | Run the **Startup** steps first: `editor_status` → `editor_start` (or the CLI command above); only then wait for requests. |
| `editor_wait_request` returns `{ request: null }` | Timeout. Call again with the same `afterId` (the last handled request id). |
| Write is rejected with «Запрос в статусе …» | The request was paused/cancelled/done. Re-read the request; if a newer `new` request exists, start over with it. |
| HTML disappeared from the editor after a write | The server rejected the external write (stale page or request not `new`). Check `agent-request.json` and the `[state] внешняя правка отклонена` line in `server.log` / server console. |
| Editor uses a different data folder | The server was started with `--data DIR` or `UI_LIVE_DATA`; pass the same value to MCP (`--data DIR` / env) and the watcher. |
| Port 5181 is busy | The server takes the next free port up to 5193; CLI and MCP scan the range automatically. Use `--port N` to pin. |

## Security notes

- The server listens on `127.0.0.1` only and has no authentication. Anyone who can reach the port can open files and trigger saves, so do not expose the port to the network (`HOST` env can change the bind address — keep it local).
- `/__live/open` accepts any existing `.html`, `.htm`, `.xhtml`, `.md` file up to 6 MB that the server process can read; the file dialog places (home, Desktop, Documents, Downloads, drive root) are just shortcuts in the UI.
- The agent must only write `stateFile` of the active request; never write `path`, `agent-request.json`, `agent-request-queue.json`, `comments.json` or `recent.json`.
