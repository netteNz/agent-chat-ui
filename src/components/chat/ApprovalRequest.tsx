import { Button } from '../core/Button.tsx';
import { Icon } from '../core/Icon.tsx';
import { formatValue } from './formatValue.ts';

export interface ApprovalRequestProps {
  name: string;
  server?: string;
  args?: unknown;
  /** 'unknown': reloaded from history with no recorded decision. */
  state: 'pending' | 'approved' | 'denied' | 'unknown';
  /** Who decided, when the server says so. Anything but 'web' (this page) gets a short note. */
  resolvedBy?: string;
  onResolve: (approve: boolean) => void;
}

function decidedElsewhere(state: ApprovalRequestProps['state'], by: string | undefined): string | null {
  if (!by || by === 'web' || (state !== 'approved' && state !== 'denied')) return null;
  const verb = state === 'approved' ? 'Approved' : 'Denied';
  if (by === 'discord') return `${verb} in Discord`;
  if (by === 'timeout') return `${verb} automatically, no answer in time`;
  return `${verb} elsewhere`;
}

/** Never shown, wherever they turn up: they belong to the backend. */
const PRIVATE_ARGS = new Set(['call_id', 'workspace_digest']);

/** `run_tests` arguments `{command, changed_files}`, or null for any other shape. */
function testRunArgs(args: unknown) {
  let v = args;
  if (typeof v === 'string') {
    try {
      v = JSON.parse(v);
    } catch {
      return null;
    }
  }
  if (typeof v !== 'object' || v === null) return null;
  const { command, changed_files, ...rest } = v as Record<string, unknown>;
  if (typeof command !== 'string' || !Array.isArray(changed_files)) return null;
  // Anything else is still part of what is being approved, so it stays visible.
  const other = Object.fromEntries(Object.entries(rest).filter(([k]) => !PRIVATE_ARGS.has(k)));
  return {
    command,
    files: changed_files.map(String),
    other: Object.keys(other).length > 0 ? formatValue(other) : '',
  };
}

const CODE_BOX =
  'm-0 px-3 py-2 bg-surface-code border border-rule rounded-md font-mono text-code leading-[1.6] text-fg-3 whitespace-pre-wrap max-h-[160px] overflow-auto';

function TestRun({ command, files, other }: NonNullable<ReturnType<typeof testRunArgs>>) {
  return (
    <>
      <pre className={CODE_BOX}>{command}</pre>
      {files.length === 0 ? (
        <div className="text-ui text-text-muted">No files changed</div>
      ) : (
        <div className="flex flex-col gap-1">
          <span className="text-meta font-semibold text-text-label">
            {files.length} changed {files.length === 1 ? 'file' : 'files'}
          </span>
          <ul aria-label="Changed files" className={`${CODE_BOX} list-none break-all`}>
            {files.map((f) => (
              <li key={f}>{f}</li>
            ))}
          </ul>
        </div>
      )}
      {other && <pre className={CODE_BOX}>{other}</pre>}
    </>
  );
}

/** MCP tool approval: the agent wants to call a tool and waits for an explicit decision. */
export function ApprovalRequest({ name, server, args, state, resolvedBy, onResolve }: ApprovalRequestProps) {
  const pending = state === 'pending';
  const note = decidedElsewhere(state, resolvedBy);
  const testRun = testRunArgs(args);
  return (
    <div
      role="group"
      aria-label={`Approval for ${name}`}
      className="border border-border rounded-lg bg-surface-raised px-3 py-[10px] flex flex-col gap-2"
    >
      <div className="flex items-center gap-2 text-ui text-fg-2">
        <Icon name="wrench" size={14} color="var(--accent)" />
        <span>
          {pending
            ? 'Approval needed to run'
            : state === 'approved'
              ? 'Approved'
              : state === 'denied'
                ? 'Denied'
                : 'Approval requested for'}
        </span>
        <span className="font-mono text-mono-ui text-fg-1">{name}</span>
        {server && <span className="text-text-muted">on {server}</span>}
      </div>
      {note && <div className="text-ui text-text-muted">{note}</div>}
      {testRun ? (
        <TestRun {...testRun} />
      ) : (
        formatValue(args) && <pre className={CODE_BOX}>{formatValue(args)}</pre>
      )}
      {pending && (
        <div className="flex gap-2">
          <Button variant="primary" size="sm" icon="check" onClick={() => onResolve(true)}>
            Approve
          </Button>
          <Button variant="secondary" size="sm" icon="x" onClick={() => onResolve(false)}>
            Deny
          </Button>
        </div>
      )}
    </div>
  );
}

export function ConsentRequest({ url, server }: { url: string; server?: string }) {
  // Only http(s) links; the consent URL comes from the upstream service.
  const safe = /^https?:\/\//i.test(url);
  return (
    <div className="border border-border rounded-lg bg-surface-raised px-3 py-[10px] flex items-center gap-3 text-ui text-fg-2">
      <Icon name="shield-alert" size={14} color="var(--accent)" />
      <span className="flex-1 min-w-0">
        {server ? `${server} needs your authorization.` : 'A tool needs your authorization.'}
      </span>
      {safe && (
        <a
          href={url}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 text-accent-text underline underline-offset-2"
        >
          Authorize <Icon name="external-link" size={12} />
        </a>
      )}
    </div>
  );
}
