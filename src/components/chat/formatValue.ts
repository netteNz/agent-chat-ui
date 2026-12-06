/** Render tool args/output (string or JSON value) for display in code boxes. */
export const formatValue = (v: unknown): string =>
  v == null ? '' : typeof v === 'string' ? v : JSON.stringify(v, null, 2);
