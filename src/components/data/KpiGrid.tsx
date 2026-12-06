export interface Kpi {
  label: string;
  value: string;
  delta?: string;
  /** down → loss text, up → gain text */
  trend?: 'up' | 'down' | 'neutral';
}

export interface KpiGridProps {
  items: Kpi[];
  /** Min cell width before wrapping. */
  minCell?: number;
}

export function KpiGrid({ items, minCell = 160 }: KpiGridProps) {
  return (
    /* Gap-on-rule technique: 1px gap exposes --rule-strong background between --surface-pane cells, clipped to radius-xl. */
    <div
      style={{ gridTemplateColumns: `repeat(auto-fit, minmax(${minCell}px, 1fr))` }}
      className="grid gap-[1px] bg-rule-strong border border-rule-strong rounded-xl overflow-hidden"
    >
      {items.map((k) => (
        <div key={k.label} className="bg-surface-pane px-4 py-[14px] flex flex-col gap-1">
          <span className="text-[12px] text-text-muted">{k.label}</span>
          <span className="text-[26px] leading-[1.1] font-extrabold tracking-[-0.02em] text-fg-1 tabular-nums">
            {k.value}
          </span>
          {k.delta && (
            <span
              className={[
                'text-[12px] tabular-nums',
                k.trend === 'down'
                  ? 'text-text-negative'
                  : k.trend === 'up'
                    ? 'text-text-positive'
                    : 'text-fg-4',
              ].join(' ')}
            >
              {k.delta}
            </span>
          )}
        </div>
      ))}
    </div>
  );
}
