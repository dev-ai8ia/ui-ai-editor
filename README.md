<img src="docs/logo.svg" width="96" alt="UI/AI Editor">

# UI/AI Editor

**Make small UI fixes yourself: fast, with no tokens spent.**

[Русская версия →](README.ru.md)

## Why

An AI has generated a UI prototype, and it is mostly right. You only need to resize something, nudge an element, rewrite a word or change a colour.

Asking an AI agent for that means:

- describing precisely what to change and how;
- paying tokens while the agent reloads instructions, reads the page and goes through elements;
- possibly getting something else than you meant, and writing the request again.

With UI/AI Editor you just do it with mouse and keyboard. Manual edits cost zero tokens.

## How it works

1. Run the skill in your agent harness (the app your AI agent works in), for example with `/ui-ai-editor`. The agent starts a local server and a watcher for your comments.
2. Open the link from the chat, either in the harness side panel or in your browser.
3. Fix the page and press **Save → To original**.
4. Carry on chatting with your agent.

For a harder change, select an element, write a comment and send it to the agent. That does use tokens, and so does launching the skill.

The editor works with local HTML and Markdown files. A native app prototype can be edited only if it is built in HTML.

## Features

- Move, resize, restyle and retype right on the page, with undo.
- Comments to the agent on selected elements.
- Local auto-align with no AI call.
- Versions and a backup: the original changes only when you say so.
- HTML and Markdown, desktop and phone widths, RU / EN interface.

[All features and the agent workflow →](docs/details.md)

## Requirements

- Node.js 18 or newer.
- A modern browser (Chrome, Edge, Firefox, Safari).
- Optional: Google Chrome or Microsoft Edge for page thumbnails in the file dialog (or set `UI_EDITOR_BROWSER` to a browser executable).

## Quick start

Run from the `ui-ai-editor` folder:

```bash
node bin/ui-ai-editor.mjs my-page.html     # start the server if needed and open the file + browser
node bin/ui-ai-editor.mjs                  # start the server only → http://127.0.0.1:5181
node bin/ui-ai-editor.mjs stop             # stop the server
node bin/ui-ai-editor.mjs mcp              # MCP server over stdio (for AI agents)
```

Or start the server directly:

```bash
node server.mjs                            # http://127.0.0.1:5181 (PORT=5182 to change)
```

Options for `bin/ui-ai-editor.mjs`: `--port N` (default `5181` or `PORT`), `--data DIR` (default `./data` inside the folder or `UI_LIVE_DATA`), `--no-browser`, `-h`, `-v`. `npm link` installs the `ui-ai-editor` command globally.

If the port is busy, the server takes the next free port up to `5193`; the CLI and the MCP server find it automatically. The editor state (drafts, versions, comments, agent requests) is stored in `./data`, which is git-ignored.

## Install as an Agent Skill

Tell your AI agent:

```text
Install the skill from https://github.com/dev-ai8ia/ui-ai-editor
```

Or copy the repository folder into your agent’s skills directory: `SKILL.md` is at the root. [MCP and comments to chat](docs/details.md)

The core is harness-agnostic: MCP/CLI, background watcher output and **Copy to chat** work without a bundled harness-specific adapter. If your agent proposes a local adapter for automatic draft filling, it asks for your approval first.

## Limitations

- In React and other SPA pages, edits inside script-rendered blocks can disappear after reload.
- Built for one local user: do not expose the port to the network. [Other limitations](docs/details.md)

## Privacy

The editor server runs on your machine, with no telemetry or analytics.

## License

[MIT](LICENSE) © 2026 ai8ia
