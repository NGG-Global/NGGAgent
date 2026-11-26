import { SendHorizontal } from 'lucide-react';
import { useId } from 'react';
import type { FormEvent, KeyboardEvent } from 'react';
import { LIMITS } from '@ngg/shared';
import { useI18n } from '../../i18n/context';
import { Button } from '../ui/Button';
import { CharacterCount } from '../ui/Field';

/** Message input. Enter sends, Shift+Enter adds a line, IME composition is respected. */
export function Composer({
  value,
  onChange,
  onSubmit,
  disabled,
  sending,
  disabledReason,
}: {
  value: string;
  onChange: (value: string) => void;
  onSubmit: () => void;
  disabled: boolean;
  sending: boolean;
  disabledReason?: string;
}) {
  const { t } = useI18n();
  const id = useId();
  const trimmed = value.trim();
  const canSend =
    !disabled && !sending && trimmed.length > 0 && trimmed.length <= LIMITS.learnerMessageMaxChars;

  function submit(event?: FormEvent) {
    event?.preventDefault();
    if (canSend) onSubmit();
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      submit();
    }
  }

  return (
    <form onSubmit={submit} className="space-y-2">
      <label htmlFor={id} className="sr-only">
        {t('conversation.messageLabel')}
      </label>
      <div className="flex items-end gap-2 rounded-sheet border border-field bg-sheet p-1.5 transition-[border-color,box-shadow] focus-within:border-magenta-500 focus-within:ring-2 focus-within:ring-magenta-100">
        <textarea
          id={id}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={onKeyDown}
          rows={2}
          maxLength={LIMITS.learnerMessageMaxChars}
          disabled={disabled}
          placeholder={disabled && disabledReason ? disabledReason : t('conversation.placeholder')}
          aria-describedby={`${id}-hint`}
          className="max-h-40 min-h-12 flex-1 resize-none bg-transparent px-2 py-1.5 text-[15px] leading-6 text-ink outline-none placeholder:text-ink-subtle disabled:cursor-not-allowed"
        />
        <Button
          type="submit"
          variant="primary"
          disabled={!canSend}
          loading={sending}
          className="shrink-0"
        >
          {!sending && <SendHorizontal aria-hidden="true" className="size-4 rtl:-scale-x-100" />}
          {t('conversation.send')}
        </Button>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 px-1">
        <p id={`${id}-hint`} className="text-meta text-ink-subtle">
          {t('conversation.keyboardHint')}
        </p>
        <CharacterCount value={value} max={LIMITS.learnerMessageMaxChars} />
      </div>
    </form>
  );
}
