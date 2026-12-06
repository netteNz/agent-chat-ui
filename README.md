# `agent-chat-ui`

React 19 + TypeScript + Vite + Tailwind CSS v4 chat UI with a 3-layout product shell (`chat-first`, `artifact-first`, `focus`), driven by a local **FastAPI** backend that talks to a **Microsoft Foundry agent** (Responses API, new agents API only).

> None of the Foundry integration has been exercised against a live endpoint. The backend and frontend test suites use fakes only. Treat the first real run as a smoke test.

## Architecture

```
Browser (React)                      FastAPI (api/, 127.0.0.1:8787)                Foundry
useAgentChat
  POST /api/conversations/{c}/turns ─▶ RunManager.start() ── asyncio task ──▶ responses.create(stream)
       ◀── {runId}                        │ normalize(): Responses event → UiEvent{seq,at,…}
  GET  /api/runs/{id}/events (SSE) ◀──────┤ append to the run's event log
       Last-Event-ID resume; closes ~40 s, `retry: 1000`, heartbeat every 10 s
  GET  /api/runs/{id}/events?after=N  (JSON polling fallback, same log)
  POST /api/runs/{id}/cancel | /approvals
  GET  /api/conversations, /conversations/{c}/items, /conversations/{c}/active-run, /agent
  POST /api/files (multipart, ≤ 50 MB)
```

- **Runs are detached from HTTP.** A run keeps executing in the backend and writes an append-only log with a monotonic `seq`. Readers resume by `seq` (`Last-Event-ID` or `?after=`), so dropped connections and page reloads lose nothing. Finished runs stay replayable for 15 minutes. One active run per conversation (second turn → `409`; the UI queues client-side).
- **Function-tool loop.** Function calls requested by the agent are run by the backend (`api/app/tools/registry.py`, empty to start), with a 60 s timeout each and at most 8 rounds; all outputs go back in one continuation call.
- **MCP approvals.** `mcp_approval_request` becomes an `approval_required` event; the run waits (status `awaiting_approval`) until `POST …/approvals`.
- **Transport (`runtime/transport.ts`).** `EventSource` first. Because browsers never expose SSE comments, the server also sends a named `heartbeat` event; more than 15 s without any event/heartbeat counts as a stalled window. Two consecutive failed/stalled windows (an error with no intervening `open`, e.g. a 503) switch to polling (1 s, backing off to 4 s). Events are de-duplicated by `seq`. A normal server-side window close is *not* a failure.
- **Contract.** `api/app/events.py` (Pydantic) is the source of truth; `src/features/agent-chat/runtime/events.ts` mirrors it. `api/tests/fixtures/ui_events.json` is validated by both sides.
- **Markdown.** Agent replies render through `react-markdown` + `remark-gfm` with no raw-HTML support (no `rehype-raw`); external links open with `rel="noopener noreferrer"` and show their host; only `obsidian://open?vault=…&file=…` is additionally allowed (vault citations).
- **Vault tools (optional).** Set `VAULT_PATH` and `VAULT_INCLUDE` (allow-list globs) in `api/.env` to register read-only `vault_search/read/links/list/recent` function tools; notes outside the allow-list, `VAULT_EXCLUDE`, `.obsidian/`, `.trash/` and `*.excalidraw.md` are never indexed. To expose them to the agent, run `cd api && uv run python -m scripts.publish_agent` (dry-run diff) and then `--apply`.
- **Security posture.** The API binds to `127.0.0.1`, has no auth of its own and acts as *your* Azure identity. CORS is an allow-list (`CORS_ORIGINS`, default `http://localhost:5173`). Local hardening: a `Host` allow-list (`127.0.0.1`, `localhost`, plus `ALLOWED_HOSTS`) blocks DNS rebinding; every non-GET `/api` request must carry `X-Agent-Client: web` and, if it has an `Origin`, one listed in `CORS_ORIGINS` (CSRF); the credential is explicit (`AZURE_CREDENTIAL=cli|managed_identity`, never the `DefaultAzureCredential` chain); run errors reach the UI as a generic message plus an error id (details only in the server log). Before any hosted deployment put authentication in front (e.g. Static Web Apps / Entra) and restrict CORS to that origin. Uploaded files and conversations are project-wide resources in Foundry (fine for one user).
- **Hosting shape.** `staticwebapp.config.json` provides SPA fallback. SWA's `/api` proxy cuts requests at 45 s, so set `VITE_API_BASE_URL` to the backend host to stream directly (CORS allow-list must then include the SWA origin). The production CSP in `staticwebapp.config.json` has `connect-src 'self'`: when the API is cross-origin, add that origin (the `VITE_API_BASE_URL` origin) to `connect-src`.

## Setup

Prerequisites: Node 20+, Python 3.13, [uv](https://docs.astral.sh/uv/), Azure CLI.

```bash
npm install
cd api && uv sync && cp .env.example .env   # then edit .env (git-ignored)
az login                                     # AzureCliCredential (AZURE_CREDENTIAL=cli, the default) uses this
```

`api/.env` needs `FOUNDRY_PROJECT_ENDPOINT` (your project endpoint) and `FOUNDRY_AGENT_NAME`; `FOUNDRY_AGENT_VERSION` is optional. Your identity needs the **Foundry Agent Consumer** role (least privilege) on the Foundry project. No keys or connection strings are used.

## Commands

Run from `agent-chat-ui/`:

```bash
npm run dev          # Vite (5173) + API (8787) together
npm run dev:web      # Vite only (proxies /api -> 127.0.0.1:8787)
npm run dev:api      # uvicorn app.main:create_app --factory --reload
npm run typecheck && npm run lint && npm test && npm run build
npm run test:api     # pytest (fakes only; no network or Azure credentials)
npm run lint:api     # ruff check + ruff format --check + pyright
```

Dev flag `DISABLE_SSE=1` (in `api/.env`) makes the SSE route return 503 so you can watch the client fall back to polling.

Launch into a layout with `?layout=chat-first|artifact-first|focus`.

## Verify (supply chain, report-only)

```bash
npm audit --omit=dev
cd api && uvx pip-audit
```

## Layout

```
api/                     FastAPI app (uv project): config, events, normalize, runs, sse, foundry (SDK behind a protocol), routes/, tools/, tests/
src/features/agent-chat/
  runtime/               api.ts (REST), transport.ts (SSE→polling), events.ts (contract), mapItems.ts, adapter.ts (AgentRuntime)
  state/                 useAgentChat.ts (hook), reducer.ts (UiEvent → turn)
  ThreadPane / InspectorPane / HistoryPane / NavRail
src/components/          design-system components (core, chat incl. Markdown/ApprovalRequest, data, panes)
src/tokens/              design tokens + Tailwind v4 `@theme inline` bridge
```

Inspector: **Artifact** (an answer's markdown with Copy, Download `.md`, citations), **Trace** (spans timed from server-stamped timestamps plus token usage), **Files** (uploads for this conversation; upload by button, paperclip or drag-and-drop; `@` mentions them in the composer).

## Design system notes

- Tailwind v4 via `@tailwindcss/vite`, wired to the CSS custom properties in `src/tokens/index.css` (`@theme inline`). Fonts are bundled (`@fontsource/archivo`, `@fontsource/jetbrains-mono`); icons come from an explicit `lucide-react` registry in `src/components/core/Icon.tsx`. No CDNs.
- Warm near-black surfaces, `2px` `--rule-strong` pane dividers, mono `#ec3013` accent, gap-on-rule cell grids, functional-only motion.

## Tests

- Frontend (`src/__tests__/`): `agentChat.test.tsx` (layout, collapse, history, streaming, tools, approvals, errors/Retry, Stop, per-conversation queue, markdown safety, uploads) against a test-only fake runtime (`fakeRuntime.ts`); `transport.test.ts` (resume, polling switch, de-dup, stall); `reducer.test.ts`; `contract.test.ts`; `components.test.tsx`.
- Backend (`api/tests/`): normalizer fixtures, run manager (function loop, round cap, approvals, cancel, 409, eviction), SSE framing/resume/heartbeat, ASGI route tests.

## Known limitations / follow-ups

- Run log is in memory (one backend instance); scaling out needs a shared store such as Redis Streams.
- No per-user ownership of conversations/files; single-user only.
- Conversation listing uses `GET /conversations?agent_name=…` through the OpenAI client's generic request (the SDK has no `conversations.list`); verify against your project.
- Structured artifacts (a `render_artifact` function tool feeding charts/tables) are not implemented.
- Deployment (hosting, identity, RBAC) is a separate step.
