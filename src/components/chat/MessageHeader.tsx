export interface MessageHeaderProps {
  role?: 'user' | 'agent';
  /** Defaults: "You" / "Analyst". */
  name?: string;
  /** User avatar initials. */
  initials?: string;
  time?: string;
}

export function MessageHeader({
  role = 'agent',
  name,
  initials = 'MR',
  time,
}: MessageHeaderProps) {
  const isAgent = role === 'agent';
  return (
    <div className="flex items-center gap-2 text-[12px] text-text-label">
      {isAgent ? (
        <span className="inline-block w-[18px] h-[18px] rounded-[5px] bg-accent flex-none" />
      ) : (
        <span className="inline-flex items-center justify-center w-[18px] h-[18px] rounded-full bg-border text-fg-1 text-[8.5px] font-bold flex-none">
          {initials}
        </span>
      )}
      <span className="text-fg-2 font-semibold text-[12.5px]">
        {name || (isAgent ? 'Analyst' : 'You')}
      </span>
      {time && <span className="tabular-nums">{time}</span>}
    </div>
  );
}
