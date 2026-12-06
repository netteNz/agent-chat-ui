import { HistoryPane } from './HistoryPane.tsx';
import { InspectorPane } from './InspectorPane.tsx';
import { NavRail } from './NavRail.tsx';
import type { AgentRuntime } from './runtime/adapter.ts';
import { useAgentChat } from './state/useAgentChat.ts';
import { ThreadPane } from './ThreadPane.tsx';
import type { LayoutMode } from './types.ts';

export interface AgentChatProps {
  layout?: LayoutMode;
  frameHeight?: string;
  /** Backend adapter; defaults to the HTTP runtime (tests inject a fake). */
  runtime?: AgentRuntime;
}

export function AgentChat({
  layout: controlledLayout,
  frameHeight = '100vh',
  runtime,
}: AgentChatProps) {
  const chat = useAgentChat({ layout: controlledLayout, runtime });
  const agentName = chat.agent?.name ?? 'Agent';

  const histWidth = chat.effectiveHistOpen ? '264px' : '0px';
  const gridTemplateColumns =
    chat.inspFullscreen && chat.effectiveInspOpen
      ? '56px 0px 0px minmax(0,1fr)'
      : chat.layout === 'artifact-first'
        ? `56px ${histWidth} ${chat.effectiveInspOpen ? '440px' : 'minmax(0,1fr)'} ${chat.effectiveInspOpen ? 'minmax(0,1fr)' : '0px'}`
        : `56px ${histWidth} minmax(0,1fr) ${chat.effectiveInspOpen ? (chat.layout === 'focus' ? '560px' : '480px') : '0px'}`;

  return (
    <div
      ref={chat.rootRef}
      data-layout={chat.layout}
      // Dropping files anywhere in the app uploads them (they become composer chips).
      onDragOver={(e) => e.dataTransfer?.types.includes('Files') && e.preventDefault()}
      onDrop={chat.handleDrop}
      style={{
        height: frameHeight,
        gridTemplateColumns,
        transition: 'grid-template-columns var(--dur-med) var(--ease-in-out)',
      }}
      className="w-full grid grid-rows-[minmax(0,1fr)] bg-surface-app text-fg-1 font-sans text-[13px] leading-[1.45] overflow-hidden relative"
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
          search={chat.convSearch}
          runningConvIds={chat.runningConvIds}
          agentName={agentName}
          error={chat.convError}
          onSearchChange={chat.setConvSearch}
          onSelectConv={chat.selectConversation}
          onNewChat={chat.startNewChat}
          onCollapse={() => chat.setHistOpen(false)}
        />
      )}

      {!(chat.inspFullscreen && chat.effectiveInspOpen) && (
        <ThreadPane
          agent={chat.agent}
          agentError={chat.agentError}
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
          threadLoading={chat.threadLoading}
          threadError={chat.threadError}
          scrollRef={chat.scrollRef}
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
        />
      )}

      {chat.effectiveInspOpen && (
        <InspectorPane
          tab={chat.tab}
          onTabChange={chat.setTab}
          agentName={agentName}
          artifactTurn={chat.artifactTurn}
          traceTurn={chat.traceTurn}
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
