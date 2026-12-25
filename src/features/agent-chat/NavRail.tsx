import { BrandMark } from '../../components/core/BrandMark.tsx';
import { IconButton } from '../../components/core/IconButton.tsx';
import type { InspectorTab } from './types.ts';

export interface NavRailProps {
  agentName: string;
  histOpen: boolean;
  inspOpen: boolean;
  activeTab: InspectorTab;
  onToggleHist: () => void;
  onOpenTab: (tab: InspectorTab) => void;
  /** The backend runs benchmarks (local deploys only); otherwise the entry isn't rendered. */
  benchmarksAvailable?: boolean;
  benchmarksActive?: boolean;
  onToggleBenchmarks?: () => void;
}

export function NavRail({
  agentName,
  histOpen,
  inspOpen,
  activeTab,
  onToggleHist,
  onOpenTab,
  benchmarksAvailable = false,
  benchmarksActive = false,
  onToggleBenchmarks,
}: NavRailProps) {
  return (
    <nav
      aria-label="Primary navigation"
      className="col-start-1 row-start-1 flex flex-col items-center gap-1 pt-[14px] pb-3 bg-surface-rail border-r-2 border-rule-strong min-h-0"
    >
      <div className="mb-4">
        <BrandMark label={agentName} />
      </div>
      <IconButton
        icon="message-square"
        label="Chats"
        size={40}
        active={histOpen}
        onClick={onToggleHist}
      />
      <IconButton
        icon="layout-dashboard"
        label="Artifact"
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
        label="Files"
        size={40}
        active={inspOpen && activeTab === 'files'}
        onClick={() => onOpenTab('files')}
      />
      {benchmarksAvailable && (
        <IconButton
          icon="bar-chart-3"
          label="Benchmarks"
          size={40}
          active={benchmarksActive}
          onClick={onToggleBenchmarks}
        />
      )}
    </nav>
  );
}
