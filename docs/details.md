# Details

[← README](../README.md)

## Features

- **Live page editing** — click, Shift+click multi-select, rubber-band selection, drag with 8 px grid and magnetic guides, 8 resize handles, inline text editing, duplicate, copy/paste, z-order, hide/show, delete, undo/redo (works on the Russian keyboard layout too).
- **Properties panel** — content (text, image `alt`/`src`, `placeholder`, checkbox state, list options), colour, `font-size`, `font-weight`, text alignment, fill, radius, border, shadow, X/Y/W/H, opacity, reset element edits; group alignment and equal gaps.
- **Auto-align ✨** — instant local alignment: common edge, equal gaps, same width/height for similar blocks, inner alignment, 8 px grid. Works on the selection or the whole page. (`examples/training.html` is a practice page.)
- **Add palette & Layers tree** — insert headings, text, buttons, inputs, checkboxes, lists, images, blocks and lines; browse the DOM tree, reorder, hide, delete.
- **Desktop / Phone preview** — 1280 px+ desktop width or a 390 px phone frame; zoom 10–400 % with Ctrl+wheel and Ctrl+drag panning.
- **Live comments for the agent** — select element(s), write a comment, press **Send to agent (N)**. The agent receives every comment with CSS selectors and edits the page.
- **Agent request card** — pause / resume / stop while the agent works; if you edit the page yourself, the request is cancelled automatically and late agent writes are rejected.
- **Versions** — up to 10 automatic snapshots per file (original on open, autosaved drafts, before/after save, before reset); restore any of them into the draft without touching the original.
- **Safe saving** — the original file is never touched until you confirm; a one-time `.bak` backup is created next to it. Also "Download HTML", "Download JSON", "Reset all edits".
- **Markdown files** — split source + live preview with a formatting toolbar, synced scrolling, **To original** (`Ctrl+S`) with a one-time `.bak.md` backup, "Download .md".
- **File dialog** — places (Home, Desktop, Documents, Downloads, drive), recent files, optional visual preview (thumbnails of script-rendered pages are made by a local Chrome/Edge).
- **Bilingual UI (RU / EN)** and **five interface colours** (blue, green, purple, red, orange), remembered in the browser.
- **Local only** — the server listens on `127.0.0.1`, makes no external requests, has no telemetry, and needs no `npm install`.

## How the agent collaboration works

1. You open a page in the editor and select elements.
2. You write comments and press **Send to agent (N)** — the editor creates `data/agent-request.json` (status `new`) with your comments (or the request text and CSS selectors for alignment requests). If the agent is still busy, the batch goes to `data/agent-request-queue.json` and becomes active after the current request is done. Or press **Copy to chat for the agent (N)** under the list: the text goes to the clipboard and you paste it into the chat yourself.
3. The agent waits for the request (MCP `editor_wait_request` or `watch-request.mjs`), checks `status === "new"`, reads the page HTML, edits it, re-checks the status, and writes the result back to the request's state file.
4. The server validates the write (the request is still active, the page has not changed since the request was created), updates the page in your browser, and marks the request `done`.
5. If you edit the page while the agent works, the request is cancelled and the agent's late write is rejected — your edits always win. You can also pause or stop the request from the request card.
6. The result appears in the editor as a draft. Review it, then press **Save → To original** (a `.bak` backup is made once).

> **Note:** the agent alignment button (Shift+click ✨, "agent auto-align") is currently a UI stub that shows a "planned for future releases" message. Comments → Send to agent is fully working, and the server side of alignment (`polish`) requests is implemented as well. The regular click on ✨ is the local, in-browser auto-align and does not call an agent.

## Install as an Agent Skill

Point your agent at `SKILL.md` and `references/agent-protocol.md`, or ask it:

```text
Install the skill from https://github.com/dev-ai8ia/ui-ai-editor
```

If your harness supports Agent Skills, place the repository folder in its skills directory. The core is harness-agnostic: it needs Node.js and communicates over `127.0.0.1` through MCP/CLI or the local request files.

The bundled MCP server is optional but recommended:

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

Add `--port N` / `--data DIR` after `mcp` if you run the editor with non-default port or data folder.

Without MCP, an agent can run `node watch-request.mjs` in the background: it prints one `AGENT_REQUEST {...}` line for each new request, and the agent reads/edits the `stateFile` from `data/agent-request.json` directly.

When the skill starts, the agent first checks whether the server is running and starts it if not. It opens the editor in its own side panel when the harness supports one, otherwise in the browser. The chat reply includes both **Open in side panel** and **Open in browser** links by default, so you can choose where to work without asking again. If the harness intercepts chat links for its side panel, the agent adds a short note on opening the system-browser copy.

**Comments to the chat.** The agent uses the least invasive method the current harness supports: background output from `watch-request.mjs`, MCP long-poll with `editor_wait_request`, or the manual **Copy to chat for the agent** button. If the harness exposes a documented extension API and automatic draft filling would help, the agent must first explain the proposed local adapter and ask whether to create or install it. You decide. The adapter must only append to the input draft without sending automatically, remember handled requests, skip silent requests, stay local, avoid modifying the harness's own files, and be easy to remove. If you decline or the harness has no documented extension API, the manual flow still works.

**Copy to chat for the agent.** The comments list has a button **Copy to chat for the agent (N)** (RU «Скопировать в чат для Агента (N)», right-aligned under the list): it copies `UI/AI Editor (<file>): Замечания к странице (N): …` to the clipboard, clears the panel and quietly saves the request (active or queued). Paste the text into the chat input, add more comments and copy again if you like, then press Send yourself — the agent handles every pasted and queued batch one after another.

## Limitations

- Edits are inline styles and DOM changes; "To original" writes the page's `outerHTML` after scripts. Relative resources (`style.css`, `assets/…`) work in a downloaded file only next to the original.
- Pages rendered by their own scripts (React/Vite, SPAs) repaint their DOM on reload, so edits inside script-rendered containers can disappear after reload; static pages and elements outside script containers are kept.
- `.md` files are edited in the browser only; the agent request flow applies to HTML pages.
- Complex CSS effects (gradients, shadows, pseudo-elements) are preserved but not editable in the properties panel.
- Pages that need their own backend behave as in a browser without it.
- The Layers tree shows the whole DOM (large pages have many rows; branches are collapsed by default).
- Markdown: no HTML rendering inside Markdown, images (`![]()`) are not rendered; links only `http(s):`, `mailto:` and relative; file size up to 6 MB.
- The editor does not run a server for multiple users: one local user, `127.0.0.1` only, no authentication — do not expose the port to the network.

## Privacy and safety

- Everything stays on your machine: no telemetry, no analytics, no external requests from the UI. Page resources load from their own locations, exactly as your browser would.
- The original file is read-only for the editor until you confirm **To original**; the agent writes only the draft state file, never the original.
- A `.bak` copy of the original is made before the first save (never overwritten afterwards); the version journal keeps up to 10 snapshots per file.
- The server binds `127.0.0.1` by default. Anyone who can reach the port can open files and trigger saves, so keep it local.
