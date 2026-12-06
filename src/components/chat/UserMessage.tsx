import type React from 'react';
import { Chip, type ContextKind } from '../core/Chip.tsx';

export interface ContextRef {
  kind: ContextKind;
  label: string;
}

export interface UserMessageProps {
  children: React.ReactNode;
  /** Tables/files the user attached or @-mentioned. */
  context?: ContextRef[];
}

export function UserMessage({ children, context = [] }: UserMessageProps) {
  return (
    // Width hugs short prompts and caps long ones; text stays left-aligned inside (ragged-left
    // multi-line text is hard to read). min-w-0 + break-words stop long URLs overflowing.
    <div className="max-w-[560px] min-w-0 bg-surface-message rounded-xl px-[14px] py-3 flex flex-col gap-[10px]">
      <div className="text-body leading-[1.6] text-fg-1 whitespace-pre-wrap break-words [text-wrap:pretty]">
        {children}
      </div>
      {context.length > 0 && (
        <div className="flex flex-wrap gap-[6px]">
          {context.map((c) => (
            <Chip key={c.label} kind={c.kind} label={c.label} />
          ))}
        </div>
      )}
    </div>
  );
}
