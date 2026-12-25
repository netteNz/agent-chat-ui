import React from 'react';
import type { ContextRef } from '../../../components/chat/UserMessage.tsx';
import type { CommandItem } from '../../../components/chat/CommandMenu.tsx';
import type { AgentInfo, ConversationSummary, ModelOption } from '../runtime/api.ts';
import { createHttpRuntime, type AgentRuntime } from '../runtime/adapter.ts';
import type {
  AgentTurn,
  AttachedFile,
  ConversationSection,
  InspectorTab,
  LayoutMode,
  LegacyLayoutMode,
  QueueItem,
  Turn,
} from '../types.ts';
import { isActive } from '../types.ts';
import { applyEvent, newAgentTurn, settleApproval } from './reducer.ts';

/** Accepted layout names -> current mode. Legacy names keep old bookmarks and `layout` props working. */
const LAYOUT_ALIASES: Record<string, LayoutMode> = {
  chat: 'chat',
  split: 'split',
  artifact: 'artifact',
  focus: 'chat',
  'chat-first': 'split',
  'artifact-first': 'artifact',
};
const parseLayout = (v: string | null | undefined): LayoutMode | null =>
  (v != null && Object.hasOwn(LAYOUT_ALIASES, v) ? LAYOUT_ALIASES[v] : null) ?? null;
/** Distance from the bottom (px) within which the thread still counts as "at the bottom". */
const STICKY_PX = 48;

/**
 * Fail a turn client-side (lost stream, start error). Goes through the reducer's own `done`
 * path so live reasoning stops and running tools are closed exactly as a server-side failure
 * would close them; otherwise spinners and trace durations would run on forever.
 */
function closeFailed(t: AgentTurn, message: string): AgentTurn {
  const closed = applyEvent(t, { type: 'done', status: 'failed', reason: message, seq: 0, at: Date.now() / 1000 });
  return { ...closed, error: { message, retryable: true } };
}
/** Thread key for a conversation that doesn't exist server-side yet. */
const NEW_KEY = '__new__';
const LOCAL_FILES_ERROR = 'File attachments aren’t supported on local models.';
const NO_MODELS_FILES_ERROR = 'File attachments aren’t available because no models are available.';

let defaultRuntime: AgentRuntime | undefined;
const getDefaultRuntime = () => (defaultRuntime ??= createHttpRuntime());

function readLayoutFromLocation(): LayoutMode {
  if (typeof window === 'undefined') return 'split';
  return parseLayout(new URLSearchParams(window.location.search).get('layout')) ?? 'split';
}

function formatNow(): string {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

const errMsg = (e: unknown): string => (e instanceof Error ? e.message : String(e));

function sectionFor(createdAt: number | null | undefined, now = new Date()): string {
  if (!createdAt) return 'Recent';
  const day = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const diff = Math.round((day(now) - day(new Date(createdAt * 1000))) / 86_400_000);
  return diff <= 0 ? 'Today' : diff === 1 ? 'Yesterday' : 'Earlier';
}

export type PopoverMode = 'mention' | null;

export interface PopoverMenuItem extends CommandItem {
  onSelect: () => void;
}

export interface UseAgentChatOptions {
  layout?: LayoutMode | LegacyLayoutMode;
  runtime?: AgentRuntime;
  /** The thread pane is mounted but not displayed (Benchmarks view). */
  threadHidden?: boolean;
}

export function useAgentChat({
  layout: controlledLayout,
  runtime = getDefaultRuntime(),
  threadHidden = false,
}: UseAgentChatOptions = {}) {
  // Resolved once for the initial state; the controlled-prop effect below handles later changes.
  const [initialLayout] = React.useState<LayoutMode>(
    () => parseLayout(controlledLayout) ?? readLayoutFromLocation(),
  );
  // The panel's last width mode. The visible layout is derived from this plus whether the
  // panel is actually open (see `layout` below), so it can't drift from what's on screen.
  const [panelWide, setPanelWide] = React.useState<boolean>(initialLayout === 'artifact');

  // Explicit user toggle flags (histUser / inspUser) override automatic ResizeObserver
  // collapse below 1200px / 1000px so manually opening a drawer on a narrow viewport sticks.
  const [histOpen, setHistOpenState] = React.useState<boolean>(initialLayout !== 'artifact');
  const [inspOpen, setInspOpenState] = React.useState<boolean>(initialLayout !== 'chat');
  const [histUserOverride, setHistUserOverride] = React.useState<boolean>(false);
  const [inspUserOverride, setInspUserOverride] = React.useState<boolean>(false);
  const [rootWidth, setRootWidth] = React.useState<number>(0);
  const [inspFullscreen, setInspFullscreen] = React.useState<boolean>(false);

  const [tab, setTab] = React.useState<InspectorTab>('artifact');
  const [artifactTurnId, setArtifactTurnId] = React.useState<string | null>(null);
  const [traceTurnId, setTraceTurnId] = React.useState<string | null>(null);

  // ---- backend data -------------------------------------------------------
  const [agent, setAgent] = React.useState<AgentInfo | null>(null);
  const [agentError, setAgentError] = React.useState<string | null>(null);
  const [models, setModels] = React.useState<ModelOption[]>([]);
  const [modelsEmpty, setModelsEmpty] = React.useState<boolean>(false);
  const [modelsError, setModelsError] = React.useState<string | null>(null);
  const [selectedModel, setSelectedModel] = React.useState<string | null>(null);
  const [vaultTools, setVaultTools] = React.useState<boolean>(true);
  const [conversations, setConversations] = React.useState<ConversationSummary[]>([]);
  const [convError, setConvError] = React.useState<string | null>(null);
  const [activeConvId, setActiveConvId] = React.useState<string | null>(null);
  const [threads, setThreads] = React.useState<Record<string, Turn[]>>({});
  const [threadLoading, setThreadLoading] = React.useState<boolean>(false);
  const [threadError, setThreadError] = React.useState<string | null>(null);
  // Conversations with a live run -> {turnId, runId (null until the POST returns)}.
  const [activeRuns, setActiveRuns] = React.useState<
    Record<string, { turnId: string; runId: string | null }>
  >({});

  const [draft, setDraft] = React.useState<string>('');
  const [attachments, setAttachments] = React.useState<AttachedFile[]>([]);
  // Uploaded but not yet sent: stays @-mentionable after its chip is removed.
  const [staged, setStaged] = React.useState<AttachedFile[]>([]);
  const [uploading, setUploading] = React.useState<number>(0);
  const [uploadError, setUploadError] = React.useState<string | null>(null);
  const [queue, setQueue] = React.useState<QueueItem[]>([]);
  const [popMode, setPopMode] = React.useState<PopoverMode>(null);
  const [activeMenuIndex, setActiveMenuIndex] = React.useState<number>(0);

  const [openKeys, setOpenKeys] = React.useState<Record<string, boolean>>({});
  const [convSearch, setConvSearch] = React.useState<string>('');
  const [fileSearch, setFileSearch] = React.useState<string>('');
  const [copiedTurnId, setCopiedTurnId] = React.useState<string | null>(null);
  const [feedback, setFeedback] = React.useState<Record<string, 'up' | 'down' | null>>({});

  const rootRef = React.useRef<HTMLDivElement | null>(null);
  const scrollRef = React.useRef<HTMLDivElement | null>(null);
  const taRef = React.useRef<HTMLTextAreaElement | null>(null);
  const fileInputRef = React.useRef<HTMLInputElement | null>(null);

  const subsRef = React.useRef<Map<string, { close: () => void }>>(new Map());
  const cancelledRef = React.useRef<Set<string>>(new Set());
  const loadedRef = React.useRef<Set<string>>(new Set());
  // Runs whose 404 already triggered a reload; a second 404 for the same run just fails the turn.
  const recoveredRunsRef = React.useRef<Set<string>>(new Set());
  // Conversations whose run was lost and not reloaded: selecting one again loads it afresh.
  const staleRef = React.useRef<Set<string>>(new Set());
  const queueRef = React.useRef<QueueItem[]>([]);
  const activeConvRef = React.useRef<string | null>(activeConvId);
  const activeRunsRef = React.useRef(activeRuns);
  const modelsRef = React.useRef<ModelOption[]>(models);
  const selectedModelRef = React.useRef<string | null>(selectedModel);
  const vaultToolsRef = React.useRef<boolean>(vaultTools);
  const modelTouchedRef = React.useRef<boolean>(false);
  const canAttachFilesRef = React.useRef<boolean>(true);
  const filesBlockedErrorRef = React.useRef<string>(LOCAL_FILES_ERROR);
  // Bumped whenever unsent files are dropped; an upload from an older epoch is discarded.
  const uploadEpochRef = React.useRef(0);
  const modelsSeqRef = React.useRef(0);
  const copyTimerRef = React.useRef<number | null>(null);
  const queueTimersRef = React.useRef<Set<number>>(new Set());
  const mountedRef = React.useRef(true);

  queueRef.current = queue;
  activeConvRef.current = activeConvId;
  activeRunsRef.current = activeRuns;
  modelsRef.current = models;
  selectedModelRef.current = selectedModel;
  vaultToolsRef.current = vaultTools;

  const activeConv = React.useMemo(
    () => (activeConvId ? conversations.find((c) => c.id === activeConvId) ?? null : null),
    [activeConvId, conversations],
  );

  const activeModelOption: ModelOption | null = React.useMemo(() => {
    if (!activeConvId) {
      return models.find((m) => m.id === selectedModel) ?? null;
    }
    if (activeConv?.model) {
      const exact = models.find((m) => m.id === activeConv.model);
      if (exact) return exact;
      const backend: 'foundry' | 'local' =
        activeConv.backend ?? (activeConvId.startsWith('conv_local_') ? 'local' : 'foundry');
      return {
        id: activeConv.model,
        label: activeConv.model,
        backend,
        category: backend === 'local' ? 'local' : 'cloud',
        supportsFiles: backend !== 'local',
        supportsVault: true,
        defaultVault: activeConv.vaultTools ?? true,
      };
    }
    // Prefix fallback ensures local threads still block files if /models hasn't loaded.
    if (activeConvId.startsWith('conv_local_') || activeConv?.backend === 'local') {
      return {
        id: 'local',
        label: 'Local model',
        backend: 'local',
        category: 'local',
        supportsFiles: false,
        supportsVault: true,
        defaultVault: activeConv?.vaultTools ?? true,
      };
    }
    return models.find((m) => m.backend === 'foundry') ?? null;
  }, [activeConvId, activeConv, models, selectedModel]);

  // With no model option, only a new chat against an explicitly empty model list is blocked:
  // Foundry-only backends, open conversations and the pre-load state stay enabled.
  const canAttachFiles = activeModelOption?.supportsFiles ?? (activeConvId !== null || !modelsEmpty);
  const noModels = !canAttachFiles && !activeModelOption;
  canAttachFilesRef.current = canAttachFiles;
  filesBlockedErrorRef.current = noModels ? NO_MODELS_FILES_ERROR : LOCAL_FILES_ERROR;

  const turnsKey = activeConvId ?? NEW_KEY;
  const turns: Turn[] = React.useMemo(() => threads[turnsKey] ?? [], [threads, turnsKey]);
  const running = Boolean(activeRuns[turnsKey]);

  // Sync external layout prop if provided
  React.useEffect(() => {
    const mode = parseLayout(controlledLayout);
    if (!mode) return;
    setPanelWide(mode === 'artifact');
    setHistOpenState(mode !== 'artifact');
    setInspOpenState(mode !== 'chat');
    setHistUserOverride(false);
    setInspUserOverride(false);
    setInspFullscreen(false);
  }, [controlledLayout]);

  const setLayoutMode = React.useCallback((nextLayout: LayoutMode) => {
    setPanelWide(nextLayout === 'artifact');
    setHistOpenState(nextLayout !== 'artifact');
    // Inline (not setInspOpen, declared below): choosing split/artifact in the 900-1000px band
    // must set the user override, or effectiveInspOpen stays false and nothing visibly happens.
    setInspOpenState(nextLayout !== 'chat');
    setInspUserOverride(nextLayout !== 'chat');
    setHistUserOverride(false);
    setInspFullscreen(false);
  }, []);

  // Keep ?layout= in step with the panel however it was opened or closed (switcher, NavRail,
  // "Open in artifact", the inspector's X). Uses the stored intent, not effectiveInspOpen, so an
  // automatic collapse on a narrow window doesn't overwrite the user's choice. Writes only on a
  // change (not on mount, StrictMode double-run included), so loading the app leaves the URL alone.
  const urlLayout: LayoutMode = !inspOpen ? 'chat' : panelWide ? 'artifact' : 'split';
  const lastUrlLayout = React.useRef(urlLayout);
  React.useEffect(() => {
    if (lastUrlLayout.current === urlLayout) return;
    lastUrlLayout.current = urlLayout;
    if (typeof window === 'undefined') return;
    const url = new URL(window.location.href);
    if (url.searchParams.get('layout') === urlLayout) return;
    url.searchParams.set('layout', urlLayout);
    window.history.replaceState(null, '', url.toString());
  }, [urlLayout]);

  // Measure root container width via ResizeObserver to drive responsive pane collapse
  React.useEffect(() => {
    const el = rootRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;

    const measure = () => {
      const w = Math.round(el.getBoundingClientRect().width);
      if (w > 0) setRootWidth((prev) => (prev === w ? prev : w));
    };

    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (entry && entry.contentRect.width > 0) {
        const w = Math.round(entry.contentRect.width);
        setRootWidth((prev) => (prev === w ? prev : w));
      } else {
        measure();
      }
    });

    measure();
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Sticky auto-scroll: follow the stream only while the reader is parked at the bottom.
  // 48px of slack absorbs sub-pixel rounding and the last half-line of a growing paragraph,
  // so a reader who scrolls up even slightly stops being dragged back down.
  const atBottomRef = React.useRef(true);
  const [atBottom, setAtBottom] = React.useState(true);

  // Under `display: none` the scroll metrics all read 0, which would look like "at the bottom"
  // and overwrite a scrolled-up reader's state. Asked of the DOM so it can't lag behind a commit.
  const isThreadHidden = () => Boolean(scrollRef.current?.closest('[hidden]'));
  // Offset to return to; null once the reader has moved to another conversation.
  const savedScrollRef = React.useRef<number | null>(null);

  const handleThreadScroll = React.useCallback(() => {
    const el = scrollRef.current;
    if (!el || isThreadHidden()) return;
    const near = el.scrollHeight - el.scrollTop - el.clientHeight <= STICKY_PX;
    atBottomRef.current = near;
    setAtBottom((prev) => (prev === near ? prev : near));
  }, []);

  /** Call while the thread is still displayed, just before hiding it. */
  const prepareThreadHide = React.useCallback(() => {
    // Scroll events arrive a frame late: re-measure, or a reader who has just scrolled away
    // from (or back to) the bottom would be restored by the old answer.
    handleThreadScroll();
    savedScrollRef.current = scrollRef.current?.scrollTop ?? null;
    // A focused but hidden composer must not keep receiving keys, nor keep its menu open.
    taRef.current?.blur();
    setPopMode(null);
    setActiveMenuIndex(0);
  }, [handleThreadScroll]);

  // Back from hidden, before paint. The browser isn't trusted to have kept scrollTop.
  const wasHiddenRef = React.useRef(false);
  React.useLayoutEffect(() => {
    if (threadHidden) {
      wasHiddenRef.current = true;
      return;
    }
    if (!wasHiddenRef.current) return;
    wasHiddenRef.current = false;
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTop = atBottomRef.current ? el.scrollHeight : (savedScrollRef.current ?? 0);
    handleThreadScroll();
  }, [threadHidden, handleThreadScroll]);

  // The thread unmounts while the inspector is fullscreen, so streamed updates can't pin it.
  // On remount the scroller starts at the top: re-pin if the reader was following, then re-measure.
  const restoreThreadScroll = React.useCallback(() => {
    const el = scrollRef.current;
    if (el && atBottomRef.current && !isThreadHidden()) el.scrollTop = el.scrollHeight;
    handleThreadScroll();
  }, [handleThreadScroll]);

  const jumpToLatest = React.useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    atBottomRef.current = true;
    setAtBottom(true);
    el.scrollTop = el.scrollHeight;
  }, []);

  React.useEffect(() => {
    const el = scrollRef.current;
    if (el && running && atBottomRef.current && !isThreadHidden()) el.scrollTop = el.scrollHeight;
    // Re-measure after content or thread changes: "Jump to latest" now shows whenever the
    // reader isn't at the bottom, so a stale flag from another thread must not linger.
    handleThreadScroll();
  }, [threads, running, activeConvId, handleThreadScroll]);

  // Close every live subscription & timer on unmount (runs keep going server-side).
  React.useEffect(() => {
    mountedRef.current = true;
    const subs = subsRef.current;
    const timers = queueTimersRef.current;
    return () => {
      mountedRef.current = false;
      subs.forEach((s) => s.close());
      subs.clear();
      timers.forEach((t) => window.clearTimeout(t));
      if (copyTimerRef.current != null) window.clearTimeout(copyTimerRef.current);
    };
  }, []);

  // ---- bootstrap: agent info + conversation list ---------------------------
  const refreshConversations = React.useCallback(async () => {
    try {
      const list = await runtime.listConversations();
      if (mountedRef.current) {
        setConversations(list);
        setConvError(null);
      }
    } catch (e) {
      if (mountedRef.current) setConvError(errMsg(e));
    }
  }, [runtime]);

  /** Unsent attachments belong to the conversation they were added in; never carry them over. */
  const clearUnsentFiles = React.useCallback(() => {
    uploadEpochRef.current += 1;
    setAttachments([]);
    setStaged([]);
  }, []);

  const refreshModels = React.useCallback(async () => {
    // Only the latest request may apply, so a slow older response can't overwrite a newer one.
    const seq = ++modelsSeqRef.current;
    const stale = () => !mountedRef.current || seq !== modelsSeqRef.current;
    try {
      const res = await runtime.listModels?.();
      if (stale()) return;
      setModelsError(null);
      // Only mark empty when /models returns an explicit empty list; older backends omit it or 404 (null).
      if (!res || !Array.isArray(res.models)) return;
      if (res.models.length === 0) {
        setModels([]);
        setModelsEmpty(true);
        return;
      }
      setModelsEmpty(false);
      setModels(res.models);

      const current = selectedModelRef.current;
      const kept = res.models.find((m) => m.id === current);
      // A user's pick wins while it exists; otherwise follow the server default.
      const next =
        (modelTouchedRef.current ? kept : undefined) ??
        res.models.find((m) => m.id === res.defaultModel) ??
        res.models[0]!;
      if (!kept) modelTouchedRef.current = false;
      // Same selection: leave the vault toggle alone, it may have been flipped by hand.
      if (next.id === current) return;
      selectedModelRef.current = next.id;
      setSelectedModel(next.id);
      setVaultTools(next.defaultVault);
      // New chat only: chips in an open conversation don't depend on the picker.
      if (!next.supportsFiles && activeConvRef.current === null) clearUnsentFiles();
    } catch (e) {
      // Keep the last good list (and modelsEmpty); a failed Retry must not re-enable attaching.
      if (!stale()) setModelsError(errMsg(e));
    }
  }, [runtime, clearUnsentFiles]);

  React.useEffect(() => {
    let live = true;
    runtime
      .getAgent()
      .then((a) => live && setAgent(a))
      .catch((e) => live && setAgentError(errMsg(e)));
    void refreshModels();
    void refreshConversations();
    return () => {
      live = false;
    };
  }, [runtime, refreshConversations, refreshModels]);

  // Below 900px the inspector becomes an overlay sheet and the layout switcher disappears.
  const compact = rootWidth > 0 && rootWidth < 900;
  const effectiveHistOpen = histOpen && (rootWidth === 0 || rootWidth >= 1200 || histUserOverride);
  const effectiveInspOpen = inspOpen && (rootWidth === 0 || rootWidth >= 1000 || inspUserOverride);

  // Derived, never stored: whatever opens or closes the panel (NavRail, "Open in artifact",
  // the inspector's X) is reflected here, so the switcher selection always matches the screen.
  const layout: LayoutMode = !effectiveInspOpen ? 'chat' : panelWide ? 'artifact' : 'split';

  const setHistOpen = React.useCallback((next: boolean) => {
    setHistOpenState(next);
    setHistUserOverride(next);
  }, []);

  const setInspOpen = React.useCallback((next: boolean, extraTab?: InspectorTab) => {
    setInspOpenState(next);
    setInspUserOverride(next);
    if (!next) setInspFullscreen(false);
    if (extraTab) setTab(extraTab);
  }, []);

  const openInspectorTab = React.useCallback(
    (targetTab: InspectorTab) => {
      if (effectiveInspOpen && tab === targetTab) setInspOpen(false);
      else setInspOpen(true, targetTab);
    },
    [effectiveInspOpen, tab, setInspOpen],
  );

  const openArtifact = React.useCallback(
    (turnId: string) => {
      setArtifactTurnId(turnId);
      setInspOpen(true, 'artifact');
    },
    [setInspOpen],
  );

  const viewTrace = React.useCallback(
    (turnId: string, toolId: string) => {
      setTraceTurnId(turnId);
      setInspOpen(true, 'trace');
      setOpenKeys((prev) => ({ ...prev, [`tr:${toolId}`]: true }));
    },
    [setInspOpen],
  );

  const toggleOpenKey = React.useCallback((key: string, next?: boolean) => {
    setOpenKeys((prev) => ({ ...prev, [key]: next ?? !prev[key] }));
  }, []);

  const focusComposer = React.useCallback(() => {
    window.setTimeout(() => taRef.current?.focus(), 0);
  }, []);

  // ---- files ----------------------------------------------------------------
  const conversationFiles: AttachedFile[] = React.useMemo(() => {
    const seen = new Map<string, AttachedFile>();
    for (const t of turns) if (t.role === 'user') for (const f of t.files) seen.set(f.id, f);
    for (const f of staged) seen.set(f.id, f);
    for (const f of attachments) seen.set(f.id, f);
    return [...seen.values()];
  }, [turns, staged, attachments]);

  const chips: ContextRef[] = React.useMemo(
    () => attachments.map((f) => ({ kind: 'file' as const, label: f.filename })),
    [attachments],
  );

  const addAttachment = React.useCallback(
    (f: AttachedFile) => {
      setAttachments((prev) => (prev.some((x) => x.id === f.id) ? prev : [...prev, f]));
      focusComposer();
    },
    [focusComposer],
  );

  const removeChip = React.useCallback((chip: ContextRef) => {
    setAttachments((prev) => prev.filter((f) => f.filename !== chip.label));
  }, []);

  const uploadFiles = React.useCallback(
    async (files: File[]) => {
      if (!canAttachFilesRef.current) {
        setUploadError(filesBlockedErrorRef.current);
        return;
      }
      // One epoch per batch: once the chat or model changes, the remaining files are dropped too.
      const epoch = uploadEpochRef.current;
      // canAttachFiles is checked too: an upload can start before the model list has loaded.
      const discarded = () => epoch !== uploadEpochRef.current || !canAttachFilesRef.current;
      const reportDiscard = (name: string) =>
        setUploadError(
          canAttachFilesRef.current
            ? `${name} wasn’t attached because you switched chats.`
            : filesBlockedErrorRef.current,
        );
      for (const file of files) {
        setUploading((n) => n + 1);
        setUploadError(null);
        try {
          const up = await runtime.uploadFile(file);
          if (mountedRef.current) {
            if (discarded()) {
              reportDiscard(file.name);
              return; // `finally` still settles the counter
            }
            const f = { id: up.id, filename: up.filename };
            setStaged((prev) => (prev.some((x) => x.id === f.id) ? prev : [...prev, f]));
            addAttachment(f);
          }
        } catch (e) {
          if (mountedRef.current) {
            if (discarded()) {
              reportDiscard(file.name);
              return;
            }
            setUploadError(`${file.name}: ${errMsg(e)}`);
          }
        } finally {
          if (mountedRef.current) setUploading((n) => n - 1);
        }
      }
    },
    [runtime, addAttachment],
  );

  const openFilePicker = React.useCallback(() => {
    if (!canAttachFilesRef.current) {
      setUploadError(filesBlockedErrorRef.current);
      return;
    }
    fileInputRef.current?.click();
  }, []);

  const handleFileInput = React.useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const files = Array.from(e.target.files ?? []);
      e.target.value = ''; // allow re-selecting the same file
      if (!files.length) return;
      if (!canAttachFilesRef.current) {
        setUploadError(filesBlockedErrorRef.current);
        return;
      }
      void uploadFiles(files);
    },
    [uploadFiles],
  );

  const handleDrop = React.useCallback(
    (e: React.DragEvent) => {
      if (!e.dataTransfer?.files?.length) return;
      e.preventDefault();
      if (!canAttachFilesRef.current) {
        setUploadError(filesBlockedErrorRef.current);
        return;
      }
      void uploadFiles(Array.from(e.dataTransfer.files));
    },
    [uploadFiles],
  );

  // ---- runs -------------------------------------------------------------------
  /** Turn ids are unique across threads, so updates don't need to know the thread key. */
  const updateAgentTurn = React.useCallback((turnId: string, fn: (t: AgentTurn) => AgentTurn) => {
    setThreads((prev) => {
      for (const [key, list] of Object.entries(prev)) {
        const i = list.findIndex((t) => t.id === turnId && t.role === 'agent');
        if (i >= 0) {
          const next = list.slice();
          next[i] = fn(list[i] as AgentTurn);
          return { ...prev, [key]: next };
        }
      }
      return prev;
    });
  }, []);

  const clearRun = React.useCallback((turnId: string) => {
    subsRef.current.delete(turnId);
    setActiveRuns((prev) => {
      const next = { ...prev };
      for (const [k, v] of Object.entries(next)) if (v.turnId === turnId) delete next[k];
      return next;
    });
  }, []);

  const recoverRef = React.useRef<(turnId: string, runId: string, convId: string, err: Error) => void>(
    () => {},
  );

  const startRunRef = React.useRef<(c: string | null, t: string, f: AttachedFile[]) => void>(
    () => {},
  );

  /** Subscribe to a run's event log from `afterSeq` and fold events into the turn. */
  const attach = React.useCallback(
    (turnId: string, runId: string, afterSeq: number, convId: string) => {
      let finalStatus: string | null = null;
      const sub = runtime.events(runId, afterSeq, {
        onEvent: (e) => {
          if (e.type === 'done') finalStatus = e.status;
          updateAgentTurn(turnId, (t) => applyEvent(t, e));
        },
        onEnd: () => {
          clearRun(turnId);
          void refreshConversations();
          // Auto-drain only after a natural completion: a failed/stopped run must not
          // silently fire queued messages.
          if (finalStatus !== 'completed' || !mountedRef.current) return;
          const next = queueRef.current.find((q) => q.convId === convId);
          if (!next) return;
          setQueue((prev) => prev.filter((q) => q.id !== next.id));
          const timer = window.setTimeout(() => {
            queueTimersRef.current.delete(timer);
            startRunRef.current(next.convId, next.text, next.files);
          }, 250);
          queueTimersRef.current.add(timer);
        },
        onError: (err) => recoverRef.current(turnId, runId, convId, err),
      });
      subsRef.current.set(turnId, sub);
    },
    [runtime, updateAgentTurn, clearRun, refreshConversations],
  );

  /**
   * The transport gave up on a run. A 404 means the backend no longer knows it, but the
   * conversation may still have an active run (or a finished answer), so reload it through the
   * normal path instead of leaving the tab dead. Everything else just fails the turn.
   */
  const recoverLostRun = React.useCallback(
    async (turnId: string, runId: string, convId: string, err: Error) => {
      const message = `Lost the run stream: ${err.message}`;
      const failTurnNow = () => {
        clearRun(turnId);
        staleRef.current.add(convId);
        updateAgentTurn(turnId, (t) => (isActive(t) ? closeFailed(t, message) : t));
      };
      const leave = () => {
        // The user moved on: forget the cached thread so the next visit loads it cleanly rather
        // than merging a fresh snapshot into stale local turns.
        failTurnNow();
        setThreads((prev) => {
          const next = { ...prev };
          delete next[convId];
          return next;
        });
        loadedRef.current.delete(convId);
      };

      const status = (err as { status?: number }).status;
      // Once per run id: if the re-attached run 404s again we stop instead of looping.
      if (status !== 404 || recoveredRunsRef.current.has(runId) || !mountedRef.current) {
        failTurnNow();
        return;
      }
      recoveredRunsRef.current.add(runId);
      if (activeConvRef.current !== convId) return leave();

      // Fail the turn but keep its activeRuns entry as a placeholder while reloading: the
      // composer then queues new messages instead of racing the snapshot.
      updateAgentTurn(turnId, (t) => (isActive(t) ? closeFailed(t, message) : t));
      subsRef.current.delete(turnId);
      try {
        const [loaded, active] = await Promise.all([
          runtime.loadThread(convId),
          runtime.activeRun(convId),
        ]);
        if (!mountedRef.current) return;
        // Stop (or anything else) released the placeholder while we were fetching.
        if (activeRunsRef.current[convId]?.turnId !== turnId) return;
        if (activeConvRef.current !== convId) return leave();

        if (active) {
          let list = loaded;
          if (list[list.length - 1]?.role === 'agent') list = list.slice(0, -1);
          const liveId = `a_run_${active.id}`;
          // The re-attached run gets no second recovery: if it 404s too, fail instead of looping.
          recoveredRunsRef.current.add(active.id);
          list = [...list, { ...newAgentTurn(liveId, formatNow()), runId: active.id }];
          setActiveRuns((prev) => ({ ...prev, [convId]: { turnId: liveId, runId: active.id } }));
          attach(liveId, active.id, 0, convId);
          setThreads((prev) => ({ ...prev, [convId]: list }));
        } else {
          clearRun(turnId);
          setThreads((prev) => {
            // History with no answer after the last prompt: keep the failed turn so the user
            // still sees what happened and can Retry.
            const old = prev[convId]?.find((t) => t.id === turnId);
            const keep = old && loaded[loaded.length - 1]?.role === 'user' ? [...loaded, old] : loaded;
            return { ...prev, [convId]: keep };
          });
        }
      } catch {
        // Reload failed too: the failed turn stays, and the composer is released.
        staleRef.current.add(convId);
        if (mountedRef.current) clearRun(turnId);
      }
    },
    [runtime, attach, clearRun, updateAgentTurn],
  );
  recoverRef.current = (turnId, runId, convId, err) => void recoverLostRun(turnId, runId, convId, err);

  const failTurn = React.useCallback(
    (turnId: string, message: string) => {
      clearRun(turnId);
      updateAgentTurn(turnId, (t) => closeFailed(t, message));
    },
    [clearRun, updateAgentTurn],
  );

  const startRun = React.useCallback(
    (targetConv: string | null, text: string, files: AttachedFile[]) => {
      const stamp = `${Date.now()}${Math.random().toString(36).slice(2, 6)}`;
      const turnId = `a${stamp}`;
      const key0 = targetConv ?? NEW_KEY;
      const userTurn: Turn = {
        id: `u${stamp}`,
        role: 'user',
        time: formatNow(),
        text,
        files,
        context: files.map((f) => ({ kind: 'file' as const, label: f.filename })),
      };
      // Sending is an explicit "take me to the answer": re-pin even if the reader had scrolled up.
      // While hidden only the queue can send, and that must not move the reader's place.
      if (!isThreadHidden()) {
        atBottomRef.current = true;
        setAtBottom(true);
      }
      setThreads((prev) => ({
        ...prev,
        [key0]: [...(prev[key0] ?? []), userTurn, newAgentTurn(turnId, formatNow())],
      }));
      setActiveRuns((prev) => ({ ...prev, [key0]: { turnId, runId: null } }));

      void (async () => {
        try {
          let convId = targetConv;
          if (!convId) {
            // First message of a new chat: create the conversation (title = first prompt),
            // then re-key everything that was parked under NEW_KEY.
            const title = text.length > 60 ? `${text.slice(0, 58)}…` : text;
            const modelId = selectedModelRef.current;
            const opt = modelId ? modelsRef.current.find((m) => m.id === modelId) ?? null : null;
            const vt = vaultToolsRef.current;
            // Omit options when no model catalog was loaded so Foundry-only callers stay unchanged.
            const created =
              modelId !== null
                ? await runtime.createConversation(title, { model: modelId, vaultTools: vt })
                : await runtime.createConversation(title);
            convId = created;
            loadedRef.current.add(created);
            setThreads((prev) => {
              const { [NEW_KEY]: pending, ...rest } = prev;
              return { ...rest, [created]: [...(rest[created] ?? []), ...(pending ?? [])] };
            });
            setActiveRuns((prev) => {
              const { [NEW_KEY]: pending, ...rest } = prev;
              return pending ? { ...rest, [created]: pending } : rest;
            });
            setQueue((prev) => prev.map((q) => (q.convId === null ? { ...q, convId: created } : q)));
            const summary: ConversationSummary = {
              id: created,
              title,
              createdAt: Date.now() / 1000,
              ...(modelId !== null
                ? {
                    model: modelId,
                    backend:
                      opt?.backend ?? (created.startsWith('conv_local_') ? 'local' : 'foundry'),
                    vaultTools: vt,
                  }
                : created.startsWith('conv_local_')
                  ? { backend: 'local' as const, vaultTools: vt }
                  : {}),
            };
            setConversations((prev) => [summary, ...prev]);
            if (activeConvRef.current === null) setActiveConvId(created);
          }
          const target = convId;
          const { runId } = await runtime.startTurn(target, text, files);
          if (!mountedRef.current) return;
          updateAgentTurn(turnId, (t) => ({ ...t, runId }));
          if (cancelledRef.current.has(turnId)) {
            // Stop was pressed before the run existed; cancel it now that we have its id. Don't
            // register it in activeRuns: stopRun already cleared it, and re-adding it here would
            // leave the conversation "running" forever with every new message queued.
            void runtime.cancel(runId).catch(() => {});
            return;
          }
          setActiveRuns((prev) => ({ ...prev, [target]: { turnId, runId } }));
          attach(turnId, runId, 0, target);
        } catch (e) {
          if (mountedRef.current) failTurn(turnId, errMsg(e));
        }
      })();
    },
    [runtime, attach, failTurn, updateAgentTurn],
  );
  startRunRef.current = startRun;

  const submitPrompt = React.useCallback(
    (text: string, files: AttachedFile[] = []) => {
      const trimmed = text.trim();
      if (!trimmed) return;
      const target = activeConvRef.current;
      if (activeRunsRef.current[target ?? NEW_KEY]) {
        // One run per conversation (the server answers 409 otherwise): hold the message in
        // the queue, remembering which conversation it belongs to.
        setQueue((prev) => [
          ...prev,
          {
            id: `q${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            convId: target,
            text: trimmed,
            files,
          },
        ]);
      } else {
        startRun(target, trimmed, files);
      }
    },
    [startRun],
  );

  const sendDraft = React.useCallback(() => {
    const trimmed = draft.trim();
    if (!trimmed) return;
    const files = attachments;
    setDraft('');
    setAttachments([]);
    setStaged([]);
    setPopMode(null);
    setActiveMenuIndex(0);
    if (taRef.current) taRef.current.style.height = '';
    submitPrompt(trimmed, files);
  }, [draft, attachments, submitPrompt]);

  const stopRun = React.useCallback(async () => {
    const entry = activeRunsRef.current[activeConvRef.current ?? NEW_KEY];
    if (!entry) return;
    const { turnId, runId } = entry;
    cancelledRef.current.add(turnId);
    subsRef.current.get(turnId)?.close();
    clearRun(turnId);
    // Mark cancelled immediately; the server's own `done{cancelled}` would be redundant.
    updateAgentTurn(turnId, (t) =>
      applyEvent(t, { type: 'done', status: 'cancelled', seq: 0, at: Date.now() / 1000 }),
    );
    if (runId) {
      try {
        await runtime.cancel(runId);
      } catch {
        /* run may already be finished or evicted */
      }
    }
  }, [runtime, clearRun, updateAgentTurn]);

  const resolveApproval = React.useCallback(
    async (turnId: string, approvalId: string, approve: boolean) => {
      const entry = Object.values(activeRunsRef.current).find((r) => r.turnId === turnId);
      // Optimistic, unless the server already settled this approval (event beat the click).
      updateAgentTurn(turnId, (t) =>
        t.approvals.some((a) => a.id === approvalId && a.resolvedBy === undefined)
          ? settleApproval(t, approvalId, approve)
          : t,
      );
      if (!entry?.runId) return;
      try {
        const outcome = await runtime.approve(entry.runId, approvalId, approve);
        if (outcome?.alreadyResolved) {
          // 409: decided elsewhere. Adopt that decision; a note only if it differs from our click
          // (an `approval_resolved` event, if it arrives, refines the source).
          updateAgentTurn(turnId, (t) =>
            t.approvals.some((a) => a.id === approvalId && a.resolvedBy === undefined)
              ? settleApproval(t, approvalId, outcome.approved, outcome.approved === approve ? 'web' : 'elsewhere')
              : t,
          );
        }
      } catch (e) {
        // The server is still waiting on this decision: roll the optimistic update back so the
        // Approve/Deny buttons come back and the user can try again. Skip it when the server
        // has meanwhile settled the approval (event) or the turn has ended: nothing to retry.
        updateAgentTurn(turnId, (t) => {
          const a = t.approvals.find((x) => x.id === approvalId);
          if (!a || a.resolvedBy !== undefined || !isActive(t)) return t;
          return {
            ...t,
            approvals: t.approvals.map((x) => (x.id === approvalId ? { ...x, state: 'pending' as const } : x)),
            status: t.status === 'streaming' ? 'awaiting_approval' : t.status,
            error: { message: `Approval didn’t go through: ${errMsg(e)}. Try again.`, retryable: false },
          };
        });
        return;
      }
      // Clear a previous failed-attempt message once a retry succeeds.
      updateAgentTurn(turnId, (t) =>
        t.error?.message.startsWith('Approval didn’t go through') ? { ...t, error: undefined } : t,
      );
    },
    [runtime, updateAgentTurn],
  );

  // The queue shown in the composer = messages for the conversation on screen.
  const visibleQueue = React.useMemo(
    () => queue.filter((q) => q.convId === activeConvId),
    [queue, activeConvId],
  );

  const removeQueued = React.useCallback(
    (index: number) => {
      const item = visibleQueue[index];
      if (item) setQueue((prev) => prev.filter((q) => q.id !== item.id));
    },
    [visibleQueue],
  );

  const runQueued = React.useCallback(
    (index: number) => {
      const item = visibleQueue[index];
      if (!item || activeRunsRef.current[item.convId ?? NEW_KEY]) return;
      setQueue((prev) => prev.filter((q) => q.id !== item.id));
      startRun(item.convId, item.text, item.files);
    },
    [visibleQueue, startRun],
  );

  // ---- composer popovers --------------------------------------------------
  const handleDraftChange = React.useCallback((val: string) => {
    setDraft(val);
    setPopMode(/(^|\s)@[\w.-]*$/.test(val) ? 'mention' : null);
    setActiveMenuIndex(0);
  }, []);

  /** Put text in the composer without sending (empty-state starters). */
  const fillDraft = React.useCallback(
    (text: string) => {
      handleDraftChange(text);
      focusComposer();
    },
    [handleDraftChange, focusComposer],
  );

  const menuItems: PopoverMenuItem[] = React.useMemo(() => {
    if (popMode !== 'mention') return [];
    const query = (draft.match(/@([\w.-]*)$/)?.[1] ?? '').toLowerCase();
    return conversationFiles
      .filter((f) => f.filename.toLowerCase().includes(query))
      .map((f) => ({
        name: f.filename,
        desc: 'Uploaded file',
        icon: 'file-spreadsheet',
        hint: attachments.some((a) => a.id === f.id) ? 'Added' : '',
        onSelect: () => {
          setDraft((prev) => prev.replace(/@[\w.-]*$/, ''));
          setPopMode(null);
          setActiveMenuIndex(0);
          addAttachment(f);
        },
      }));
  }, [popMode, draft, conversationFiles, attachments, addAttachment]);

  const handleComposerKeyDown = React.useCallback(
    (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
      if (!popMode) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        setPopMode(null);
        setActiveMenuIndex(0);
        return;
      }
      if (menuItems.length === 0) return;
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActiveMenuIndex((prev) => (prev + 1) % menuItems.length);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActiveMenuIndex((prev) => (prev - 1 + menuItems.length) % menuItems.length);
      } else if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        (menuItems[activeMenuIndex] ?? menuItems[0])?.onSelect();
      }
    },
    [popMode, menuItems, activeMenuIndex],
  );

  const openMentionMenu = React.useCallback(() => {
    if (!canAttachFilesRef.current) return;
    setDraft((prev) => `${prev}${prev && !/\s$/.test(prev) ? ' @' : '@'}`);
    setPopMode('mention');
    setActiveMenuIndex(0);
    focusComposer();
  }, [focusComposer]);

  // ---- conversations ------------------------------------------------------
  const selectModel = React.useCallback(
    (id: string) => {
      modelTouchedRef.current = true;
      setSelectedModel(id);
      const opt = modelsRef.current.find((m) => m.id === id);
      if (opt) {
        setVaultTools(opt.defaultVault);
        // Drop unsent attachments when switching to a model that rejects files (backend returns 400).
        if (!opt.supportsFiles) clearUnsentFiles();
      }
      setUploadError(null);
    },
    [clearUnsentFiles],
  );

  const toggleVaultTools = React.useCallback(() => {
    setVaultTools((prev) => !prev);
  }, []);

  const startNewChat = React.useCallback(() => {
    if (activeConvRef.current !== null) savedScrollRef.current = null;
    setActiveConvId(null);
    clearUnsentFiles();
    setUploadError(null);
    setPopMode(null);
    setActiveMenuIndex(0);
    setThreadError(null);
    focusComposer();
  }, [focusComposer, clearUnsentFiles]);

  // Global new-chat shortcut
  React.useEffect(() => {
    const onWindowKeyDown = (e: KeyboardEvent) => {
      // Cmd+N (mac) or Ctrl+N (everywhere else). Some browsers reserve Ctrl+N for a new window
      // and never deliver it to the page; the sidebar button remains the fallback there.
      if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'n') {
        e.preventDefault();
        startNewChat();
      }
    };
    window.addEventListener('keydown', onWindowKeyDown);
    return () => window.removeEventListener('keydown', onWindowKeyDown);
  }, [startNewChat]);

  const selectConversation = React.useCallback(
    (id: string) => {
      if (id !== activeConvRef.current) {
        clearUnsentFiles();
        savedScrollRef.current = null;
      }
      setActiveConvId(id);
      setUploadError(null);
      setPopMode(null);
      setActiveMenuIndex(0);
      setThreadError(null);
      if (loadedRef.current.has(id)) {
        if (!staleRef.current.has(id) || activeRunsRef.current[id]) return;
        // The load below appends local turns to the server snapshot, which already has these.
        setThreads((prev) => {
          const next = { ...prev };
          delete next[id];
          return next;
        });
      }
      staleRef.current.delete(id);
      loadedRef.current.add(id);
      setThreadLoading(true);
      void (async () => {
        try {
          const [loaded, active] = await Promise.all([
            runtime.loadThread(id),
            runtime.activeRun(id),
          ]);
          if (!mountedRef.current) return;
          let list = loaded;
          if (active) {
            // A run is in flight: drop the partial agent turn Foundry may already list and
            // replay the run's full event log into a fresh live turn instead (no duplicates).
            if (list[list.length - 1]?.role === 'agent') list = list.slice(0, -1);
            const turnId = `a_run_${active.id}`;
            const live: AgentTurn = { ...newAgentTurn(turnId, formatNow()), runId: active.id };
            list = [...list, live];
            setActiveRuns((prev) => ({ ...prev, [id]: { turnId, runId: active.id } }));
            attach(turnId, active.id, 0, id);
          }
          // The composer stays usable while loading, so turns may already have been added
          // locally under this id. Keep them after the server snapshot instead of overwriting.
          const snapshot = list;
          setThreads((prev) => ({ ...prev, [id]: [...snapshot, ...(prev[id] ?? [])] }));
        } catch (e) {
          loadedRef.current.delete(id); // allow retry by re-selecting
          if (mountedRef.current) setThreadError(errMsg(e));
        } finally {
          if (mountedRef.current) setThreadLoading(false);
        }
      })();
    },
    [runtime, attach, clearUnsentFiles],
  );

  const copyTurn = React.useCallback((turn: AgentTurn) => {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(turn.text).catch(() => {});
    }
    setCopiedTurnId(turn.id);
    if (copyTimerRef.current != null) window.clearTimeout(copyTimerRef.current);
    copyTimerRef.current = window.setTimeout(() => setCopiedTurnId(null), 1400);
  }, []);

  const toggleFeedback = React.useCallback((turnId: string, dir: 'up' | 'down') => {
    setFeedback((prev) => ({ ...prev, [turnId]: prev[turnId] === dir ? null : dir }));
  }, []);

  const retryFromTurn = React.useCallback(
    (turnIndex: number) => {
      const prevTurn = turns[turnIndex - 1];
      if (prevTurn && prevTurn.role === 'user') submitPrompt(prevTurn.text, prevTurn.files);
    },
    [turns, submitPrompt],
  );

  const conversationSections: ConversationSection[] = React.useMemo(() => {
    const query = convSearch.trim().toLowerCase();
    const order = ['Today', 'Yesterday', 'Earlier', 'Recent'];
    const groups = new Map<string, ConversationSection['items']>();
    for (const c of conversations) {
      if (query && !c.title.toLowerCase().includes(query)) continue;
      const s = sectionFor(c.createdAt);
      groups.set(s, [...(groups.get(s) ?? []), c]);
    }
    return order.filter((s) => groups.has(s)).map((s) => ({ section: s, items: groups.get(s)! }));
  }, [conversations, convSearch]);

  const agentTurns = React.useMemo(
    () => turns.filter((t): t is AgentTurn => t.role === 'agent'),
    [turns],
  );
  const artifactTurn =
    agentTurns.find((t) => t.id === artifactTurnId) ??
    [...agentTurns].reverse().find((t) => t.text) ??
    null;
  const traceTurn =
    agentTurns.find((t) => t.id === traceTurnId) ?? agentTurns[agentTurns.length - 1] ?? null;

  const headerTitle = activeConvId
    ? (conversations.find((c) => c.id === activeConvId)?.title ?? 'Conversation')
    : 'New conversation';

  return {
    rootRef,
    scrollRef,
    handleThreadScroll,
    atBottom,
    jumpToLatest,
    restoreThreadScroll,
    prepareThreadHide,
    compact,
    refreshConversations,
    taRef,
    fileInputRef,
    agent,
    agentError,
    models,
    modelsEmpty,
    modelsError,
    noModels,
    refreshModels,
    selectedModel,
    selectModel,
    vaultTools,
    toggleVaultTools,
    activeModelOption,
    canAttachFiles,
    layout,
    setLayoutMode,
    effectiveHistOpen,
    effectiveInspOpen,
    inspFullscreen,
    setInspFullscreen,
    setHistOpen,
    setInspOpen,
    openInspectorTab,
    openArtifact,
    viewTrace,
    tab,
    setTab,
    artifactTurn,
    traceTurn,
    activeConvId,
    selectConversation,
    startNewChat,
    conversationSections,
    convError,
    convSearch,
    setConvSearch,
    fileSearch,
    setFileSearch,
    headerTitle,
    headerBreadcrumbParent: agent?.name ?? 'Agent',
    turns,
    threadLoading,
    threadError,
    running,
    runningConvIds: Object.keys(activeRuns),
    draft,
    handleDraftChange,
    fillDraft,
    handleComposerKeyDown,
    sendDraft,
    submitPrompt,
    stopRun,
    resolveApproval,
    chips,
    removeChip,
    addAttachment,
    conversationFiles,
    attachments,
    uploading,
    uploadError,
    openFilePicker,
    handleFileInput,
    handleDrop,
    uploadFiles,
    queue: visibleQueue,
    removeQueued,
    runQueued,
    popMode,
    setPopMode,
    menuItems,
    activeMenuIndex,
    openMentionMenu,
    openKeys,
    toggleOpenKey,
    copiedTurnId,
    copyTurn,
    feedback,
    toggleFeedback,
    retryFromTurn,
  };
}
