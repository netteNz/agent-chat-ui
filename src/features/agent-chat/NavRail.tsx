import { IconButton } from '../../components/core/IconButton.tsx';
import type { InspectorTab } from './types.ts';

export interface NavRailProps {
  histOpen: boolean;
  inspOpen: boolean;
  activeTab: InspectorTab;
  onToggleHist: () => void;
  onOpenTab: (tab: InspectorTab) => void;
}

export function NavRail({
  histOpen,
  inspOpen,
  activeTab,
  onToggleHist,
  onOpenTab,
}: NavRailProps) {
  return (
    <nav
      aria-label="Primary navigation"
      className="col-start-1 row-start-1 flex flex-col items-center gap-1 pt-[14px] pb-3 bg-surface-rail border-r-2 border-rule-strong min-h-0"
    >
      <div
        title="Workspace"
        className="w-6 h-6 rounded-[7px] bg-accent mb-4 flex-none"
      />
      <IconButton
        icon="message-square"
        label="Chats"
        size={40}
        active={histOpen}
        onClick={onToggleHist}
      />
      <IconButton
        icon="layout-dashboard"
        label="Artifacts"
        size={40}
        active={inspOpen && activeTab === 'artifact'}
        onClick={() => onOpenTab('artifact')}
      />
      <IconButton
        icon="list-tree"
        label="Trace"
        size={40}
        active={inspOpen && activeTab === 'trace'}
        onClick={() => onOpenTab('trace')}
      />
      <IconButton
        icon="database"
        label="Data & files"
        size={40}
        active={inspOpen && activeTab === 'files'}
        onClick={() => onOpenTab('files')}
      />
      <div className="flex-1" />
      <IconButton icon="settings" label="Settings" size={40} />
      <div
        title="Maya Reyes"
        className="w-7 h-7 rounded-full mt-[6px] bg-border text-fg-1 flex items-center justify-center text-[11px] font-bold tracking-[0.02em] flex-none"
      >
        MR
      </div>
    </nav>
  );
}
