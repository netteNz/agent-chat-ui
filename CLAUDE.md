# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

This repo is a chat UI built with React 19, TypeScript, Vite and Tailwind v4. Its backend is a separate repo, [`agent-chat-api`](https://github.com/netteNz/agent-chat-api), checked out next to this one in `../agent-chat-api`. That backend is a FastAPI app on uv and Python 3.13 that drives a Microsoft Foundry prompt agent. Backend work (runs, tools, vault, the agent definition, `.env`) happens in that repo and follows that repo's CLAUDE.md.

## Commands

```bash
npm run dev                                                      # Vite on 5173, proxies /api -> 127.0.0.1:8787
npm run typecheck && npm run lint && npm test && npm run build   # gate
npx vitest run src/__tests__/transport.test.ts -t "<test name substring>"
```

- **Dev without a backend:** open `/?mock=1`. It runs `src/dev/mockRuntime.ts`. The prompt keywords `approve`, `fail`, `slow` and `local` (a multi-round local run with a `run_tests` approval) pick scenarios. The import is gated on `import.meta.env.DEV`, so check that `dist/assets` never contains mock code.
- **Live runs:** start the backend from `../agent-chat-api`. A Vite server on a new port gets a **403** from the backend's CSRF guard until its origin is added to `CORS_ORIGINS` in that repo's `.env`.
- **Windows:** `npm run dev -- --port N` loses the `--` in PowerShell. Use `npx vite --port N --strictPort` instead.

## Local setup (macOS)

Both repos go in one parent directory: `agent-chat-ui/` and `agent-chat-api/`.

- **Prerequisites:** `brew install node uv azure-cli`. Neither repo pins a Node version (no `.nvmrc`, no `engines`). Node 26 from Homebrew passes the gate.
- **Frontend:** `npm ci`.
  - npm 11 holds back the install scripts of `esbuild` and `fsevents` until you approve them. The gate and the build pass without them. If file watching is slow, run `npm install-scripts approve fsevents`.
  - `npm audit` flags only the dev-only vitest packages. `npm audit --omit=dev` is clean.
- **Backend** (in `../agent-chat-api`): `uv sync` installs Python itself. `pyproject.toml` only asks for `>=3.13` and there is no `.python-version`, so uv picks the newest Python it has (3.15 at the time of writing).
- **Backend `.env`:** copy `.env.example`, then:
  - `CORS_ORIGINS` must include `http://localhost:5173`.
  - `AZURE_CREDENTIAL=cli`, with `az login` done first.
  - A blank `ALLOWED_HOSTS` is fine: `127.0.0.1` and `localhost` are always allowed.
- **Run:** start the backend with the `uvicorn` command from that repo's CLAUDE.md, then `npm run dev` here.
- **Smoke check through the proxy:** `curl localhost:5173/api/health` should return `{"status":"ok"}`. `curl localhost:5173/api/agent` should return the Foundry agent definition, which proves the `az` identity works. In the backend log, a short healthy turn is one `POST …/turns 202` followed by a single `GET /api/runs/{id}/events`. A turn longer than the backend's ~40 s SSE window reconnects with `Last-Event-ID`, so it shows one `events` GET per window, which is normal. Rapid repeated `?after=N` requests mean the SSE fallback to polling kicked in.

## Architecture

**Runs are detached from HTTP.**
- `POST /api/conversations/{c}/turns` returns a `runId`.
- The client reads the run's append-only `UiEvent` log over SSE (`/api/runs/{id}/events`, `Last-Event-ID`) or by polling (`?after=N`).
- `runtime/transport.ts` tries `EventSource` first and falls back to polling after two failed or stalled windows. It de-duplicates by `seq`.
- Each conversation has at most one active run. A second turn gets a `409`, and the UI queues it.
- Transport resilience: unknown or malformed events are skipped but still advance the cursor. An unreachable backend (network error, 502/503/504) is retried for about 60 s while polling, then resumes from the last seq. 401/403/404 are definitive.
- A 404 on a run makes `useAgentChat` reload that conversation and call active-run, once per run id and only if the conversation is still selected. Queued messages are kept.
- Approvals can be decided elsewhere. `approval_resolved` (source `web`, `discord`, `timeout`, or any future string) and a 409 `{approved}` from `POST /approvals` both settle the approval with no error. `ApprovalRecord.resolvedBy` is set only by the server, which is how a failed optimistic click knows not to roll back.

**Event contract (cross-repo).**
- `runtime/events.ts` mirrors the backend's Pydantic `app/events.py`.
- `src/__tests__/fixtures/ui_events.json` is a vendored copy of the backend's fixture, and the backend owns it.
- When the contract changes, update the model, both copies of the fixture, and `events.ts` together.

**Frontend flow.**
- `state/reducer.ts` folds `UiEvent`s into turns, and `state/useAgentChat.ts` is the hook the panes consume.
- A turn's `blocks` list holds its steps in order (reasoning, text, tool, approval, consent); `text`, `reasoning`, `tools` and `approvals` are the flat views of the same data. The reducer and `mapItems.ts` must produce the same order.
- `runtime/mapItems.ts` rebuilds history from conversation items, and `loadThread` follows the paging cursor. Foundry items carry no `created_at`, so reloaded Foundry turns have no times, durations or usage. Local history has `round_stats` items, which restore usage, speed, finish reason and model time (`recordedSecs`). Neither has event timestamps (`startedAt` stays unset), so there is no trace timeline.
- `features/agent-chat/metrics.ts` derives speed (output over decode time `genMs`, never over answer time) and context used (the last round, not the sum).
- The runtime is injected: `AgentChat` takes `runtime?: AgentRuntime` (`runtime/adapter.ts`). Tests use `__tests__/fakeRuntime.ts`, and dev uses `dev/mockRuntime.ts`.
- Auto-scroll is sticky. It follows the stream only while the reader is within 48px of the bottom. Otherwise it shows "Jump to latest". Sending a message re-pins the view to the bottom.

**Run ledger.**
- `features/agent-chat/ledger.ts` is a pure derivation from `AgentTurn` to gutter cells.
- `components/chat/RunLedger.tsx` renders it as an `[88px gutter | content]` grid row per block.
- `AgentTurnView.tsx` owns the shared 1 Hz tick, so only live turns re-render.
- The ledger never invents figures. A turn with no timestamps shows only its time, plus recorded totals when `round_stats` supplied them.
- Below 640px of thread width, the ledger collapses to an inline line (`useNarrow`, a ResizeObserver).

**Markdown and links (`components/chat/Markdown.tsx`, `links.ts`).**
- Agent output is untrusted. There is no raw HTML and no auto-loaded images; an image becomes a link.
- External links show their host.
- `obsidian://open` with only `vault` and `file` is the only non-http scheme allowed, through `isObsidianOpenUri`.
- Citation pills and Inspector Sources use the same helpers.

**Benchmarks (`features/benchmarks/`).**
- The nav button appears only when `GET /api/benchmarks/status` answers `enabled: true`, which needs `BENCHMARKS_DIR` in the backend's `.env`. A 404 or HTML means no. A network error or 5xx is retried (`watchBenchmarks`), because the backend may still be starting.
- The pane is its own lazy chunk. It stays mounted but hidden after the first visit, and `active: false` stops its requests.
- Pass rates are compared only among the runs that cover the most tasks (`widest`).
- During an auto-serve run the backend answers `423` to local messages and approvals. The turn shows the message, and an approval goes back to pending.

**UI shell and design system.**
- `AgentChat.tsx` composes `NavRail`, `HistoryPane`, `ThreadPane` and `InspectorPane` (Artifact, Trace and Files) in three layouts, set by `?layout=`.
- Below 900px the layout switcher hides and the inspector becomes an overlay sheet.
- `usePaneSizes.ts` holds the pane widths the user dragged (`PaneResizer`), in `localStorage`. They override the width tokens on the root element, except in the compact layout.
- Tokens live in `src/tokens/`, bridged into Tailwind with `@theme inline`. Use token utilities such as `text-meta` and `text-ui`, the `--space-*` scale and `duration-(--dur-fast)`, not arbitrary px values.
- Design rules:
  - The accent is cobalt `#2F6BFF` and is only for primary actions and live state.
  - Errors use `--loss`.
  - Red and green mean loss and gain.
  - Text is never smaller than 12px.
  - Labels are sentence case, with no uppercase eyebrows.
  - No `·` meta strings and no arrow glyphs.
  - Mono is only for code, tool names and arguments.
- Icons must be added to the explicit `lucide-react` registry in `components/core/Icon.tsx`.
- No CDNs.

## Config

- `VITE_API_BASE_URL` overrides `/api`. Use it when the backend is cross-origin, for example behind SWA's 45 s proxy cap.
- `staticwebapp.config.json` holds the production CSP (`connect-src 'self'`). Add the API origin there if the API is ever cross-origin.
