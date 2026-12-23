import React from 'react';
import { Icon } from '../core/Icon.tsx';
import { IconButton } from '../core/IconButton.tsx';
import { Button } from '../core/Button.tsx';
import { Chip } from '../core/Chip.tsx';
import type { ContextRef } from './UserMessage.tsx';

export interface ComposerProps {
  value?: string;
  onChange?: (value: string) => void;
  /** Enter (without Shift) or the send button. While running, the send button queues instead. */
  onSubmit?: (value: string) => void;
  /** Shows Stop and switches the send button to Queue. */
  running?: boolean;
  onStop?: () => void;
  /** Context chips above the textarea. */
  context?: ContextRef[];
  onRemoveContext?: (c: ContextRef) => void;
  /** Messages waiting for the current run to finish. */
  queue?: string[];
  onRemoveQueued?: (index: number) => void;
  /** Optional play action shown on queued items when idle (!running). */
  onRunQueued?: (index: number) => void;
  onAttach?: () => void;
  onMention?: () => void;
  /** False on local models where file attachments are rejected by the backend. */
  canAttach?: boolean;
  /** Attaching is blocked because no models exist, not because of the current one. */
  noModels?: boolean;
  onCommand?: () => void;
  /** Data-source scope shown in the toolbar; null hides it. */
  source?: string | null;
  placeholder?: string;
  /** Footnote under the box; null hides it. */
  disclaimer?: string | null;
  /** A CommandMenu to float above the box. */
  menu?: React.ReactNode;
  /** Optional keydown hook (used by CommandMenu navigation before fallback submit). */
  onKeyDown?: (e: React.KeyboardEvent<HTMLTextAreaElement>) => void;
  onBlur?: () => void;
  textareaRef?: React.RefObject<HTMLTextAreaElement | null>;
  /** id of the CommandMenu listbox; wires the textarea up as its combobox (aria-controls). */
  menuId?: string;
  /** id of the highlighted option (aria-activedescendant). */
  activeOptionId?: string;
}

export function Composer({
  value = '',
  onChange,
  onSubmit,
  running = false,
  onStop,
  context = [],
  onRemoveContext,
  queue = [],
  onRemoveQueued,
  onRunQueued,
  onAttach,
  onMention,
  canAttach = true,
  noModels = false,
  onCommand,
  source = null,
  placeholder,
  disclaimer,
  menu,
  onKeyDown,
  onBlur,
  textareaRef,
  menuId,
  activeOptionId,
}: ComposerProps) {
  const internalRef = React.useRef<HTMLTextAreaElement | null>(null);
  const taRef = textareaRef ?? internalRef;
  const canSend = value.trim().length > 0;
  const blockedLabel = noModels
    ? "File attachments aren't available: no models"
    : "File attachments aren't supported on local models";

  const grow = React.useCallback((el: HTMLTextAreaElement | null) => {
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 200)}px`;
  }, []);

  React.useEffect(() => {
    if (value === '' && taRef.current) {
      taRef.current.style.height = '';
    } else if (taRef.current) {
      grow(taRef.current);
    }
  }, [value, grow, taRef]);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    // IME guard: Enter confirms a composition candidate (Japanese, Chinese, Korean...). Browsers
    // report it with isComposing, and Safari fires the keydown just after compositionend with
    // keyCode 229, so check both. Never send (or pick a menu item) mid-composition.
    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
    onKeyDown?.(e);
    if (e.defaultPrevented) return;
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      if (canSend && onSubmit) {
        onSubmit(value);
      }
    }
  };

  return (
    <div className="relative flex flex-col gap-2">
      {queue.length > 0 && (
        <div className="border border-rule rounded-lg overflow-hidden bg-surface-pane">
          <div className="flex items-center gap-2 px-[10px] py-[6px] border-b border-rule text-meta font-semibold text-text-label">
            <Icon name="list-ordered" size={12} />
            <span>{queue.length} queued</span>
          </div>
          {queue.map((q, i) => (
            <div
              key={`${i}-${q}`}
              className="flex items-center gap-[10px] py-[6px] pr-[6px] pl-[10px] text-ui text-fg-3"
            >
              <span className="text-meta text-text-faint tabular-nums">{i + 1}</span>
              <span className="flex-1 min-w-0 truncate">{q}</span>
              {!running && onRunQueued && (
                <IconButton
                  icon="play"
                  label="Run now"
                  size={26}
                  onClick={() => onRunQueued(i)}
                  tone="accent"
                />
              )}
              {onRemoveQueued && (
                <IconButton
                  icon="x"
                  label="Remove from queue"
                  size={26}
                  onClick={() => onRemoveQueued(i)}
                />
              )}
            </div>
          ))}
        </div>
      )}

      {menu && (
        <div className="absolute left-0 right-0 bottom-full mb-2 z-[5]">
          {menu}
        </div>
      )}

      <div className="bg-surface-raised border border-border focus-within:border-accent rounded-2xl flex flex-col transition-colors duration-(--dur-fast)">
        {context.length > 0 && (
          <div className="flex flex-wrap gap-[6px] px-3 pt-[10px]">
            {context.map((c) => (
              <Chip
                key={c.label}
                kind={c.kind}
                label={c.label}
                onRemove={onRemoveContext ? () => onRemoveContext(c) : undefined}
              />
            ))}
          </div>
        )}

        <textarea
          ref={taRef}
          rows={1}
          aria-label="Message"
          role={menuId ? 'combobox' : undefined}
          aria-expanded={menuId ? Boolean(menu) : undefined}
          aria-haspopup={menuId ? 'listbox' : undefined}
          aria-controls={menu ? menuId : undefined}
          aria-activedescendant={menu ? activeOptionId : undefined}
          value={value}
          onBlur={onBlur}
          onChange={(e) => {
            grow(e.target);
            onChange?.(e.target.value);
          }}
          onKeyDown={handleKeyDown}
          placeholder={
            placeholder ||
            (running
              ? 'Add a follow-up. It runs when this step finishes.'
              : canAttach
                ? 'Message the agent. @ to mention an uploaded file'
                : 'Message the agent')
          }
          className="w-full min-h-[50px] max-h-[200px] resize-none bg-transparent border-0 outline-none text-fg-1 font-sans text-body leading-[1.55] pt-[13px] px-[14px] pb-1"
        />

        <div className="flex items-center gap-[2px] px-2 pt-[6px] pb-2 min-w-0 overflow-hidden">
          <IconButton
            icon="paperclip"
            label={canAttach ? 'Attach file' : blockedLabel}
            disabled={!canAttach}
            onClick={onAttach}
          />
          <IconButton
            icon="at-sign"
            label={canAttach ? 'Mention an uploaded file' : blockedLabel}
            disabled={!canAttach}
            onClick={onMention}
          />
          {onCommand && <IconButton icon="square-slash" label="Commands" onClick={onCommand} />}
          <span className="w-[1px] h-[18px] bg-border mx-[6px] flex-none" />
          {source && (
            <Button variant="ghost" size="sm" icon="database" iconRight="chevron-down">
              <span className="text-meta">{source}</span>
            </Button>
          )}
          <div className="flex-1 min-w-0" />
          <span className="text-meta text-text-faint mr-2 whitespace-nowrap truncate min-w-0">
            {running ? (canSend ? 'Enter to queue' : '') : 'Enter to send, Shift+Enter for a new line'}
          </span>
          {running && (
            <Button
              size="md"
              icon="square"
              onClick={onStop}
              style={{
                marginRight: 6,
                borderColor: 'var(--border-hover)',
                color: 'var(--fg-1)',
              }}
            >
              Stop
            </Button>
          )}
          <IconButton
            icon={running ? 'list-plus' : 'arrow-up'}
            label={running ? 'Queue message' : 'Send'}
            variant="accent"
            disabled={!canSend}
            onClick={() => canSend && onSubmit?.(value)}
          />
        </div>
      </div>

      {disclaimer !== null && (
        <div className="text-meta text-text-faint">
          {disclaimer || 'The agent can make mistakes. Verify important information.'}
        </div>
      )}
    </div>
  );
}
