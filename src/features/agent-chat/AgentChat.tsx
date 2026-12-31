import React from 'react';
import { PaneResizer } from '../../components/panes/PaneResizer.tsx';
import { HistoryPane } from './HistoryPane.tsx';
import { InspectorPane } from './InspectorPane.tsx';
import { NavRail } from './NavRail.tsx';
import type { AgentRuntime } from './runtime/adapter.ts';
import { useAgentChat } from './state/useAgentChat.ts';
import { ThreadPane } from './ThreadPane.tsx';
import type { LayoutMode, LegacyLayoutMode } from './types.ts';
import { usePaneSizes } from './usePaneSizes.ts';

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
  const chat = useAgentChat({ layout: controlledLayout, runtime });
  const agentName = chat.agent?.name ?? 'Agent';

  // Compact (<900px): the inspector floats over the thread as a sheet instead of taking a column.
  const sheet = chat.compact && chat.effectiveInspOpen;
  const { setInspOpen } = chat;

  // Tab title follows the agent; index.html carries the static fallback.
  React.useEffect(() => {
    document.title = chat.agent?.name ?? 'Agent Chat';
  }, [chat.agent?.name]);
  const closeInspector = () => setInspOpen(false);
  React.useEffect(() => {
    if (!sheet) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setInspOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [sheet, setInspOpen]);

  const artifactLayout = chat.layout === 'artifact';
  const panes = usePaneSizes({
    rootRef: chat.rootRef,
    histOpen: chat.effectiveHistOpen,
    artifact: artifactLayout,
    enabled: !chat.compact,
  });
  const inspFull = chat.inspFullscreen && chat.effectiveInspOpen;

  const histWidth = chat.effectiveHistOpen ? 'var(--history-w)' : '0px';
  const gridTemplateColumns = sheet
    ? `var(--rail-w) ${histWidth} minmax(0,1fr) 0px`
    : chat.inspFullscreen && chat.effectiveInspOpen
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
      onDrop={chat.handleDrop}
      style={{
        ...panes.style,
        height: frameHeight,
        gridTemplateColumns,
        transition: 'grid-template-columns var(--dur-med) var(--ease-in-out)',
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
        inspOpen={chat.effectiveInspOpen}
        activeTab={chat.tab}
        onToggleHist={() => chat.setHistOpen(!chat.effectiveHistOpen)}
        onOpenTab={chat.openInspectorTab}
      />

      {chat.effectiveHistOpen && !chat.inspFullscreen && (
        <HistoryPane
          activeConvId={chat.activeConvId ?? ''}
          sections={chat.conversationSections}
          models={chat.models}
          search={chat.convSearch}
          runningConvIds={chat.runningConvIds}
          agentName={agentName}
          error={chat.convError}
          onSearchChange={chat.setConvSearch}
          onSelectConv={chat.selectConversation}
          onNewChat={chat.startNewChat}
          onCollapse={() => chat.setHistOpen(false)}
          onRetry={() => void chat.refreshConversations()}
        />
      )}

      {!(chat.inspFullscreen && chat.effectiveInspOpen && !sheet) && (
        <ThreadPane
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

      {!chat.compact && chat.effectiveHistOpen && !inspFull && (
        <PaneResizer
          label="Resize conversations"
          className="col-start-3 justify-self-start -ml-0.5"
          {...panes.resizerProps('history')}
        />
      )}
      {!chat.compact && chat.effectiveInspOpen && !inspFull && (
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

      {chat.effectiveInspOpen && (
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
