/**
 * Ledger monogram: a cobalt bar with two hairlines, echoing the run-ledger gutter. Same geometry
 * as public/favicon.svg. The label names the agent for assistive tech.
 */
export function BrandMark({ label, size = 24 }: { label: string; size?: number }) {
  return (
    <svg
      role="img"
      aria-label={label}
      width={size}
      height={size}
      viewBox="0 0 32 32"
      className="flex-none"
    >
      <rect x="7" y="6" width="3.5" height="20" rx="1" fill="var(--accent)" />
      <rect x="14" y="11" width="11" height="1.5" fill="var(--fg-5)" />
      <rect x="14" y="19.5" width="7.5" height="1.5" fill="var(--fg-5)" />
    </svg>
  );
}
