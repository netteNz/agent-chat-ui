import type React from 'react';
import { Icon } from './Icon.tsx';

export interface IconButtonProps {
  icon: string;
  /** Accessible label + tooltip. Required. */
  label: string;
  /** 18 (chip close) · 26/28 (row actions) · 32 (toolbar) · 40 (nav rail). */
  size?: number;
  /** ghost (default), outline (bordered toolbar), accent (send). */
  variant?: 'ghost' | 'outline' | 'accent';
  active?: boolean;
  /** accent tints a ghost button with the accent text colour (a toggled-on state, e.g. In context). */
  tone?: 'default' | 'accent';
  disabled?: boolean;
  onClick?: (e: React.MouseEvent<HTMLButtonElement>) => void;
  iconSize?: number;
  style?: React.CSSProperties;
  className?: string;
}

export function IconButton({
  icon,
  label,
  size = 32,
  variant = 'ghost',
  active = false,
  tone = 'default',
  disabled = false,
  onClick,
  iconSize,
  style,
  className = '',
}: IconButtonProps) {
  const isAccent = variant === 'accent';
  const radiusClass =
    size >= 40 ? 'rounded-lg' : size <= 20 ? 'rounded-xs' : 'rounded-md';

  const variantClasses = isAccent
    ? disabled
      ? 'bg-ink-550 text-text-faint border-0'
      : 'bg-accent text-text-on-accent border-0 hover:bg-accent-hover'
    : [
        variant === 'outline' ? 'border border-border' : 'border-0',
        active
          ? 'bg-surface-active text-fg-1'
          : [
              'bg-transparent',
              tone === 'accent' ? 'text-accent-text' : size >= 40 ? 'text-text-label' : 'text-text-muted',
              'hover:enabled:bg-surface-active hover:enabled:text-fg-1',
            ].join(' '),
      ].join(' ');

  const resolvedIconSize =
    iconSize ?? (size >= 40 ? 18 : size <= 20 ? 11 : size <= 28 ? 14 : 16);

  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      aria-pressed={active || undefined}
      onClick={onClick}
      disabled={disabled}
      style={{ width: size, height: size, ...style }}
      className={[
        // Inset ring by default: icon buttons sit in clipped rows (composer queue and toolbar,
        // pane headers), where the global outset outline would be cut off.
        'focus-inset flex-none flex items-center justify-center p-0',
        disabled ? 'cursor-default' : 'cursor-pointer',
        !isAccent && disabled ? 'opacity-45' : '',
        radiusClass,
        variantClasses,
        'transition-colors duration-(--dur-fast)',
        className,
      ].filter(Boolean).join(' ')}
    >
      <Icon
        name={icon}
        size={resolvedIconSize}
        stroke={isAccent ? 2.25 : 1.75}
      />
    </button>
  );
}
