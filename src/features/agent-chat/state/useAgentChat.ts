import React from 'react';
import type { ContextRef } from '../../../components/chat/UserMessage.tsx';
import type { CommandItem } from '../../../components/chat/CommandMenu.tsx';
import type {
  AgentTurn,
  ArtifactView,
  ConversationItemData,
  ConversationSection,
  InspectorTab,
  LayoutMode,
  QueueItem,
  Turn,
} from '../types.ts';
import type { AgentRuntime } from '../runtime/adapter.ts';
import { defaultMockRuntime } from '../runtime/mockRuntime.ts';
import {
  CONVERSATION_SECTIONS,
  SLASH_COMMANDS,
  SOURCES,
  createSeedTurns,
} from '../runtime/seedData.ts';

const VALID_LAYOUTS: readonly LayoutMode[] = ['chat-first', 'artifact-first', 'focus'];

const KIND_ICON: Record<ContextRef['kind'], string> = {
  table: 'table',
  file: 'file-spreadsheet',
  doc: 'file-text',
  source: 'database',
};

function readLayoutFromLocation(): LayoutMode {
  if (typeof window === 'undefined') return 'chat-first';
  const param = new URLSearchParams(window.location.search).get('layout');
  if (param && (VALID_LAYOUTS as readonly string[]).includes(param)) {
    return param as LayoutMode;
  }
  return 'chat-first';
}

function formatNow(): string {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function serializeTurnText(turn: AgentTurn): string {
  return turn.blocks
    .map((block) => {
      if (block.type === 'p') return block.parts.map((p) => p.text).join('');
      if (block.type === 'h') return block.text;
      if (block.type === 'ul') {
        return block.items
          .map((item) => `• ${item.map((p) => p.text).join('')}`)
          .join('\n');
      }
      if (block.type === 'table') {
        const header = block.columns.map((c) => c.label).join(' | ');
        const rows = block.rows
          .map((r) => block.columns.map((c) => r[c.key] ?? '').join(' | '))
          .join('\n');
        return `${header}\n${rows}`;
      }
      return `${block.title} (${block.kind})`;
    })
    .join('\n\n');
}

export type PopoverMode = 'slash' | 'mention' | null;

export interface PopoverMenuItem extends CommandItem {
  onSelect: () => void;
}

export interface UseAgentChatOptions {
  layout?: LayoutMode;
  runtime?: AgentRuntime;
}

export function useAgentChat({
  layout: controlledLayout,
  runtime = defaultMockRuntime,
}: UseAgentChatOptions = {}) {
  const [layout, setLayoutState] = React.useState<LayoutMode>(
    () => controlledLayout ?? readLayoutFromLocation(),
  );

  // Explicit user toggle flags (histUser / inspUser) override automatic ResizeObserver
  // collapse below 1200px / 1000px so manually opening a drawer on a narrow viewport sticks.
  const [histOpen, setHistOpenState] = React.useState<boolean>(
    () => layout !== 'artifact-first',
  );
  const [inspOpen, setInspOpenState] = React.useState<boolean>(
    () => layout !== 'focus',
  );
  const [histUserOverride, setHistUserOverride] = React.useState<boolean>(false);
  const [inspUserOverride, setInspUserOverride] = React.useState<boolean>(false);
  const [rootWidth, setRootWidth] = React.useState<number>(0);
  const [inspFullscreen, setInspFullscreen] = React.useState<boolean>(false);

  const [tab, setTab] = React.useState<InspectorTab>('artifact');
  const [artifactView, setArtifactView] = React.useState<ArtifactView>('dash');
  const [dashVersion, setDashVersion] = React.useState<number>(2);
  const [published, setPublished] = React.useState<boolean>(false);

  const [activeConvId, setActiveConvId] = React.useState<string>('c1');
  const [customConvs, setCustomConvs] = React.useState<ConversationItemData[]>([]);
  const [threads, setThreads] = React.useState<Record<string, Turn[]>>(() => ({
    c1: createSeedTurns(),
  }));

  const [running, setRunning] = React.useState<boolean>(false);
  const [runConvId, setRunConvId] = React.useState<string | null>(null);

  const [draft, setDraft] = React.useState<string>('');
  const [chips, setChips] = React.useState<ContextRef[]>([]);
  const [queue, setQueue] = React.useState<QueueItem[]>([]);
  const [popMode, setPopMode] = React.useState<PopoverMode>(null);
  const [activeMenuIndex, setActiveMenuIndex] = React.useState<number>(0);

  const [openKeys, setOpenKeys] = React.useState<Record<string, boolean>>({});
  const [openSchemas, setOpenSchemas] = React.useState<Record<string, boolean>>({
    finance: true,
  });
  const [convSearch, setConvSearch] = React.useState<string>('');
  const [fileSearch, setFileSearch] = React.useState<string>('');
  const [copiedTurnId, setCopiedTurnId] = React.useState<string | null>(null);
  const [feedback, setFeedback] = React.useState<Record<string, 'up' | 'down' | null>>({});

  const rootRef = React.useRef<HTMLDivElement | null>(null);
  const scrollRef = React.useRef<HTMLDivElement | null>(null);
  const taRef = React.useRef<HTMLTextAreaElement | null>(null);

  const abortRef = React.useRef<AbortController | null>(null);
  const runIdRef = React.useRef<number>(0);
  const runningRef = React.useRef<boolean>(false);
  const queueRef = React.useRef<QueueItem[]>([]);
  const threadsRef = React.useRef<Record<string, Turn[]>>(threads);
  const activeConvRef = React.useRef<string>(activeConvId);
  const runConvRef = React.useRef<string | null>(runConvId);
  const copyTimerRef = React.useRef<number | null>(null);
  const queueTimerRef = React.useRef<number | null>(null);

  runningRef.current = running;
  queueRef.current = queue;
  threadsRef.current = threads;
  activeConvRef.current = activeConvId;
  runConvRef.current = runConvId;

  // Sync external layout prop if provided
  React.useEffect(() => {
    if (!controlledLayout) return;
    setLayoutState(controlledLayout);
    setHistOpenState(controlledLayout !== 'artifact-first');
    setInspOpenState(controlledLayout !== 'focus');
    setHistUserOverride(false);
    setInspUserOverride(false);
    setInspFullscreen(false);
  }, [controlledLayout]);

  const setLayoutMode = React.useCallback((nextLayout: LayoutMode) => {
    setLayoutState(nextLayout);
    setHistOpenState(nextLayout !== 'artifact-first');
    setInspOpenState(nextLayout !== 'focus');
    setHistUserOverride(false);
    setInspUserOverride(false);
    setInspFullscreen(false);

    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      url.searchParams.set('layout', nextLayout);
      window.history.replaceState(null, '', url.toString());
    }
  }, []);

  // Measure root container width via ResizeObserver to drive responsive pane collapse
  React.useEffect(() => {
    const el = rootRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;

    const measure = () => {
      const w = Math.round(el.getBoundingClientRect().width);
      if (w > 0) {
        setRootWidth((prev) => (prev === w ? prev : w));
      }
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

  // Auto-scroll thread during active streaming updates
  React.useEffect(() => {
    const el = scrollRef.current;
    if (el && running) {
      el.scrollTop = el.scrollHeight;
    }
  }, [threads, running]);

  const cleanupOnUnmount = React.useCallback(() => {
    runIdRef.current++;
    abortRef.current?.abort();
    if (copyTimerRef.current != null) window.clearTimeout(copyTimerRef.current);
    if (queueTimerRef.current != null) window.clearTimeout(queueTimerRef.current);
  }, []);

  // Abort any in-flight stream & clear pending timers on unmount
  React.useEffect(() => {
    return () => {
      cleanupOnUnmount();
    };
  }, [cleanupOnUnmount]);

  const effectiveHistOpen =
    histOpen && (rootWidth === 0 || rootWidth >= 1200 || histUserOverride);
  const effectiveInspOpen =
    inspOpen && (rootWidth === 0 || rootWidth >= 1000 || inspUserOverride);

  const setHistOpen = React.useCallback((next: boolean) => {
    setHistOpenState(next);
    setHistUserOverride(next);
  }, []);

  const setInspOpen = React.useCallback(
    (next: boolean, extraTab?: InspectorTab, extraView?: ArtifactView) => {
      setInspOpenState(next);
      setInspUserOverride(next);
      if (!next) setInspFullscreen(false);
      if (extraTab) setTab(extraTab);
      if (extraView) setArtifactView(extraView);
    },
    [],
  );

  const openInspectorTab = React.useCallback(
    (targetTab: InspectorTab) => {
      if (effectiveInspOpen && tab === targetTab) {
        setInspOpen(false);
      } else {
        setInspOpen(true, targetTab);
      }
    },
    [effectiveInspOpen, tab, setInspOpen],
  );

  const openArtifact = React.useCallback(
    (view: ArtifactView) => {
      setInspOpen(true, 'artifact', view);
    },
    [setInspOpen],
  );

  const viewTrace = React.useCallback(
    (spanId: string) => {
      setInspOpen(true, 'trace');
      setOpenKeys((prev) => ({ ...prev, [`tr:${spanId}`]: true }));
    },
    [setInspOpen],
  );

  const toggleOpenKey = React.useCallback((key: string, next?: boolean) => {
    setOpenKeys((prev) => ({
      ...prev,
      [key]: next ?? !prev[key],
    }));
  }, []);

  const toggleSchema = React.useCallback((schemaId: string) => {
    setOpenSchemas((prev) => ({ ...prev, [schemaId]: !prev[schemaId] }));
  }, []);

  const focusComposer = React.useCallback(() => {
    window.setTimeout(() => taRef.current?.focus(), 0);
  }, []);

  const addChip = React.useCallback(
    (kind: ContextRef['kind'], label: string) => {
      setChips((prev) =>
        prev.some((c) => c.label === label) ? prev : [...prev, { kind, label }],
      );
      focusComposer();
    },
    [focusComposer],
  );

  const removeChip = React.useCallback((chip: ContextRef) => {
    setChips((prev) => prev.filter((c) => c.label !== chip.label));
  }, []);

  const threadKey = React.useMemo(() => {
    if (threads[activeConvId]) return activeConvId;
    return activeConvId === 'new' ? null : 'c1';
  }, [threads, activeConvId]);

  const turns: Turn[] = React.useMemo(
    () => (threadKey ? (threads[threadKey] ?? []) : []),
    [threads, threadKey],
  );

  const startRunRef = React.useRef<(text: string, ctx: ContextRef[]) => void>(() => {});

  const startRun = React.useCallback(
    (text: string, ctx: ContextRef[]) => {
      const currentActive = activeConvRef.current;
      const existingKey = threadsRef.current[currentActive]
        ? currentActive
        : currentActive === 'new'
          ? null
          : 'c1';
      const targetKey = existingKey || `n${Date.now()}`;
      const isNew = !threadsRef.current[targetKey];
      const stamp = Date.now();
      const userTurnId = `u${stamp}`;
      const agentTurnId = `a${stamp}`;

      const userTurn: Turn = {
        id: userTurnId,
        role: 'user',
        time: formatNow(),
        text,
        context: ctx,
      };
      const agentTurn: AgentTurn = {
        id: agentTurnId,
        role: 'agent',
        time: formatNow(),
        thinking: { text: '', live: true },
        tools: [],
        blocks: [],
        streaming: true,
      };

      if (isNew) {
        setActiveConvId(targetKey);
        setCustomConvs((prev) => [
          {
            id: targetKey,
            title: text.length > 44 ? `${text.slice(0, 42)}…` : text,
            meta: 'Finance FY26',
          },
          ...prev,
        ]);
      }

      setThreads((prev) => ({
        ...prev,
        [targetKey]: [...(prev[targetKey] || []), userTurn, agentTurn],
      }));
      setRunning(true);
      setRunConvId(targetKey);
      runningRef.current = true;
      runConvRef.current = targetKey;

      // Cancel any previous run and bind a fresh AbortController + monotonic run ID
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      const runId = ++runIdRef.current;

      const updateAgentTurn = (updater: (turn: AgentTurn) => AgentTurn) => {
        setThreads((prev) => {
          const list = prev[targetKey];
          if (!list) return prev;
          return {
            ...prev,
            [targetKey]: list.map((t) =>
              t.id === agentTurnId && t.role === 'agent' ? updater(t) : t,
            ),
          };
        });
      };

      void (async () => {
        try {
          for await (const event of runtime.runTurn({
            conversationId: targetKey,
            prompt: text,
            context: ctx,
            signal: controller.signal,
          })) {
            if (runIdRef.current !== runId || controller.signal.aborted) return;

            switch (event.type) {
              case 'thinking_delta':
                updateAgentTurn((t) => ({
                  ...t,
                  thinking: { ...t.thinking, text: event.text },
                }));
                break;
              case 'thinking_done':
                updateAgentTurn((t) => ({
                  ...t,
                  thinking: { ...t.thinking, live: false, duration: event.duration },
                }));
                break;
              case 'tool_start':
                updateAgentTurn((t) => ({
                  ...t,
                  tools: [...t.tools, event.tool],
                }));
                break;
              case 'tool_done':
                updateAgentTurn((t) => ({
                  ...t,
                  tools: t.tools.map((tool) =>
                    tool.id === event.toolId ? { ...tool, status: 'done' } : tool,
                  ),
                }));
                if (event.artifactVersion != null) {
                  setDashVersion(event.artifactVersion);
                }
                break;
              case 'block_start':
                updateAgentTurn((t) => ({
                  ...t,
                  blocks: [...t.blocks, event.block],
                }));
                break;
              case 'block_update':
                updateAgentTurn((t) => ({
                  ...t,
                  blocks: t.blocks.map((blk, idx) =>
                    idx === event.blockIndex ? event.block : blk,
                  ),
                }));
                break;
              case 'done':
                updateAgentTurn((t) => ({
                  ...t,
                  streaming: false,
                  done: true,
                  meta: event.meta,
                  followups: event.followups,
                }));
                break;
            }
          }

          if (runIdRef.current !== runId || controller.signal.aborted) return;

          setRunning(false);
          setRunConvId(null);
          runningRef.current = false;
          runConvRef.current = null;
          abortRef.current = null;

          // Only auto-drain the next queued message when a run completes naturally (not on Stop).
          const pending = queueRef.current;
          if (pending.length > 0) {
            const nextItem = pending[0];
            if (nextItem) {
              setQueue((prev) => prev.filter((item) => item.id !== nextItem.id));
              queueTimerRef.current = window.setTimeout(() => {
                startRunRef.current(nextItem.text, nextItem.context);
              }, 250);
            }
          }
        } catch (err) {
          if (err instanceof DOMException && err.name === 'AbortError') return;
          if (runIdRef.current !== runId) return;
          setRunning(false);
          setRunConvId(null);
          runningRef.current = false;
          runConvRef.current = null;
        }
      })();
    },
    [runtime],
  );

  startRunRef.current = startRun;

  const submitPrompt = React.useCallback(
    (text: string, ctx: ContextRef[] = []) => {
      const trimmed = text.trim();
      if (!trimmed) return;
      if (runningRef.current) {
        const nextItem: QueueItem = {
          id: `q${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          text: trimmed,
          context: ctx,
        };
        setQueue((prev) => [...prev, nextItem]);
      } else {
        startRun(trimmed, ctx);
      }
    },
    [startRun],
  );

  const sendDraft = React.useCallback(() => {
    const trimmed = draft.trim();
    if (!trimmed) return;
    const currentChips = chips;
    setDraft('');
    setChips([]);
    setPopMode(null);
    setActiveMenuIndex(0);
    if (taRef.current) taRef.current.style.height = '';
    submitPrompt(trimmed, currentChips);
  }, [draft, chips, submitPrompt]);

  const stopRun = React.useCallback(() => {
    runIdRef.current++;
    abortRef.current?.abort();
    abortRef.current = null;
    if (queueTimerRef.current != null) {
      window.clearTimeout(queueTimerRef.current);
      queueTimerRef.current = null;
    }

    const activeKey = runConvRef.current;
    setRunning(false);
    setRunConvId(null);
    runningRef.current = false;
    runConvRef.current = null;

    if (!activeKey) return;
    setThreads((prev) => {
      const list = prev[activeKey];
      if (!list) return prev;
      return {
        ...prev,
        [activeKey]: list.map((t) => {
          if (t.role !== 'agent' || !t.streaming) return t;
          return {
            ...t,
            streaming: false,
            stopped: true,
            thinking: {
              ...t.thinking,
              live: false,
              duration: t.thinking.duration || '1s',
            },
            tools: t.tools.map((tool) =>
              tool.status === 'running' ? { ...tool, status: 'cancelled' } : tool,
            ),
          };
        }),
      };
    });
  }, []);

  const removeQueued = React.useCallback((index: number) => {
    setQueue((prev) => prev.filter((_, idx) => idx !== index));
  }, []);

  const runQueued = React.useCallback(
    (index: number) => {
      if (runningRef.current) return;
      const item = queueRef.current[index];
      if (!item) return;
      setQueue((prev) => prev.filter((_, idx) => idx !== index));
      startRun(item.text, item.context);
    },
    [startRun],
  );

  const handleDraftChange = React.useCallback((val: string) => {
    setDraft(val);
    let nextPop: PopoverMode = null;
    if (/^\/[\w-]*$/.test(val)) nextPop = 'slash';
    else if (/(^|\s)@[\w.-]*$/.test(val)) nextPop = 'mention';
    setPopMode(nextPop);
    setActiveMenuIndex(0);
  }, []);

  const menuItems: PopoverMenuItem[] = React.useMemo(() => {
    if (popMode === 'slash') {
      const query = draft.slice(1).toLowerCase();
      return SLASH_COMMANDS.filter((c) => c.name.slice(1).startsWith(query)).map((c) => ({
        name: c.name,
        desc: c.desc,
        icon: c.icon,
        hint: '',
        onSelect: () => {
          setDraft(`${c.name} `);
          setPopMode(null);
          setActiveMenuIndex(0);
          focusComposer();
        },
      }));
    }

    if (popMode === 'mention') {
      const match = draft.match(/@([\w.-]*)$/);
      const query = (match?.[1] ?? '').toLowerCase();
      return SOURCES.filter((s) => s.label.toLowerCase().includes(query)).map((s) => ({
        name: s.label,
        desc: s.desc,
        icon: KIND_ICON[s.kind],
        hint: chips.some((c) => c.label === s.label) ? 'Added' : '',
        onSelect: () => {
          setDraft((prev) => prev.replace(/@[\w.-]*$/, ''));
          setPopMode(null);
          setActiveMenuIndex(0);
          addChip(s.kind, s.label);
        },
      }));
    }

    return [];
  }, [popMode, draft, chips, focusComposer, addChip]);

  const handleComposerKeyDown = React.useCallback(
    (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
      if (popMode) {
        if (e.key === 'Escape') {
          e.preventDefault();
          setPopMode(null);
          setActiveMenuIndex(0);
          return;
        }
        if (e.key === 'ArrowDown' && menuItems.length > 0) {
          e.preventDefault();
          setActiveMenuIndex((prev) => (prev + 1) % menuItems.length);
          return;
        }
        if (e.key === 'ArrowUp' && menuItems.length > 0) {
          e.preventDefault();
          setActiveMenuIndex((prev) => (prev - 1 + menuItems.length) % menuItems.length);
          return;
        }
        if (e.key === 'Enter' && !e.shiftKey) {
          e.preventDefault();
          const picked = menuItems[activeMenuIndex] ?? menuItems[0];
          if (picked) {
            picked.onSelect();
          } else {
            sendDraft();
          }
          return;
        }
      }
    },
    [popMode, menuItems, activeMenuIndex, sendDraft],
  );

  const openMentionMenu = React.useCallback(() => {
    setDraft((prev) => `${prev}${prev && !/\s$/.test(prev) ? ' @' : '@'}`);
    setPopMode('mention');
    setActiveMenuIndex(0);
    focusComposer();
  }, [focusComposer]);

  const openSlashMenu = React.useCallback(() => {
    setDraft('/');
    setPopMode('slash');
    setActiveMenuIndex(0);
    focusComposer();
  }, [focusComposer]);

  const attachSampleFile = React.useCallback(() => {
    addChip('file', 'targets_fy26.csv');
  }, [addChip]);

  const startNewChat = React.useCallback(() => {
    setActiveConvId('new');
    setPopMode(null);
    setActiveMenuIndex(0);
    focusComposer();
  }, [focusComposer]);

  // Global ⌘ N shortcut for starting a new analysis
  React.useEffect(() => {
    const onWindowKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey && !e.ctrlKey && !e.altKey && e.key.toLowerCase() === 'n') {
        e.preventDefault();
        startNewChat();
      }
    };
    window.addEventListener('keydown', onWindowKeyDown);
    return () => window.removeEventListener('keydown', onWindowKeyDown);
  }, [startNewChat]);

  const selectConversation = React.useCallback((id: string) => {
    setActiveConvId(id);
    setPopMode(null);
    setActiveMenuIndex(0);
  }, []);

  const copyTurn = React.useCallback((turn: AgentTurn) => {
    const text = serializeTurnText(turn);
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(text).catch(() => {});
    }
    setCopiedTurnId(turn.id);
    if (copyTimerRef.current != null) window.clearTimeout(copyTimerRef.current);
    copyTimerRef.current = window.setTimeout(() => {
      setCopiedTurnId(null);
    }, 1400);
  }, []);

  const toggleFeedback = React.useCallback((turnId: string, dir: 'up' | 'down') => {
    setFeedback((prev) => ({
      ...prev,
      [turnId]: prev[turnId] === dir ? null : dir,
    }));
  }, []);

  const retryFromTurn = React.useCallback(
    (turnIndex: number) => {
      const prevTurn = turns[turnIndex - 1];
      if (prevTurn && prevTurn.role === 'user') {
        submitPrompt(prevTurn.text, prevTurn.context);
      }
    },
    [turns, submitPrompt],
  );

  const conversationSections: ConversationSection[] = React.useMemo(() => {
    const query = convSearch.trim().toLowerCase();
    return CONVERSATION_SECTIONS.map((sec) => {
      const items = sec.section === 'Today' ? [...customConvs, ...sec.items] : sec.items;
      return {
        section: sec.section,
        items: items.filter((c) => !query || c.title.toLowerCase().includes(query)),
      };
    }).filter((sec) => sec.items.length > 0);
  }, [customConvs, convSearch]);

  const currentConversation = React.useMemo(() => {
    const all = CONVERSATION_SECTIONS.flatMap((sec) =>
      sec.section === 'Today' ? [...customConvs, ...sec.items] : sec.items,
    );
    return all.find((c) => c.id === activeConvId);
  }, [customConvs, activeConvId]);

  const headerTitle =
    activeConvId === 'new'
      ? 'New analysis'
      : currentConversation?.title ?? 'EMEA Q3 revenue review';
  const headerBreadcrumbParent = currentConversation?.meta ?? 'Finance FY26';

  return {
    rootRef,
    scrollRef,
    taRef,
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
    artifactView,
    setArtifactView,
    dashVersion,
    published,
    setPublished,
    activeConvId,
    selectConversation,
    startNewChat,
    conversationSections,
    convSearch,
    setConvSearch,
    fileSearch,
    setFileSearch,
    headerTitle,
    headerBreadcrumbParent,
    turns,
    running,
    runConvId,
    draft,
    handleDraftChange,
    handleComposerKeyDown,
    sendDraft,
    submitPrompt,
    stopRun,
    chips,
    addChip,
    removeChip,
    queue,
    removeQueued,
    runQueued,
    popMode,
    setPopMode,
    menuItems,
    activeMenuIndex,
    openMentionMenu,
    openSlashMenu,
    attachSampleFile,
    openKeys,
    toggleOpenKey,
    openSchemas,
    toggleSchema,
    copiedTurnId,
    copyTurn,
    feedback,
    toggleFeedback,
    retryFromTurn,
  };
}
