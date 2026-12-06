import type React from 'react';

export interface PaneHeaderProps {
  /** Left content: Breadcrumb, Tabs, workspace switcher. */
  children?: React.ReactNode;
  /** Right-aligned actions. */
  actions?: React.ReactNode;
  style?: React.CSSProperties;
}

export function PaneHeader({ children, actions, style }: PaneHeaderProps) {
  return (
    <header
      style={style}
      className="h-[var(--header-h)] flex-none flex items-center gap-2 pr-3 pl-[14px] border-b-2 border-rule-strong"
    >
      <div className="flex items-stretch self-stretch gap-2 min-w-0 flex-[0_1_auto]">
        <div className="flex items-center gap-2 min-w-0">{children}</div>
      </div>
      <div className="flex-1" />
      {actions && <div className="flex items-center gap-2">{actions}</div>}
    </header>
  );
}

export interface BreadcrumbProps {
  parent: string;
  title: string;
}

export function Breadcrumb({ parent, title }: BreadcrumbProps) {
  return (
    <div className="flex items-center gap-2 min-w-0 overflow-hidden text-[13px]">
      <span className="text-text-label whitespace-nowrap flex-none">{parent}</span>
      <span className="text-border-hover">/</span>
      <span className="text-fg-1 font-semibold text-[14px] truncate">{title}</span>
    </div>
  );
}
