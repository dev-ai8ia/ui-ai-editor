---
name: ui-ai-editor
description: UI/AI Editor — local live HTML/Markdown editor that works together with an AI agent. Use when the user edits a page in UI/AI Editor, asks to open a file in the editor, or sends a request to the agent (data/agent-request.json): "Send to agent" comments, "Make it beautiful" (Shift+click ✨), «Отправить агенту», «Сделать красиво», «Автовыравнивание», "ui-ai-editor". Take requests only with status=new, re-check the status before writing, never apply stale edits.
---

# UI/AI Editor

UI/AI Editor is a local, dependency-free Node.js app that opens a real HTML page or Markdown file in the browser and lets the user edit it live (the iframe shows the actual page with its own scripts and styles; edits go straight into its DOM). An AI agent helps on request through a simple file protocol or the bundled MCP server.

- Editor UI: `http://127.0.0.1:5181` (if the port is busy the server takes the next free port up to 5193). The UI is bilingual: RU / EN switch in the top bar.
- A normal click on ✨ is the local **Auto-align** — it is calculated in the browser and does not call an agent.
- The agent buttons in the UI: **Comment** (RU «Комментарий») → **Send to agent (N)** (RU «Отправить агенту») creates a `comments` request. Shift+click on ✨ (agent auto-align, `polish`) is currently stubbed in the UI with a "planned for future releases" message, but the server side of `polish` requests is fully functional (and an already pending request may exist) — handle both kinds. Under the comments list there is also **Copy to chat for the agent (N)** (RU «Скопировать в чат для Агента (N)»): it copies `UI/AI Editor (<pageName>): Замечания к странице (N): ...` to the clipboard and creates the same `comments` request with `silent: true` — the watcher and optional chat adapters do not announce it; the user pastes the text into the chat input and sends it manually.
- Everything is local: no telemetry, no external requests. The agent never edits the original file (`path`); the user commits changes with **Save → To original** (a one-time `.bak` backup is kept next to it).

## Start here — do this first on every activation (including `/ui-ai-editor`)

Do not wait for the user to ask again or for a request to appear: start the editor right away.

1. **Check the server and start it if it is not running.**
   - With MCP: call `editor_status`. If `running` is `false`, call `editor_start` — it starts the server in the background if needed and returns `url`.
   - Without MCP: run `node bin/ui-ai-editor.mjs --no-browser` from the skill folder. The command is safe to repeat: it reuses a running server or starts a detached one, prints `UI/AI Editor: http://127.0.0.1:<port>` and exits. Confirm with `GET <url>/__live/health` (`{"ok":true,...}`).
2. **Open the editor for the user.** Use the URL from step 1 (default `http://127.0.0.1:5181/`; if the port is busy the server takes the next free port up to 5193). To show a file the user named, append `?open=<encodeURIComponent(absolutePath)>` to the editor URL (an unsaved draft is restored if it exists; add `&fresh=1` only to force the original from disk), or call MCP `editor_open { path }` — it returns `editorUrl` and switches an already open editor to the file. `node bin/ui-ai-editor.mjs <file> --no-browser` prints the URL and always opens the original from disk.
   - If your harness can show a web page in its own side panel (embedded browser, preview/webview panel, preview tool), open the editor URL there.
   - If the harness has no such panel, open the URL in the user's default browser (Windows `start "" "<url>"`, macOS `open "<url>"`, Linux `xdg-open "<url>"`; plain `node bin/ui-ai-editor.mjs <file>` also does this).
3. **Offer both ways to open the editor** in the chat reply, in the user's language:
   - **Open in side panel** (RU «Открыть в боковой панели») → the editor URL;
   - **Open in browser** (RU «Открыть в браузере») → the same editor URL.

   This lets the user choose where to work without asking again. If the harness intercepts chat links to open its side panel, add one short line explaining how to open the system-browser copy (for example, context menu or Ctrl+click).
4. **Deliver comments to the chat using the least invasive method the harness supports.** The universal mechanisms are background output, MCP long-poll, and manual **Copy to chat for the agent**. While the editor server is running, `GET http://127.0.0.1:<port>/__live/agent-request` returns `request` (`status: "new"`) and `queue` (comment batches sent while the agent was busy, `status: "queued"`). Ports 5181–5193 (`UI_AI_EDITOR_PORT` sets the first; confirm a port with `GET /__live/health`). Choose an option in this order:
   - **Background output arrives in chat and wakes you** (a Monitor tool, background task streaming, hooks, notifications): run `node watch-request.mjs` from the skill folder in the background for the session (with Monitor — maximum timeout, re-arm when it expires). It watches `data/agent-request.json` and `data/agent-request-queue.json` and prints one `AGENT_REQUEST {...}` line per new request or queued batch. Requests with `silent: true` are not printed. On `status: "new"` handle the request immediately; on `status: "queued"` wait for promotion. The comments appear in chat without any harness modification.
   - **MCP long-poll:** use `editor_wait_request` with `afterId`, plus `editor_get_request` when a pasted block or queued batch needs to be checked.
   - **Manual Copy to chat (always works):** the user presses **Copy to chat for the agent (N)** and pastes the block into the chat. Treat such a block as a `new` request with `silent: true`, handle it, then process the queue through `nextRequest` or `editor_get_request`.
   - **Optional chat adapter — only after user approval.** If the harness exposes a documented extension/plugin API for the chat composer and automatic draft filling would help, explain the proposed local adapter to the user and ask whether to create or install it. Do not inspect private harness internals, build adapters silently, or install/enable anything without explicit consent. A local adapter must only poll the local editor endpoint, append to the current draft without sending, skip `silent: true`, remember handled ids, and be easy to remove. If the user declines or no documented API exists, use the universal mechanisms above.
   The watcher waits while the editor server is down and starts working as soon as the server from step 1 is up.

## Requirements and quick start

- Node.js 18+; no `npm install` is needed (zero dependencies).
- Run commands from the skill folder — the folder that contains this `SKILL.md`:

```bash
node bin/ui-ai-editor.mjs <file>             # start the server if needed, open the file and the browser
node bin/ui-ai-editor.mjs <file> --no-browser # same, but do not open the browser (open the printed URL in your side panel)
node bin/ui-ai-editor.mjs --no-browser       # check the server and start it in the background if needed (http://127.0.0.1:5181)
node bin/ui-ai-editor.mjs stop               # stop the running server (POST /__live/shutdown)
node bin/ui-ai-editor.mjs mcp                # MCP server over stdio
node watch-request.mjs                       # watcher: prints "AGENT_REQUEST {...}" for each new request
```

Options: `--port N` (default `5181` or `PORT`), `--data DIR` (default `./data` inside the skill folder or `UI_LIVE_DATA`), `--no-browser`. If the package is installed with `npm link` (or published to npm in the future), `ui-ai-editor` is a shortcut for `node bin/ui-ai-editor.mjs`.

## Request file

When the user asks the agent for help, the editor writes `data/agent-request.json` (`$UI_LIVE_DATA/agent-request.json` when `UI_LIVE_DATA` is set):

| Field | Meaning |
|---|---|
| `id` | request id (`req_...`) |
| `kind` | `polish` (align / make it beautiful) or `comments` (batch of user comments) |
| `status` | `new` — take it; `paused` — on hold; `cancelled` — stopped, do not apply; `done` — already applied |
| `text` | task text (Russian or English) |
| `selection` | CSS selectors of the selected elements (empty = whole page) |
| `device` | preview width: `desktop` or `mobile` |
| `page`, `pageName` | internal page id and file name |
| `path` | absolute path to the **original** file (read-only for the agent) |
| `stateFile` | HTML file the editor serves as the live page — **this is the file to edit** |
| `baseRev` | page revision at request time; if the page changes later, the request is cancelled |
| `comments` | for `kind: "comments"`: array of `{ id, targetLabel, target: [selectors], text }` |
| `silent` | `true` when sent via **Copy to chat for the agent**: `watch-request.mjs` and optional chat adapters skip it; the user pastes its text into the chat manually |
| `cancelReason` | `user-edit` (user changed the page) or `user` (stopped manually) |

Comments sent while a request is already `new` or `paused` are not rejected: the batch goes to `data/agent-request-queue.json` with `status: "queued"`. The server promotes queued requests one by one — when the active request becomes `done`, the next one becomes the active request (`agent-request.json`, `status: "new"`, same `id`, `baseRev` = current page revision). Cancelling the active request (Stop or a page edit) also cancels the page's queued requests and returns their comments to the Comments panel.

**Copy to chat for the agent** works like a queued send, but with `silent: true` and without waking the agent: the editor copies `UI/AI Editor (<pageName>): Замечания к странице (N): ...` to the clipboard and removes the comments from the panel (request stays on hold as `new` if no request is active, or goes to the queue). The user can add more comments and copy again, pasting each block into the chat input, then press Send. When such a chat message arrives (a `UI/AI Editor (...): ...` block, possibly several), do not wait for a watcher line: immediately take the active `new` request (MCP `editor_get_request`, or read `agent-request.json`) and handle it, then handle queued ones via `nextRequest` as usual. `silent` is kept when a queued request is promoted.

## Agent workflow

1. **Wait for a request.** The server is already running after the Start here steps. Use MCP `editor_wait_request` (long-poll up to 300 s; pass `afterId` of the last handled request to skip it) or run `node watch-request.mjs` in the background and wait for an `AGENT_REQUEST {...}` line. Do not busy-loop. A single chat message may contain several `UI/AI Editor (<file>): ...` blocks (comments sent in several batches, including blocks pasted from «Copy to chat for the agent») — for a pasted block check `editor_get_request` / `agent-request.json` right away and handle the active `new` request (even with `silent: true`) and then queued ones, one after another.
2. **Take only `status === "new"`.** If it is `paused`, `cancelled` or `done`, do nothing.
3. **Read the page HTML.** MCP `editor_read_state { requestId }` returns `html` from `stateFile`; when no draft exists yet (`exists: false`) it returns `originalHtml` from `path` — edit it and write it to `stateFile`. Without MCP, read `stateFile` (or `path` if the state file is missing).
4. **Edit the HTML** with your usual tools and keep the document valid: `<!doctype html>` + `<html>…</html>`, unchanged scripts/styles you do not need to touch, no external resources added. For `kind: "polish"` align edges/gaps/sizes of the selected elements (or the whole page) and tidy headings/text/controls inside them. For `kind: "comments"` address every comment, using its `target` selectors (and `targetLabel` for context).
5. **Re-check the request right before writing.** Re-read `agent-request.json` (or MCP `editor_get_request`): if `status` is no longer `new`, discard your result. This protects the user's newer edits and a paused/cancelled request.
6. **Write the result.** MCP `editor_write_state { requestId, html }`, or write `stateFile` directly as UTF-8 in one go. The server watches the state folder, verifies that the request is still `new` and the page has not changed since `baseRev`, shows the new page in the user's browser, bumps the revision, and marks the request `done`. Stale writes are rejected and the file is restored.
7. **Handle queued requests too.** MCP `editor_write_state` waits until the server accepts the write and returns `nextRequest`: if the user queued more comments, the next batch is promoted to `new` right after your write. Handle it as well (steps 3–6) in the same turn and repeat until `nextRequest` is `null`. Without MCP: after writing `stateFile`, re-read `agent-request.json` (or call `editor_wait_request { afterId }` briefly) — if it shows a new request with `status: "new"`, handle it too.
8. **Never edit `path`**, never edit `agent-request.json` or `agent-request-queue.json` yourself and do not touch other files in `data/` (comments, versions, recent list).
9. If the user edits the page while you work, the server cancels the request (`cancelReason: "user-edit"`) and rejects your write. Do not retry the old edit — wait for the next request.

## MCP server

The skill ships a zero-dependency MCP server (stdio, JSON-RPC 2.0). Configure it with the absolute path to the skill folder:

```json
{
  "mcpServers": {
    "ui-ai-editor": {
      "command": "node",
      "args": ["/absolute/path/to/ui-ai-editor/bin/ui-ai-editor.mjs", "mcp"]
    }
  }
}
```

Tools: `editor_status`, `editor_start`, `editor_wait_request`, `editor_get_request`, `editor_open`, `editor_read_state`, `editor_write_state`, `editor_request_action`. Arguments and return shapes are in [references/agent-protocol.md](references/agent-protocol.md).

## Without MCP

Start the server as described in **Start here** (`node bin/ui-ai-editor.mjs --no-browser`), then run `node watch-request.mjs` in the background (Monitor tool or background task) and wait for lines like:

```
AGENT_REQUEST {"id":"req_...","kind":"comments","status":"new","text":"...","selection":["..."],"comments":[...],"page":"...","pagePath":"...","stateFile":"...","baseRev":3}
AGENT_REQUEST {"id":"req_...","kind":"comments","status":"queued","text":"...","selection":["..."],"comments":[...],"page":"...","pagePath":"...","stateFile":"..."}
```

`status: "queued"` is a comment batch sent while the agent was busy; it becomes the active request (`new`) after the current one is done. Requests with `silent: true` (from «Copy to chat for the agent») are not printed — the user pastes them into the chat; when that happens, read `agent-request.json` directly and handle the active `new` request and then the queue. Then follow the same workflow: check `status === "new"`, read `stateFile` (or `path`), edit, re-check the status, and write the HTML back to `stateFile`; after writing, check `agent-request.json` for a promoted request and handle it too.

## Notes

- Only HTML pages use the agent request flow. Markdown files (`.md`) are edited in the browser (source + preview) and saved with **Save → To original**; the agent may open one with `editor_open` but does not receive requests for it.
- The UI language switch (RU/EN) does not change request texts or comments — handle both languages.
- Full protocol, HTTP endpoints, validation rules and troubleshooting: [references/agent-protocol.md](references/agent-protocol.md).
