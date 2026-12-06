export interface BarSeries {
  name: string;
  values: number[];
  color?: string;
  /** Optional per-bar color overrides for highlighting specific categories in a single series. */
  barColors?: (string | undefined)[];
}

export interface BarChartProps {
  categories: string[];
  /** Last series is the "current" one and renders in the accent; earlier ones in neutral. */
  series: BarSeries[];
  max?: number;
  ticks?: number[];
  height?: number;
  showValues?: boolean;
  title?: string;
  subtitle?: string;
  /** Tighter spacing for compact single-series bars (e.g. weekly bookings). */
  barGap?: number;
}

export function BarChart({
  categories,
  series,
  max,
  ticks,
  height = 200,
  showValues = true,
  title,
  subtitle,
  barGap = 6,
}: BarChartProps) {
  const allValues = series.flatMap((s) => s.values);
  const rawMax = allValues.length ? Math.max(...allValues) : 1;
  const m = max ?? (rawMax > 0 ? rawMax * 1.1 : 1);
  const tk = ticks ?? [0, m / 2, m];
  const hasTicks = tk.length > 0;
  const colors = ['var(--chart-secondary)', 'var(--chart-primary)'];

  return (
    <section className="flex flex-col gap-[14px]">
      {(title || series.length > 1) && (
        <div className="flex items-end gap-3 flex-wrap">
          <div className="flex-1 min-w-0 flex flex-col gap-[2px]">
            {title && (
              <h4 className="m-0 text-[14px] font-bold text-fg-1">{title}</h4>
            )}
            {subtitle && (
              <span className="text-[12px] text-text-label">{subtitle}</span>
            )}
          </div>
          {series.length > 1 && (
            <div className="flex gap-[14px] text-[12px] text-fg-4">
              {series.map((s, i) => (
                <span key={s.name} className="flex items-center gap-[6px]">
                  <span
                    className="w-[10px] h-[10px] rounded-[3px]"
                    style={{ background: s.color || colors[i % 2] }}
                  />
                  {s.name}
                </span>
              ))}
            </div>
          )}
        </div>
      )}

      <div
        className="relative border-b border-chart-axis"
        style={{ height, marginLeft: hasTicks ? 28 : 0 }}
      >
        {tk.map((t) => (
          <div
            key={t}
            style={{ bottom: `${(t / m) * 100}%` }}
            className="absolute left-0 right-0 border-t border-dashed border-rule"
          >
            <span className="absolute -left-[28px] -top-2 w-[22px] text-right text-[11px] text-text-faint tabular-nums">
              {t}
            </span>
          </div>
        ))}

        <div
          className="absolute inset-0 grid"
          style={{
            gridTemplateColumns: `repeat(${categories.length}, 1fr)`,
            gap: series.length === 1 && categories.length > 6 ? barGap : 0,
          }}
        >
          {categories.map((c, ci) => (
            <div
              key={c}
              style={{ gap: series.length > 1 ? barGap : 0 }}
              className="flex items-end justify-center"
            >
              {series.map((s, si) => {
                const val = s.values[ci] ?? 0;
                const barColor =
                  s.barColors?.[ci] ??
                  s.color ??
                  colors[(si + (series.length === 1 ? 1 : 0)) % 2];
                const isLastSeries = si === series.length - 1;
                const singleWide = series.length === 1 && categories.length > 6;
                const radius = singleWide ? '3px 3px 0 0' : '4px 4px 0 0';
                // Stagger by bar index, capped so wide charts don't lag.
                const delay = Math.min((ci * series.length + si) * 30, 240);
                return (
                  <div
                    key={s.name}
                    title={`${c} ${s.name}: ${val}`}
                    style={{
                      width: singleWide ? '100%' : `${60 / series.length}%`,
                      maxWidth: singleWide ? undefined : 40,
                      height: `${(val / m) * 100}%`,
                      borderRadius: radius,
                    }}
                    className="relative"
                  >
                    {/* The fill grows (scaleY) in its own layer so the value label isn't squashed.
                        Keyed on the value, so the animation replays only when the data changes. */}
                    <div
                      key={`${c}:${s.name}:${val}`}
                      aria-hidden="true"
                      className="absolute inset-0 animate-ds-grow-y"
                      style={{
                        background: barColor,
                        borderRadius: radius,
                        transformOrigin: 'bottom',
                        animationDelay: `${delay}ms`,
                      }}
                    />
                    {showValues && (
                      <span
                        className={[
                          'absolute bottom-full left-0 right-0 mb-1 text-center text-[11px] tabular-nums',
                          isLastSeries ? 'text-fg-1 font-semibold' : 'text-text-muted font-normal',
                        ].join(' ')}
                      >
                        {val}
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      </div>

      <div
        style={{
          marginLeft: hasTicks ? 28 : 0,
          marginTop: -6,
          gridTemplateColumns: `repeat(${categories.length}, 1fr)`,
          gap: series.length === 1 && categories.length > 6 ? barGap : 0,
        }}
        className="grid text-center"
      >
        {categories.map((c) => (
          <span
            key={c}
            className={
              categories.length > 6
                ? 'text-[10.5px] text-text-faint'
                : 'text-[12px] text-fg-4'
            }
          >
            {c}
          </span>
        ))}
      </div>
    </section>
  );
}
