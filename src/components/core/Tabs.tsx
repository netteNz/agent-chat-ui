import React from 'react';
import { Icon } from './Icon.tsx';
import { Tag } from './Tag.tsx';

export interface TabItem {
  value: string;
  label: string;
  icon?: string;
  count?: number | string;
}

export interface TabsProps {
  items: TabItem[];
  value: string;
  onChange?: (value: string) => void;
  style?: React.CSSProperties;
  className?: string;
}

export function Tabs({ items, value, onChange, style, className = '' }: TabsProps) {
  const tabRefs = React.useRef<Record<string, HTMLButtonElement | null>>({});
  const [indicator, setIndicator] = React.useState<{ left: number; width: number } | null>(null);
  // Skip the slide on first measure so the indicator doesn't fly in from x=0.
  const [animate, setAnimate] = React.useState(false);

  // Measure the active tab (offsetLeft is relative to the tablist, which is
  // `relative`) and re-measure when the list resizes.
  React.useLayoutEffect(() => {
    const measure = () => {
      const el = tabRefs.current[value];
      if (el) setIndicator({ left: el.offsetLeft, width: el.offsetWidth });
    };
    measure();
    const raf = requestAnimationFrame(() => setAnimate(true));
    window.addEventListener('resize', measure);
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : undefined;
    const active = tabRefs.current[value];
    if (active) ro?.observe(active);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', measure);
      ro?.disconnect();
    };
  }, [value, items]);

  return (
    <div
      role="tablist"
      style={style}
      className={['relative flex items-stretch gap-[2px] self-stretch', className].filter(Boolean).join(' ')}
    >
      {items.map((t) => {
        const active = t.value === value;
        return (
          <button
            key={t.value}
            type="button"
            role="tab"
            aria-selected={active}
            ref={(el) => {
              tabRefs.current[t.value] = el;
            }}
            onClick={() => onChange?.(t.value)}
            /* -mb-[2px] extends the tab over PaneHeader's 2px bottom rule; the indicator below sits at bottom:-2px to match */
            className={[
              'focus-inset flex items-center gap-[7px] px-[10px] -mb-[2px] bg-transparent border-0 font-sans text-ui font-semibold cursor-pointer transition-colors duration-(--dur-fast)',
              active ? 'text-fg-1' : 'text-text-muted hover:text-fg-1',
            ].join(' ')}
          >
            {t.icon && <Icon name={t.icon} size={14} />}
            <span>{t.label}</span>
            {t.count != null && <Tag tone="count">{t.count}</Tag>}
          </button>
        );
      })}
      {indicator && (
        <span
          aria-hidden="true"
          className="absolute -bottom-[2px] left-0 h-[2px] bg-accent pointer-events-none"
          style={{
            width: indicator.width,
            transform: `translateX(${indicator.left}px)`,
            transition: animate
              ? 'transform var(--dur-med) var(--ease-in-out), width var(--dur-med) var(--ease-in-out)'
              : 'none',
          }}
        />
      )}
    </div>
  );
}
