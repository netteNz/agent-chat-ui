import React from 'react';
import { Button } from '../../components/core/Button.tsx';
import { Icon } from '../../components/core/Icon.tsx';
import { IconButton } from '../../components/core/IconButton.tsx';
import { SearchInput } from '../../components/core/SearchInput.tsx';
import {
  ConversationItem,
  SectionLabel,
} from '../../components/panes/ConversationItem.tsx';
import { PaneHeader } from '../../components/panes/PaneHeader.tsx';
import type { ModelOption } from './runtime/api.ts';
import type { ConversationSection } from './types.ts';

export interface HistoryPaneProps {
  activeConvId: string;
  sections: ConversationSection[];
  models?: ModelOption[];
  search: string;
  runningConvIds: string[];
  agentName: string;
  error: string | null;
  onSearchChange: (q: string) => void;
  onSelectConv: (id: string) => void;
  onNewChat: () => void;
  onCollapse: () => void;
  onRetry: () => void;
}

/** Shortcut hint for the platform: Cmd+N on Apple devices, Ctrl+N elsewhere. */
const NEW_CHAT_KEY =
  typeof navigator !== 'undefined' && /mac|iphone|ipad/i.test(navigator.platform) ? '⌘N' : 'Ctrl+N';

export function HistoryPane({
  activeConvId,
  sections,
  models = [],
  search,
  runningConvIds,
  agentName,
  error,
  onSearchChange,
  onSelectConv,
  onNewChat,
  onCollapse,
  onRetry,
}: HistoryPaneProps) {
  const modelLabels = React.useMemo(
    () => new Map(models.map((m) => [m.id, m.label])),
    [models],
  );
  return (
    <aside
      aria-label="Conversations"
      className="col-start-2 row-start-1 flex flex-col min-w-0 min-h-0 bg-surface-pane border-r-2 border-rule-strong overflow-hidden"
    >
      <PaneHeader
        style={{ paddingLeft: 16, paddingRight: 10 }}
        actions={
          <IconButton
            icon="panel-left-close"
            label="Collapse sidebar"
            onClick={onCollapse}
          />
        }
      >
        <button
          type="button"
          className="flex items-center gap-[6px] bg-transparent border-0 py-1 px-0 text-fg-1 font-sans text-body font-bold cursor-pointer min-w-0"
        >
          <span className="truncate">{agentName}</span>
        </button>
      </PaneHeader>

      <div className="px-3 pt-3 pb-2 flex flex-col gap-2 flex-none">
        <Button
          variant="subtle"
          size="lg"
          block
          icon="square-pen"
          onClick={onNewChat}
          style={{ paddingLeft: 10, paddingRight: 10 }}
        >
          <span className="flex items-center w-full">
            <span className="flex-1">New chat</span>
            <span className="text-meta text-text-faint font-normal">{NEW_CHAT_KEY}</span>
          </span>
        </Button>
        <SearchInput
          value={search}
          onChange={onSearchChange}
          placeholder="Search chats"
        />
      </div>

      <div className="flex-1 min-h-0 overflow-auto px-2 pt-1 pb-4">
        {error && (
          <div role="alert" className="px-2 py-3 text-ui text-text-muted flex flex-col gap-1">
            <span className="flex items-center gap-2">
              <Icon name="triangle-alert" size={14} color="var(--loss)" />
              Chats didn’t load.
              <Button variant="link" size="sm" onClick={onRetry}>
                Retry
              </Button>
            </span>
            <span className="break-words text-text-label">{error}</span>
          </div>
        )}

        {sections.map((sec) => (
          <div key={sec.section}>
            <SectionLabel>{sec.section}</SectionLabel>
            {sec.items.map((item) => {
              const isLocal = item.backend === 'local' || item.id.startsWith('conv_local_');
              const subtitle =
                isLocal && item.model ? (modelLabels.get(item.model) ?? item.model) : undefined;
              return (
                <ConversationItem
                  key={item.id}
                  title={item.title}
                  subtitle={subtitle}
                  active={item.id === activeConvId}
                  running={runningConvIds.includes(item.id)}
                  onClick={() => onSelectConv(item.id)}
                />
              );
            })}
          </div>
        ))}

        {sections.length === 0 && !error && (
          <div className="px-2 py-4 text-text-label text-ui">
            {search ? `No chats match “${search}”.` : 'No conversations yet.'}
          </div>
        )}
      </div>

    </aside>
  );
}
