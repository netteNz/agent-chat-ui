import type React from 'react';

export interface TagProps {
  /** neutral (status), accent (new), loss / gain (data semantics, e.g. churned), outline (span kind: tool, model), count (tab counters). */
  tone?: 'neutral' | 'accent' | 'outline' | 'count' | 'loss' | 'gain';
  children: React.ReactNode;
  style?: React.CSSProperties;
  className?: string;
}

const TONE_CLASSES: Record<NonNullable<TagProps['tone']>, string> = {
  neutral: 'bg-surface-active text-fg-3 text-meta px-[7px] py-[2px] rounded-tag',
  accent: 'bg-accent-tint text-accent-text-hover text-meta px-[7px] py-[2px] rounded-tag',
  loss: 'bg-loss-tint text-loss text-meta px-[7px] py-[2px] rounded-tag',
  gain: 'bg-gain-tint text-gain text-meta px-[7px] py-[2px] rounded-tag',
  outline:
    'bg-transparent text-text-muted border border-border text-meta px-[5px] py-[1px] rounded-xs',
  count: 'bg-surface-active text-fg-4 text-meta px-[5px] py-[1px] rounded-tag tabular-nums',
};

export function Tag({ tone = 'neutral', children, style, className = '' }: TagProps) {
  return (
    <span
      style={style}
      className={[
        'inline-flex items-center leading-[1.45] whitespace-nowrap',
        TONE_CLASSES[tone],
        className,
      ].filter(Boolean).join(' ')}
    >
      {children}
    </span>
  );
}
