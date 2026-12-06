# `agent-chat-ui`

React 19 + TypeScript + Vite + Tailwind CSS v4 implementation of the **Agent Chat Design System** and its 3-layout interactive product shell (`chat-first`, `artifact-first`, `focus`).

## Stack & Key Technical Decisions

- **Framework:** React 19, TypeScript (strict), Vite 7
- **Styling:** Tailwind CSS v4 (`@tailwindcss/vite`) wired directly to the design system's CSS custom properties via `@theme inline` in `src/tokens/index.css`. Base resets live under `@layer base`. All JS hover handlers from the reference JSX were replaced with native CSS `:hover`, `:focus-within`, and `:focus-visible`.
- **Zero External CDNs:**
  - Fonts bundled locally via `@fontsource/archivo` (weights 400–800) and `@fontsource/jetbrains-mono` (weights 400–500).
  - Icons bundled via an explicit kebab-case registry over `lucide-react` in `src/components/core/Icon.tsx` (tree-shaken, preserving legacy aliases such as `chart-column`, `ellipsis`, `loader-circle`, and `square-pen`).
- **Design Fidelity:** Warm near-black surfaces (`#0d0c0c` rail, `#121110` app/thread, `#161514` panes, `#1a1918` raised/composer, `#1c1a19` messages/popovers, `#0f0e0e` code), `2px` `--rule-strong` pane dividers with aligned `52px` pane headers, mono `#ec3013` accent (`#ff9783` for small red text and negative deltas), gap-on-rule cell grids, and functional-only motion (`ds-spin`, `ds-blink`, `150ms` chevron rotation).

## Architecture & Data Flow

```mermaid
flowchart LR
  UI["Composer / FollowUps / Starters"] --> Hook["useAgentChat (state, queue, ResizeObserver)"]
  Hook -->|"runTurn({ prompt, context, signal })"| Runtime["AgentRuntime interface"]
  Runtime --> Mock["mockRuntime (async generator)"]
  Mock -->|"AgentStreamEvent stream"| Hook
  Hook --> Thread["ThreadPane"]
  Hook --> History["HistoryPane"]
  Hook --> Inspector["InspectorPane (Artifact / Trace / Files)"]
  Thread -->|"openArtifact / openInTrace"| Inspector
  Inspector -->|"addChip"| Thread
```

### Runtime Adapter Boundary (`src/features/agent-chat/runtime/`)

UI state is decoupled from execution via `AgentRuntime` (`adapter.ts`):

```ts
export interface AgentRuntime {
  runTurn(input: RunTurnInput): AsyncIterable<AgentStreamEvent>;
}
```

Events follow a discriminated union: `thinking_delta`, `thinking_done`, `tool_start`, `tool_done` (optional `artifactVersion`), `block_start`, `block_update`, and `done`. `AgentChat` accepts an optional `runtime` prop, so replacing `defaultMockRuntime` (`mockRuntime.ts`) with an SSE or WebSocket client requires implementing `AgentRuntime` with no UI changes.

## What Was Implemented

### 1. Design Tokens (`src/tokens/`)
- `colors.css` — ink ramp, foreground ramp, mono red accent, data-viz colors, semantic surfaces, rules/borders, text roles.
- `typography.css` — Archivo + JetBrains Mono stacks and type scale variables.
- `spacing.css` — spacing scale, corner radii (`--radius-xs` through `--radius-2xl`), popover shadow, layout widths, motion timings.
- `base.css` — `ds-spin` / `ds-blink` keyframes, dark scrollbars, focus-visible ring, selection highlight.
- `index.css` — `@fontsource` imports, token imports, Tailwind v4 `@theme inline` bridge.

### 2. Component Library (`src/components/`, barrel-exported via `src/components/index.ts`)

| Group | Components | Notes |
| --- | --- | --- |
| **Core** (`core/`) | `Icon`, `Button`, `IconButton`, `Tag`, `Chip`, `SegmentedControl`, `Tabs`, `SearchInput` | Matches original `.d.ts` prop contracts; `Tabs` uses `-mb-[2px]` to seat its `2px` red active indicator flush on `PaneHeader`'s bottom rule. |
| **Chat** (`chat/`) | `MessageHeader`, `UserMessage`, `ThinkingBlock`, `ToolCallGroup`, `ArtifactCard`, `FollowUps`, `CommandMenu`, `Composer` | `ThinkingBlock` and `ToolCallGroup` support both controlled and uncontrolled open states; `Composer` auto-grows to `200px`, manages context chips, queued messages (`Run now` when idle, `Remove`), `Stop`, and floating `CommandMenu`. |
| **Data** (`data/`) | `KpiGrid`, `DataTable`, `BarChart` | `KpiGrid` uses `1px` gap-on-rule framing; `DataTable` supports `plain` (optional `totalRow` + `−` negative delta coloring) and `grid` (mono sticky-header SQL result box); `BarChart` supports multi-series comparison and single-series per-bar highlight overrides. |
| **Panes** (`panes/`) | `PaneHeader` (+ `Breadcrumb`), `ConversationItem` (+ `SectionLabel`), `TraceSpan`, `FileRow` | `TraceSpan` supports controlled expansion for cross-pane trace jumping and renders proportional waterfall bars (`model` vs `tool`). |

### 3. Interactive 3-Layout App (`src/features/agent-chat/`)
- **Layouts (`AgentChat.tsx`):** 4-column CSS grid supporting `chat-first` (`56px | 264px | 1fr | 480px`), `artifact-first` (`56px | collapsed | 440px | 1fr`), and `focus` (`56px | 264px | 1fr (max 780px centered) | 560px on demand`). Synced with `?layout=` query param and switchable live from the thread header.
- **Responsive Collapse (`useAgentChat.ts`):** `ResizeObserver` on the shell root auto-collapses History below `1200px` and Inspector below `1000px`, while preserving explicit manual toggles (`histUserOverride` / `inspUserOverride`).
- **Thread & Streaming (`ThreadPane.tsx`, `useAgentChat.ts`):**
  - Seeded Northwind Finance thread (`EMEA Q3 revenue review`) + `New analysis` empty state (`⌘ N`) with 4 starter cards.
  - Streaming turn lifecycle: live thinking words -> sequential tool calls -> streaming rich-text blocks with blinking red caret.
  - `Stop` aborts via `AbortController` + monotonic run ID, marks in-flight tools `cancelled`, shows `Stopped by you · Retry`, and does not auto-drain the queue. Natural completion drains the next queued message automatically.
  - `/` slash commands (`/chart`, `/sql`, `/dashboard`, `/report`, `/explain`) and `@` source mentions with `ArrowUp`/`ArrowDown`/`Enter`/`Escape` keyboard navigation.
  - Message actions: Copy (clipboard + 1.4s check feedback), thumbs-up/down toggles, Regenerate, clickable `FollowUps`.
- **Inspector (`InspectorPane.tsx`):**
  - **Artifact tab:** `Dashboard` (`KpiGrid`, Revenue by segment `BarChart`, Weekly bookings `BarChart`, conditional v3 `Slipped renewals` table unlocked by drill-down runs, `Largest movers` table), `Report` (CFO memo), and `Data` (mono `DataTable` grid + SQL query), plus fullscreen expand and Publish toggle.
  - **Trace tab:** Run summary (`run_4f2a91`), 4-tile stats grid, `0s`–`11.8s` axis, and 6 expandable `TraceSpan` waterfall rows linked from `ToolCallGroup`'s `Open in trace`.
  - **Files tab:** Live filter `SearchInput`, expandable warehouse schemas (`finance`, `growth`, `ops`), Uploaded and Knowledge lists with add-to-context buttons synced to composer chips.

## Commands

Run from `agent-chat-ui/` (or with `npm --prefix agent-chat-ui`):

```bash
npm run dev        # Start Vite dev server (http://localhost:5173)
npm run typecheck  # Strict TypeScript check (tsc --noEmit)
npm run lint       # ESLint check
npm test           # Run Vitest + Testing Library suite (16 tests)
npm run build      # Typecheck + production bundle into dist/
```

URL query parameters for launching directly into a layout:
- `http://localhost:5173/?layout=chat-first`
- `http://localhost:5173/?layout=artifact-first`
- `http://localhost:5173/?layout=focus`

## Test Coverage (`src/__tests__/`)
- `components.test.tsx` (7 tests): Core controls, `ThinkingBlock` auto-collapse, `ToolCallGroup` expansion + trace callback, `DataTable` negative delta / total row, `KpiGrid`, `BarChart`, `TraceSpan`, `FileRow`, and `Composer` queue/stop states.
- `agentChat.test.tsx` (9 tests): Layout switching + `?layout=` sync, `ResizeObserver` responsive collapse & manual override, `Open in trace` cross-pane span expansion, streaming drill-down upgrading Dashboard to v3, `Stop`/Retry/queueing/auto-drain, `/` & `@` keyboard navigation + Files add-to-context, Artifact view switching, Copy/feedback/`⌘ N`.

## Current Limitations & Stubs
- **Static chrome controls:** Workspace switcher (`Northwind Finance`), data-source picker (`analytics_prod`), `Share`, `Download`, `Settings`, `Account`, and `More` match the design kit visually without backend/modal handlers wired.
- **Mock runtime & ephemeral state:** `mockRuntime` replays two scripted scenarios (`drill` and `report` based on prompt keywords), and conversation state is in-memory only (resets on page reload).
