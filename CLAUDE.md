# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

React 19 + TypeScript + Vite + Tailwind v4 chat UI, backed by a local FastAPI app (`api/`, uv, Python 3.13) that drives a Microsoft Foundry prompt agent through the Responses API. `README.md` has setup and the full architecture notes; this file covers what you need to work on the code.

## Commands

Run from the repo root (`agent-chat-ui/`):

```bash
npm run dev            # Vite (5173) + API (8787) together
npm run typecheck && npm run lint && npm test && npm run build   # frontend gate
npm run test:api       # pytest, fakes only (no network, no Azure)
npm run lint:api       # ruff check + ruff format --check + pyright
```

Single tests:

```bash
npx vitest run src/__tests__/transport.test.ts -t "<test name substring>"
cd api && uv run pytest tests/test_vault.py -q -k "<test name substring>"
```

Agent definition (Foundry mutation, so confirm with the user before `--apply`):

```bash
cd api && uv run python -m scripts.publish_agent           # dry-run: diff of current vs new definition
cd api && uv run python -m scripts.publish_agent --apply   # creates a new agent version
```

Windows notes: in PowerShell, `npm run dev:web -- --port N` loses the `--`, so Vite takes the port as its root folder. Use `npx vite --port N --strictPort` instead. If `uv` isn't on PATH, use `C:\Program Files\WinGet\Links\uv.exe`. The dev API runs without `--reload` unless started via `npm run dev:api`, so restart it after backend changes.

## Architecture

**Runs are detached from HTTP.**
- `POST /api/conversations/{c}/turns` starts a run (`api/app/runs.py`, `RunManager`) as an asyncio task and returns a `runId`.
- The run normalizes Foundry Responses stream events (`normalize.py`) into `UiEvent`s with a monotonic `seq`, and appends them to an in-memory log.
- Clients read that log over SSE (`/api/runs/{id}/events`, resume with `Last-Event-ID`) or by JSON polling (`?after=N`).
- The frontend `runtime/transport.ts` tries `EventSource` first, falls back to polling after two failed or stalled windows, and de-dups by `seq`.
- One active run per conversation; a second turn gets `409`, and the UI queues it.

**Event contract.**
- `api/app/events.py` (Pydantic) is the source of truth, and `src/features/agent-chat/runtime/events.ts` mirrors it.
- `api/tests/fixtures/ui_events.json` is validated by both test suites.
- Change all three together.
- Frontend flow: `state/reducer.ts` folds `UiEvent`s into turns, and `state/useAgentChat.ts` is the hook the panes consume. Turns loaded from history are rebuilt by `runtime/mapItems.ts` from conversation items. Foundry items carry no `created_at`, so reloaded turns have no times, durations or usage.

**Function tools run in the backend, not in Foundry.**
- The agent emits a `function_call`. `runs.py` runs it through `api/app/tools/registry.py` (60 s timeout per call, at most 8 rounds) and continues the response with `function_call_output`.
- `ToolRegistry.tool(name, description=, args=PydanticModel)` registers a handler. The model validates arguments and also generates the **strict** JSON schema that `registry.schemas()` returns: all properties required, optional ones as nullable, `additionalProperties: false`.
- `call()` never raises; errors go back to the model as `{"error": …}`.
- A handler can return `ToolOutput(value, events)` to emit extra UI events, for example `Citation`.
- The registry is the single source for the function tools in the agent definition: `scripts/publish_agent.py` reads `registry.schemas()`. After changing a tool's name or args, re-publish the agent, or Foundry keeps the old schema.

**Agent definition.**
- `api/agent/instructions.md` is the system prompt.
- `publish_agent.py` starts from the live latest definition and replaces only `instructions` and the function tools, because `create_version` replaces the whole definition.
- Reasoning summaries only stream if the definition has `reasoning={effort, summary:"auto"}`.
- The async Azure SDK needs `aiohttp`.

**Vault tools (`api/app/vault/`).** Read-only Obsidian tools (`vault_search/read/links/list/recent`), registered in `create_app` only when `VAULT_PATH` is set.
- `paths.py` (`VaultPolicy`) is the security boundary.
  - A note is visible only if it matches `VAULT_INCLUDE` and not `VAULT_EXCLUDE` or the built-in denies (`.obsidian`, `.trash`, `*.excalidraw.md`). An empty include list exposes nothing.
  - `..`, absolute and drive paths are rejected, and resolved symlinks must stay inside the root and stay visible.
- `index.py` holds an in-memory BM25F index, Obsidian-style wikilink resolution and backlinks. It rebuilds when file mtimes or counts change.
- Hidden notes are never indexed, so they can't leak through search, list or backlinks. Keep that invariant. "Not found" deliberately doesn't distinguish excluded from missing.
- `vault_read` emits an `obsidian://open?vault=…&file=…` citation.

**Local security layer (`api/app/main.py`).** The API is unauthenticated and acts as the developer's Azure identity (`AZURE_CREDENTIAL=cli|managed_identity`, never `DefaultAzureCredential`). Three guards protect it:
- `TrustedHostMiddleware` blocks DNS rebinding.
- `CsrfGuard`: every non-GET `/api` request needs `X-Agent-Client: web` (sent by `runtime/api.ts`), and its `Origin`, if present, must be in `CORS_ORIGINS`. A Vite dev server on a new port therefore gets **403** until its origin is added to `CORS_ORIGINS` in `api/.env`. Rejections are logged as `csrf reject …` with the reason.
- Run errors reach the UI as a generic message plus an error id; details are only in the server log.

**Markdown and links (`src/components/chat/Markdown.tsx`, `links.ts`).**
- Agent output is untrusted: no raw HTML and no auto-loaded images (an image becomes a link).
- External links show their host.
- The only non-http scheme allowed is `obsidian://open` with only `vault` and `file` params, via `isObsidianOpenUri`.
- Citation pills (`ThreadPane.tsx`) and Inspector Sources (`InspectorPane.tsx`) use the same helpers.

**UI shell.**
- `AgentChat.tsx` composes `NavRail`, `HistoryPane`, `ThreadPane` and `InspectorPane` (tabs: Artifact, Trace, Files) in three layouts, selectable with `?layout=chat-first|artifact-first|focus`.
- `src/components/` is the design system.
- Styling uses Tailwind v4 bound to CSS variables in `src/tokens/` through `@theme inline`. The accent is cobalt `--accent: #2F6BFF`; the README's `#ec3013` is outdated.
- Icons must be added to the explicit `lucide-react` registry in `components/core/Icon.tsx`.
- No CDNs.

## Config

`api/.env` is git-ignored; `api/.env.example` lists the keys:
- Foundry: `FOUNDRY_PROJECT_ENDPOINT`, `FOUNDRY_AGENT_NAME`.
- Local security: `CORS_ORIGINS`, `ALLOWED_HOSTS`, `AZURE_CREDENTIAL`.
- Vault: `VAULT_PATH`, `VAULT_INCLUDE`, `VAULT_EXCLUDE`.
- Debugging: `DISABLE_SSE=1` forces the polling fallback.

List settings are comma-separated. Empty values are ignored (`env_ignore_empty`), so a blank `VAULT_PATH=` disables the vault instead of pointing it at the current directory. `staticwebapp.config.json` holds the production CSP (`connect-src 'self'`); add the API origin there if it is ever cross-origin.
