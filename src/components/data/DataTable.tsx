import type React from 'react';

export interface Column {
  key: string;
  label: string;
  align?: 'left' | 'right';
  /** delta → values starting with − / - render as loss, + as gain. */
  tone?: 'delta';
  muted?: boolean;
}

export interface DataTableProps {
  columns: Column[];
  rows: Record<string, React.ReactNode>[];
  /** plain = in-message / dashboard table (uppercase labels, ruled rows); grid = query result (mono, boxed, sticky header). */
  variant?: 'plain' | 'grid';
  /** Bold last row as a total. */
  totalRow?: boolean;
}

export function DataTable({
  columns,
  rows,
  variant = 'plain',
  totalRow = false,
}: DataTableProps) {
  const isGrid = variant === 'grid';

  const table = (
    <table
      className={[
        'w-full border-collapse tabular-nums',
        isGrid ? 'font-mono text-[12px]' : 'font-sans text-[13.5px]',
      ].join(' ')}
    >
      <thead>
        <tr>
          {columns.map((c) => (
            <th
              key={c.key}
              style={{ textAlign: c.align || 'left' }}
              className={[
                'border-b-2 border-border whitespace-nowrap',
                isGrid
                  ? 'px-3 py-2 text-[12px] tracking-normal normal-case font-medium text-fg-4 bg-surface-message sticky top-0'
                  : 'py-2 pr-[10px] pl-0 text-[11px] tracking-[0.08em] uppercase font-semibold text-text-label bg-transparent',
              ].join(' ')}
            >
              {c.label}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((r, ri) => {
          const isTotal = totalRow && ri === rows.length - 1;
          return (
            <tr key={ri}>
              {columns.map((c) => {
                const v = r[c.key];
                const isNeg =
                  c.tone === 'delta' &&
                  typeof v === 'string' &&
                  (v[0] === '−' || v[0] === '-');
                const isPos = c.tone === 'delta' && typeof v === 'string' && v[0] === '+';
                const colorClass = isNeg
                  ? 'text-text-negative'
                  : isPos
                    ? 'text-text-positive'
                    : isTotal
                    ? 'text-fg-1'
                    : c.muted
                      ? 'text-fg-4'
                      : 'text-text-body';
                return (
                  <td
                    key={c.key}
                    style={{ textAlign: c.align || 'left' }}
                    className={[
                      'border-b border-rule whitespace-nowrap',
                      isGrid ? 'px-3 py-[7px]' : 'py-2 pr-[10px] pl-0',
                      colorClass,
                      isTotal ? 'font-semibold' : 'font-normal',
                    ].join(' ')}
                  >
                    {v}
                  </td>
                );
              })}
            </tr>
          );
        })}
      </tbody>
    </table>
  );

  if (isGrid) {
    return (
      <div className="overflow-auto border border-rule rounded-lg">{table}</div>
    );
  }
  return <div className="overflow-auto">{table}</div>;
}
