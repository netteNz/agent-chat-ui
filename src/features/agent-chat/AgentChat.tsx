import React from 'react';
import { PaneResizer } from '../../components/panes/PaneResizer.tsx';
import { BenchmarksBoundary } from '../benchmarks/BenchmarksBoundary.tsx';
import { probeBenchmarks } from '../benchmarks/api.ts';
import { HistoryPane } from './HistoryPane.tsx';
import { InspectorPane } from './InspectorPane.tsx';
import { NavRail } from './NavRail.tsx';
import type { AgentRuntime } from './runtime/adapter.ts';
import { useAgentChat } from './state/useAgentChat.ts';
import { ThreadPane } from './ThreadPane.tsx';
import type { InspectorTab, LayoutMode, LegacyLayoutMode } from './types.ts';
import { usePaneSizes } from './usePaneSizes.ts';

// Its own chunk: deployments without benchmarks never download it.
const BenchmarksPane = React.lazy(() =>
  import('../benchmarks/BenchmarksPane.tsx').then((m) => ({ default: m.BenchmarksPane })),
);

export interface AgentChatProps {
  /** Legacy names (chat-first, artifact-first, focus) are still accepted. */
  layout?: LayoutMode | LegacyLayoutMode;
  frameHeight?: string;
  /** Backend adapter; defaults to the HTTP runtime (tests inject a fake). */
  runtime?: AgentRuntime;
}

export function AgentChat({
  layout: controlledLayout,
  // dvh tracks the visible viewport on mobile browsers; plain vh includes the collapsing URL bar.
  frameHeight = '100dvh',
  runtime,
}: AgentChatProps) {
  const [activeView, setActiveView] = React.useState<'chat' | 'benchmarks'>('chat');
  const inBenchmarks = activeView === 'benchmarks';
  const chat = useAgentChat({ layout: controlledLayout, runtime, threadHidden: inBenchmarks });
  const agentName = chat.agent?.name ?? 'Agent';

  const [benchmarksAvailable, setBenchmarksAvailable] = React.useState(false);
  // Mounted on first visit and then kept (hidden), so its selections and last run survive.
  const [benchmarksOpened, setBenchmarksOpened] = React.useState(false);
  // Switching views must not animate the columns: the thread would still be reflowing after its
  // scroll position was restored. Turns back on only after the chat view has been committed.
  const [gridAnimates, setGridAnimates] = React.useState(true);
  React.useEffect(() => setGridAnimates(!inBenchmarks), [inBenchmarks]);
  React.useEffect(() => {
    let live = true;
    void probeBenchmarks().then((available) => live && setBenchmarksAvailable(available));
    return () => {
      live = false;
    };
  }, []);

  // The inspector belongs to a conversation, so the Benchmarks view takes its space.
  const inspVisible = chat.effectiveInspOpen && !inBenchmarks;
  const inspFullscreen = chat.inspFullscreen && inspVisible;
  // Compact (<900px): the inspector floats over the thread as a sheet instead of taking a column.
  const sheet = chat.compact && inspVisible;
  const { setInspOpen, setInspFullscreen } = chat;

  /** Leave Benchmarks for the thread; a fullscreen inspector would cover it. */
  const showThread = React.useCallback(() => {
    setActiveView('chat');
    setInspFullscreen(false);
  }, [setInspFullscreen]);
  const toggleBenchmarks = () => {
    if (!inBenchmarks) chat.prepareThreadHide();
    setBenchmarksOpened(true);
    setActiveView(inBenchmarks ? 'chat' : 'benchmarks');
  };
  const openTab = (tab: InspectorTab) => {
    setActiveView('chat');
    // From Benchmarks the panel is out of sight: show it, rather than toggling an open tab shut.
    if (inBenchmarks && chat.effectiveInspOpen && chat.tab === tab) return;
    chat.openInspectorTab(tab);
  };

  // useAgentChat starts the new chat on Ctrl/Cmd+N; this only brings the thread into view.
  React.useEffect(() => {
    if (!inBenchmarks) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'n') {
        showThread();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [inBenchmarks, showThread]);

  // Tab title follows the agent; index.html carries the static fallback.
  React.useEffect(() => {
    document.title = chat.agent?.name ?? 'Agent Chat';
  }, [chat.agent?.name]);
  const closeInspector = () => setInspOpen(false);
  // A fullscreen inspector replaces the thread, also while Benchmarks is in front of both.
  const threadCovered = chat.inspFullscreen && chat.effectiveInspOpen && !chat.compact;
  React.useEffect(() => {
    if (!sheet) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setInspOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [sheet, setInspOpen]);

  // Benchmarks takes the thread's column and all the space beside it, whatever the chat layout.
  const artifactLayout = chat.layout === 'artifact' && !inBenchmarks;
  const panes = usePaneSizes({
    rootRef: chat.rootRef,
    histOpen: chat.effectiveHistOpen,
    artifact: artifactLayout,
    enabled: !chat.compact,
  });
  const historyVisible = chat.effectiveHistOpen && !(chat.inspFullscreen && !inBenchmarks);

  const histWidth = chat.effectiveHistOpen ? 'var(--history-w)' : '0px';
  const gridTemplateColumns = sheet || inBenchmarks
    ? `var(--rail-w) ${histWidth} minmax(0,1fr) 0px`
    : inspFullscreen
      ? 'var(--rail-w) 0px 0px minmax(0,1fr)'
      : chat.layout === 'artifact'
        ? `var(--rail-w) ${histWidth} var(--thread-w-narrow) minmax(0,1fr)`
        : `var(--rail-w) ${histWidth} minmax(0,1fr) ${chat.layout === 'split' ? 'var(--inspector-w)' : '0px'}`;

  return (
    <div
      ref={chat.rootRef}
      data-layout={chat.layout}
      // Dropping files anywhere in the app uploads them (they become composer chips).
      onDragOver={(e) => e.dataTransfer?.types.includes('Files') && e.preventDefault()}
      // Not from Benchmarks, where the composer is out of sight.
      onDrop={inBenchmarks ? (e) => e.preventDefault() : chat.handleDrop}
      style={{
        ...panes.style,
        height: frameHeight,
        gridTemplateColumns,
        transition:
          gridAnimates && !inBenchmarks
            ? 'grid-template-columns var(--dur-med) var(--ease-in-out)'
            : 'none',
      }}
      className="w-full grid grid-rows-[minmax(0,1fr)] bg-surface-app text-fg-1 font-sans text-ui leading-[1.45] overflow-hidden relative"
    >
      <input
        ref={chat.fileInputRef}
        type="file"
        multiple
        hidden
        aria-label="Upload files"
        onChange={chat.handleFileInput}
      />
      <NavRail
        agentName={agentName}
        histOpen={chat.effectiveHistOpen}
        inspOpen={inspVisible}
        activeTab={chat.tab}
        onToggleHist={() => chat.setHistOpen(!chat.effectiveHistOpen)}
        onOpenTab={openTab}
        benchmarksAvailable={benchmarksAvailable}
        benchmarksActive={inBenchmarks}
        onToggleBenchmarks={toggleBenchmarks}
      />

      {historyVisible && (
        <HistoryPane
          activeConvId={chat.activeConvId ?? ''}
          sections={chat.conversationSections}
          models={chat.models}
          search={chat.convSearch}
          runningConvIds={chat.runningConvIds}
          agentName={agentName}
          error={chat.convError}
          onSearchChange={chat.setConvSearch}
          onSelectConv={(id) => {
            if (inBenchmarks) showThread();
            chat.selectConversation(id);
          }}
          onNewChat={() => {
            if (inBenchmarks) showThread();
            chat.startNewChat();
          }}
          onCollapse={() => chat.setHistOpen(false)}
          onRetry={() => void chat.refreshConversations()}
        />
      )}

      {benchmarksOpened && (
        <BenchmarksBoundary active={inBenchmarks}>
          <React.Suspense fallback={null}>
            <BenchmarksPane active={inBenchmarks} />
          </React.Suspense>
        </BenchmarksBoundary>
      )}

      {/* Hidden, not unmounted, behind Benchmarks: the reader's place in the thread survives. */}
      {!threadCovered && (
        <ThreadPane
          hidden={inBenchmarks}
          agent={chat.agent}
          agentError={chat.agentError}
          models={chat.models}
          modelsEmpty={chat.modelsEmpty}
          modelsError={chat.modelsError}
          noModels={chat.noModels}
          onRetryModels={() => void chat.refreshModels()}
          selectedModel={chat.selectedModel}
          onSelectModel={chat.selectModel}
          vaultTools={chat.vaultTools}
          onToggleVaultTools={chat.toggleVaultTools}
          activeModelOption={chat.activeModelOption}
          canAttachFiles={chat.canAttachFiles}
          layout={chat.layout}
          onLayoutChange={chat.setLayoutMode}
          histOpen={chat.effectiveHistOpen}
          inspOpen={chat.effectiveInspOpen}
          onShowHist={() => chat.setHistOpen(true)}
          onToggleInsp={() => chat.setInspOpen(!chat.effectiveInspOpen)}
          breadcrumbParent={chat.headerBreadcrumbParent}
          title={chat.headerTitle}
          running={chat.running}
          turns={chat.turns}
          threadKey={chat.activeConvId}
          threadLoading={chat.threadLoading}
          threadError={chat.threadError}
          scrollRef={chat.scrollRef}
          onScroll={chat.handleThreadScroll}
          atBottom={chat.atBottom}
          onJumpToLatest={chat.jumpToLatest}
          onThreadMount={chat.restoreThreadScroll}
          compact={chat.compact}
          taRef={chat.taRef}
          draft={chat.draft}
          onDraftChange={chat.handleDraftChange}
          onComposerKeyDown={chat.handleComposerKeyDown}
          onSend={chat.sendDraft}
          onStop={() => void chat.stopRun()}
          chips={chat.chips}
          onRemoveChip={chat.removeChip}
          uploading={chat.uploading}
          uploadError={chat.uploadError}
          queue={chat.queue}
          onRemoveQueued={chat.removeQueued}
          onRunQueued={chat.runQueued}
          popMode={chat.popMode}
          onClosePop={() => chat.setPopMode(null)}
          menuItems={chat.menuItems}
          activeMenuIndex={chat.activeMenuIndex}
          onAttach={chat.openFilePicker}
          onMention={chat.openMentionMenu}
          openKeys={chat.openKeys}
          onToggleOpenKey={chat.toggleOpenKey}
          onOpenArtifact={chat.openArtifact}
          onOpenTrace={chat.viewTrace}
          onApprove={(turnId, id, ok) => void chat.resolveApproval(turnId, id, ok)}
          copiedTurnId={chat.copiedTurnId}
          onCopyTurn={chat.copyTurn}
          feedback={chat.feedback}
          onToggleFeedback={chat.toggleFeedback}
          onRetryTurn={chat.retryFromTurn}
          onStarter={chat.fillDraft}
        />
      )}

      {!chat.compact && historyVisible && (
        <PaneResizer
          label="Resize conversations"
          className="col-start-3 justify-self-start -ml-0.5"
          {...panes.resizerProps('history')}
        />
      )}
      {!chat.compact && inspVisible && !inspFullscreen && (
        // Artifact layout fixes the thread's width instead, so the same handle resizes that.
        <PaneResizer
          key={artifactLayout ? 'thread' : 'inspector'}
          label={artifactLayout ? 'Resize thread' : 'Resize inspector'}
          className="col-start-4 justify-self-start"
          {...panes.resizerProps(artifactLayout ? 'thread' : 'inspector')}
        />
      )}

      {sheet && (
        // Scrim: click to dismiss. Not focusable; Esc (above) is the keyboard path.
        <div
          aria-hidden="true"
          onClick={closeInspector}
          className="absolute inset-0 z-20 bg-black/50"
        />
      )}

      {inspVisible && (
        <InspectorPane
          overlay={sheet}
          tab={chat.tab}
          onTabChange={chat.setTab}
          artifactTurn={chat.artifactTurn}
          traceTurn={chat.traceTurn}
          activeModelLabel={chat.activeModelOption?.label ?? null}
          canAttachFiles={chat.canAttachFiles}
          noModels={chat.noModels}
          fullscreen={chat.inspFullscreen}
          onToggleFullscreen={() => chat.setInspFullscreen((f) => !f)}
          onClose={() => chat.setInspOpen(false)}
          openKeys={chat.openKeys}
          onToggleOpenKey={chat.toggleOpenKey}
          fileSearch={chat.fileSearch}
          onFileSearchChange={chat.setFileSearch}
          files={chat.conversationFiles}
          chipLabels={chat.chips.map((c) => c.label)}
          onAddFile={chat.addAttachment}
          onUpload={chat.openFilePicker}
        />
      )}
    </div>
  );
}
