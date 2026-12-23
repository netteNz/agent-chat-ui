import type React from 'react';
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  ArrowUpRight,
  AtSign,
  BarChart3,
  BookOpen,
  Brain,
  ChartColumn,
  Check,
  ChevronDown,
  ChevronRight,
  ChevronsUpDown,
  Cloud,
  Columns3,
  Copy,
  CornerDownRight,
  Cpu,
  Database,
  Download,
  Ellipsis,
  ExternalLink,
  FileSpreadsheet,
  FileText,
  Folder,
  LayoutDashboard,
  ListOrdered,
  ListPlus,
  ListTree,
  Loader2,
  LoaderCircle,
  Maximize2,
  MessageSquare,
  Minimize2,
  MoreHorizontal,
  PanelLeft,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRight,
  Paperclip,
  PenSquare,
  Play,
  Plus,
  RotateCcw,
  Search,
  Settings,
  Share2,
  Shield,
  ShieldAlert,
  Square,
  SquarePen,
  SquareSlash,
  Table,
  Terminal,
  ThumbsDown,
  ThumbsUp,
  TrendingDown,
  TriangleAlert,
  Upload,
  Wrench,
  X,
  type LucideIcon,
} from 'lucide-react';

export interface IconProps {
  /** Lucide icon name in kebab-case, e.g. "message-square", "loader-circle". */
  name: string;
  size?: number;
  stroke?: number;
  color?: string;
  /** Rotate continuously — use with "loader-circle" for running states. */
  spin?: boolean;
  style?: React.CSSProperties;
  className?: string;
}

/**
 * Explicit kebab-case icon registry backed by bundled lucide-react exports.
 * Avoids wildcard namespace imports for Vite tree-shaking and eliminates any CDN runtime script.
 */
const ICON_REGISTRY: Record<string, LucideIcon> = {
  'arrow-down': ArrowDown,
  'arrow-right': ArrowRight,
  'arrow-up': ArrowUp,
  'arrow-up-right': ArrowUpRight,
  'at-sign': AtSign,
  'bar-chart-3': BarChart3,
  'book-open': BookOpen,
  brain: Brain,
  'chart-column': ChartColumn,
  check: Check,
  'chevron-down': ChevronDown,
  'chevron-right': ChevronRight,
  'chevrons-up-down': ChevronsUpDown,
  cloud: Cloud,
  'columns-3': Columns3,
  copy: Copy,
  'corner-down-right': CornerDownRight,
  cpu: Cpu,
  database: Database,
  download: Download,
  ellipsis: Ellipsis,
  'external-link': ExternalLink,
  'file-spreadsheet': FileSpreadsheet,
  'file-text': FileText,
  folder: Folder,
  'layout-dashboard': LayoutDashboard,
  'list-ordered': ListOrdered,
  'list-plus': ListPlus,
  'list-tree': ListTree,
  'loader-2': Loader2,
  'loader-circle': LoaderCircle,
  'maximize-2': Maximize2,
  'message-square': MessageSquare,
  'minimize-2': Minimize2,
  'more-horizontal': MoreHorizontal,
  'panel-left': PanelLeft,
  'panel-left-close': PanelLeftClose,
  'panel-left-open': PanelLeftOpen,
  'panel-right': PanelRight,
  paperclip: Paperclip,
  'pen-square': PenSquare,
  play: Play,
  plus: Plus,
  'rotate-ccw': RotateCcw,
  search: Search,
  settings: Settings,
  'share-2': Share2,
  shield: Shield,
  'shield-alert': ShieldAlert,
  square: Square,
  'square-pen': SquarePen,
  'square-slash': SquareSlash,
  table: Table,
  terminal: Terminal,
  'thumbs-down': ThumbsDown,
  'thumbs-up': ThumbsUp,
  'trending-down': TrendingDown,
  'triangle-alert': TriangleAlert,
  upload: Upload,
  wrench: Wrench,
  x: X,
};

export function Icon({
  name,
  size = 16,
  stroke = 1.75,
  color,
  spin = false,
  style,
  className = '',
}: IconProps) {
  const IconComponent = ICON_REGISTRY[name];
  return (
    <span
      aria-hidden="true"
      className={[
        'inline-flex flex-none items-center justify-center',
        spin ? 'animate-ds-spin' : '',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
      style={{
        width: size,
        height: size,
        color,
        ...style,
      }}
    >
      {IconComponent ? (
        <IconComponent
          size={size}
          strokeWidth={stroke}
          style={{ display: 'block' }}
        />
      ) : null}
    </span>
  );
}
