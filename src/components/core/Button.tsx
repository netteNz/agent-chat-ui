import type React from 'react';
import { Icon } from './Icon.tsx';

export interface ButtonProps {
  /** primary = solid red (one per view: Publish, Send); secondary = outlined; subtle = filled neutral (New analysis); ghost = text-only; link = accent text action. */
  variant?: 'primary' | 'secondary' | 'subtle' | 'ghost' | 'link';
  size?: 'sm' | 'md' | 'lg';
  /** Leading Lucide icon name. */
  icon?: string;
  /** Trailing Lucide icon name (e.g. "arrow-up-right"). */
  iconRight?: string;
  children?: React.ReactNode;
  onClick?: (e: React.MouseEvent<HTMLButtonElement>) => void;
  disabled?: boolean;
  /** Full width; label stays flush left. */
  block?: boolean;
  type?: 'button' | 'submit';
  style?: React.CSSProperties;
  className?: string;
}

const SIZE_CLASSES: Record<'sm' | 'md' | 'lg', string> = {
  sm: 'h-[28px] px-2 rounded-sm text-[12.5px]',
  md: 'h-[32px] px-[10px] rounded-md text-[13px]',
  lg: 'h-[36px] px-3 rounded-md text-[13px]',
};

const VARIANT_CLASSES: Record<'primary' | 'secondary' | 'subtle' | 'ghost' | 'link', string> = {
  primary: 'bg-accent text-text-on-accent border-0 font-bold hover:enabled:bg-accent-hover',
  secondary: 'bg-transparent text-fg-2 border border-border font-semibold hover:enabled:bg-surface-hover',
  subtle: 'bg-surface-hover text-fg-1 border border-border font-semibold hover:enabled:bg-surface-active hover:enabled:border-border-hover',
  ghost: 'bg-transparent text-fg-4 border-0 font-medium hover:enabled:bg-surface-active hover:enabled:text-fg-1',
  link: 'bg-transparent text-accent-text border-0 font-semibold !px-0 !py-[2px] !h-auto hover:enabled:text-accent-text-hover',
};

export function Button({
  variant = 'secondary',
  size = 'md',
  icon,
  iconRight,
  children,
  onClick,
  disabled = false,
  block = false,
  type = 'button',
  style,
  className = '',
}: ButtonProps) {
  const iconSize = size === 'sm' ? 13 : 14;
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled}
      style={style}
      className={[
        'inline-flex items-center justify-start gap-[6px] font-sans leading-[1.2] text-left whitespace-nowrap',
        'cursor-pointer disabled:cursor-not-allowed disabled:opacity-45 transition-colors duration-150',
        SIZE_CLASSES[size],
        VARIANT_CLASSES[variant],
        block ? 'w-full flex' : '',
        className,
      ].filter(Boolean).join(' ')}
    >
      {icon && <Icon name={icon} size={iconSize} />}
      {children != null && <span className={block ? 'flex-1' : undefined}>{children}</span>}
      {iconRight && (
        <Icon
          name={iconRight}
          size={iconSize}
          stroke={variant === 'primary' ? 2.25 : 1.75}
        />
      )}
    </button>
  );
}
