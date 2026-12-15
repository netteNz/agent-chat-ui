# `agent-chat-ui`

A chat UI built with React 19, TypeScript, Vite and Tailwind CSS v4. Its product shell has three layouts: `chat-first`, `artifact-first` and `focus`. It talks to a **Microsoft Foundry agent** through a separate local FastAPI backend, [`agent-chat-api`](https://github.com/netteNz/agent-chat-api).

## Architecture

```
Browser (this repo)                              agent-chat-api (127.0.0.1:8787)          Foundry
useAgentChat
  POST /api/conversations/{c}/turns ───────────▶ RunManager (detached asyncio run) ──▶ responses.create(stream)
  GET  /api/runs/{id}/events  (SSE, Last-Event-ID resume)  ◀── append-only UiEvent log {seq, at, …}
  GET  /api/runs/{id}/events?after=N  (JSON polling fallback, same log)
  POST /api/runs/{id}/cancel | /approvals,  POST /api/files,  GET /api/conversations …
```

**Transport (`runtime/transport.ts`)**
- The client opens an `EventSource` first.
- Browsers never expose SSE comments, so the server also sends a named `heartbeat` event.
- If more than 15 s pass with no event or heartbeat, that window counts as stalled.
- After two failed or stalled windows in a row, the client switches to polling. Polling starts at 1 s and backs off to 4 s.
- Events are de-duplicated by `seq`.
- Unknown or malformed events are skipped on both transports, and their `seq` still advances the cursor.
- While polling, an unreachable backend (network error, or 502/503/504) is retried with backoff for about 60 s and then resumes from the last `seq`, so a backend restart doesn't need a page reload. 401, 403 and 404 end the stream at once.
- On a 404 (run evicted or unknown) the hook reloads the conversation and re-attaches if `active-run` reports a run. It does this once per run id and only while that conversation is still on screen.
- `approval_resolved` events (an approval decided in Discord, by timeout, or in another tab) clear the Approve/Deny buttons. A 409 `{message, approved}` from `POST /approvals` is treated the same way.

**Contract**
- `runtime/events.ts` mirrors the backend's Pydantic `app/events.py`.
- `src/__tests__/fixtures/ui_events.json` is a vendored copy of the backend's fixture. The backend owns it. When the contract changes, update both repos.

**Markdown**
- Agent replies render through `react-markdown` with `remark-gfm`.
- There is no raw HTML.
- External links open with `rel="noopener noreferrer"` and show their host.
- `obsidian://open?vault=…&file=…` is the only extra scheme allowed, for vault citations.

**Hosting shape**
- `staticwebapp.config.json` provides the SPA fallback.
- SWA's `/api` proxy cuts requests off at 45 s, so set `VITE_API_BASE_URL` to the backend host to stream directly. The backend's CORS allow-list must then include the SWA origin.
- The production CSP has `connect-src 'self'`, so add the API origin to it when the API is cross-origin.

## Setup

Prerequisites: Node 20+. For live runs you also need [`agent-chat-api`](https://github.com/netteNz/agent-chat-api) running on `127.0.0.1:8787`. See its README for Foundry and `az login` setup.

```bash
npm install
```

## Commands

```bash
npm run dev          # Vite (5173), proxies /api -> 127.0.0.1:8787
npm run typecheck && npm run lint && npm test && npm run build
npm audit --omit=dev # supply chain, report-only
```

- **Dev mock.** Open `/?mock=1` in dev to run against a scripted in-browser runtime (`src/dev/mockRuntime.ts`) with no backend. Prompt keywords pick a scenario:
  - `approve`: an approval request
  - `fail`: a turn error
  - `slow`: a ~20 s stream, for testing scroll

  The mock is behind `import.meta.env.DEV` and is not in production builds.
- **Layouts.** Launch into a layout with `?layout=chat-first|artifact-first|focus`.

## Layout

```
src/features/agent-chat/
  runtime/               api.ts (REST), transport.ts (SSE→polling), events.ts (contract), mapItems.ts, adapter.ts (AgentRuntime)
  state/                 useAgentChat.ts (hook), reducer.ts (UiEvent → turn)
  ledger.ts              run-ledger derivation (gutter figures per agent turn)
  ThreadPane / AgentTurnView / InspectorPane / HistoryPane / NavRail
src/components/          design-system components (core, chat incl. Markdown/RunLedger/ApprovalRequest, data, panes)
src/tokens/              design tokens + Tailwind v4 `@theme inline` bridge
src/dev/                 dev-only mock runtime
```

The Inspector has three tabs:
- **Artifact:** an answer's markdown, with Copy, a `.md` download and citations.
- **Trace:** spans timed from server-stamped timestamps, plus token usage.
- **Files:** uploads for this conversation. Upload with the button, the paperclip, or drag-and-drop; `@` mentions them in the composer.

## Design system notes

- **Palette ("ledger ink"):** cool near-black surfaces with a cobalt `#2F6BFF` accent. The accent is reserved for primary actions and live state. Red and green are used only for loss and gain, and errors use the loss colour.
- **Type:** Archivo for all UI. JetBrains Mono is only for code, tool names and arguments. Text is never smaller than 12px, and labels are sentence case.
- **Run ledger:** each agent turn has a gutter with right-aligned, tabular figures: the start time, offsets for reasoning, tools and the answer, and then the total time and tokens. A cobalt cursor sits at the rule's foot while the turn streams. In a narrow thread it collapses to one inline line. Turns reloaded from history show only their time.
- **Build details:** Tailwind v4 through `@tailwindcss/vite`, wired to the CSS custom properties in `src/tokens/` with `@theme inline`. Fonts are bundled. Icons come from an explicit `lucide-react` registry. There are no CDNs.

## Tests

- Tests live in `src/__tests__/` and run against a test-only fake runtime (`fakeRuntime.ts`):
  - `agentChat.test.tsx` covers layout, collapse, history, streaming, sticky scroll, tools, approvals, errors and Retry, Stop, the queue, markdown safety, uploads and the empty state.
  - `transport.test.ts`, `reducer.test.ts`, `ledger.test.ts`, `contract.test.ts` and `components.test.tsx` cover their own modules.
- Backend tests live in `agent-chat-api`.

## Known limitations

- **Single user only.** There is no per-user ownership of conversations or files.
- **Structured artifacts are not implemented.** That would be a `render_artifact` function tool feeding charts and tables.
- **Deployment is a separate step.** That covers hosting, identity and RBAC.
