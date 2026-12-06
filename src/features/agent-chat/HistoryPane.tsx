import { Button } from '../../components/core/Button.tsx';
import { Icon } from '../../components/core/Icon.tsx';
import { IconButton } from '../../components/core/IconButton.tsx';
import { SearchInput } from '../../components/core/SearchInput.tsx';
import {
  ConversationItem,
  SectionLabel,
} from '../../components/panes/ConversationItem.tsx';
import { PaneHeader } from '../../components/panes/PaneHeader.tsx';
import { PROJECTS } from './runtime/seedData.ts';
import type { ConversationSection } from './types.ts';

export interface HistoryPaneProps {
  activeConvId: string;
  sections: ConversationSection[];
  search: string;
  running: boolean;
  runConvId: string | null;
  onSearchChange: (q: string) => void;
  onSelectConv: (id: string) => void;
  onNewChat: () => void;
  onCollapse: () => void;
}

export function HistoryPane({
  activeConvId,
  sections,
  search,
  running,
  runConvId,
  onSearchChange,
  onSelectConv,
  onNewChat,
  onCollapse,
}: HistoryPaneProps) {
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
          className="flex items-center gap-[6px] bg-transparent border-0 py-1 px-0 text-fg-1 font-sans text-[14px] font-bold cursor-pointer min-w-0"
        >
          <span className="truncate">Northwind Finance</span>
          <Icon name="chevrons-up-down" size={14} color="var(--text-label)" />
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
            <span className="flex-1">New analysis</span>
            <span className="font-mono text-[11px] text-text-faint font-normal">
              ⌘ N
            </span>
          </span>
        </Button>
        <SearchInput
          value={search}
          onChange={onSearchChange}
          placeholder="Search chats"
        />
      </div>

      <div className="flex-1 min-h-0 overflow-auto px-2 pt-1 pb-4">
        <SectionLabel>Projects</SectionLabel>
        {PROJECTS.map((p) => (
          <ConversationItem
            key={p.name}
            title={p.name}
            count={p.count}
            icon="folder"
          />
        ))}

        {sections.map((sec) => (
          <div key={sec.section}>
            <SectionLabel>{sec.section}</SectionLabel>
            {sec.items.map((item) => (
              <ConversationItem
                key={item.id}
                title={item.title}
                active={item.id === activeConvId}
                running={running && runConvId === item.id}
                onClick={() => onSelectConv(item.id)}
              />
            ))}
          </div>
        ))}

        {sections.length === 0 && (
          <div className="px-2 py-4 text-text-label text-[13px]">
            No chats match “{search}”.
          </div>
        )}
      </div>

      <div className="flex-none flex items-center gap-[10px] py-[10px] pr-3 pl-4 border-t-2 border-rule-strong">
        <div className="w-[30px] h-[30px] rounded-full bg-border text-fg-1 flex items-center justify-center text-[11px] font-bold flex-none">
          MR
        </div>
        <div className="flex-1 min-w-0 flex flex-col">
          <span className="text-[13px] font-semibold text-fg-1 truncate">
            Maya Reyes
          </span>
          <span className="text-[11.5px] text-text-label">FP&amp;A · Admin</span>
        </div>
        <IconButton icon="ellipsis" label="Account" size={30} />
      </div>
    </aside>
  );
}
