import { Icon } from '../core/Icon.tsx';

export interface FollowUpsProps {
  items: string[];
  onSelect?: (text: string) => void;
}

export function FollowUps({ items, onSelect }: FollowUpsProps) {
  return (
    <div className="flex flex-col border-t border-rule">
      {items.map((text) => (
        <button
          key={text}
          type="button"
          onClick={() => onSelect?.(text)}
          className="flex items-center gap-[10px] py-[9px] px-0 bg-transparent hover:bg-surface-followup-hover border-0 border-b border-rule text-fg-3 hover:text-fg-1 font-sans text-ui text-left cursor-pointer transition-colors duration-(--dur-fast)"
        >
          <Icon name="corner-down-right" size={14} color="var(--text-faint)" />
          <span className="flex-1">{text}</span>
          <Icon name="arrow-right" size={14} color="var(--text-faint)" />
        </button>
      ))}
    </div>
  );
}
