import type React from 'react';
import { Icon } from './Icon.tsx';

export interface SearchInputProps {
  value?: string;
  onChange?: (value: string) => void;
  placeholder?: string;
  style?: React.CSSProperties;
  className?: string;
}

export function SearchInput({
  value = '',
  onChange,
  placeholder = 'Search',
  style,
  className = '',
}: SearchInputProps) {
  return (
    <label
      style={style}
      className={[
        'flex items-center gap-2 h-[34px] px-[10px] rounded-md bg-surface-app border border-rule text-text-faint',
        'focus-within:border-border-focus transition-colors duration-150',
        className,
      ].filter(Boolean).join(' ')}
    >
      <Icon name="search" size={14} />
      <input
        type="text"
        value={value}
        onChange={(e) => onChange?.(e.target.value)}
        placeholder={placeholder}
        className="flex-1 min-w-0 bg-transparent border-0 outline-none text-fg-1 font-sans text-[13px]"
      />
    </label>
  );
}
