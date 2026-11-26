import { ChevronDown, CircleAlert, Search } from 'lucide-react';
import { useId } from 'react';
import type {
  InputHTMLAttributes,
  ReactNode,
  SelectHTMLAttributes,
  TextareaHTMLAttributes,
} from 'react';
import { useI18n } from '../../i18n/context';
import { cn } from '../../lib/cn';

const CONTROL =
  'w-full rounded-control border bg-sheet px-3 text-sm text-ink placeholder:text-ink-subtle ' +
  'transition-[border-color,box-shadow] duration-150 ' +
  'hover:border-plum-500 focus-visible:border-magenta-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-magenta-100 ' +
  'disabled:cursor-not-allowed disabled:border-rule disabled:bg-canvas disabled:text-ink-muted ' +
  'aria-[invalid=true]:border-danger aria-[invalid=true]:focus-visible:ring-danger-bg';

export interface FieldProps {
  label: string;
  /** Short guidance shown under the label. */
  hint?: string;
  /** Validation message. Its presence marks the control invalid. */
  error?: string | undefined;
  optional?: boolean;
  /** e.g. a character counter, aligned to the end of the label row. */
  aside?: ReactNode;
  className?: string;
  /** Stable id for the control (defaults to a generated one). */
  id?: string;
  children: (ids: { id: string; describedBy: string | undefined; invalid: boolean }) => ReactNode;
}

/** Label, hint, control and error with consistent spacing and aria wiring. */
export function Field({
  label,
  hint,
  error,
  optional,
  aside,
  className,
  id: fixedId,
  children,
}: FieldProps) {
  const { t } = useI18n();
  const generatedId = useId();
  const id = fixedId ?? generatedId;
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const describedBy = [hintId, errorId].filter(Boolean).join(' ') || undefined;

  return (
    <div className={cn('space-y-1.5', className)}>
      <div className="flex items-baseline justify-between gap-3">
        <label htmlFor={id} className="text-sm font-medium text-ink">
          {label}
          {optional && (
            <span className="ms-1.5 font-normal text-ink-subtle">({t('form.optional')})</span>
          )}
        </label>
        {aside}
      </div>
      {hint && (
        <p id={hintId} className="text-meta text-ink-muted">
          {hint}
        </p>
      )}
      {children({ id, describedBy, invalid: Boolean(error) })}
      {error && (
        <p id={errorId} className="flex items-start gap-1.5 text-meta font-medium text-danger">
          <CircleAlert aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
          {error}
        </p>
      )}
    </div>
  );
}

type ControlBase = { invalid?: boolean };

export function TextInput({
  invalid,
  className,
  ...props
}: InputHTMLAttributes<HTMLInputElement> & ControlBase) {
  return (
    <input
      aria-invalid={invalid || undefined}
      className={cn(CONTROL, 'h-10', invalid ? 'border-danger' : 'border-field', className)}
      {...props}
    />
  );
}

export function TextArea({
  invalid,
  className,
  ...props
}: TextareaHTMLAttributes<HTMLTextAreaElement> & ControlBase) {
  return (
    <textarea
      aria-invalid={invalid || undefined}
      className={cn(
        CONTROL,
        'min-h-24 resize-y py-2 leading-6',
        invalid ? 'border-danger' : 'border-field',
        className,
      )}
      {...props}
    />
  );
}

export function Select({
  invalid,
  className,
  children,
  ...props
}: SelectHTMLAttributes<HTMLSelectElement> & ControlBase) {
  return (
    <div className="relative">
      <select
        aria-invalid={invalid || undefined}
        className={cn(
          CONTROL,
          'h-10 appearance-none pe-9',
          invalid ? 'border-danger' : 'border-field',
          className,
        )}
        {...props}
      >
        {children}
      </select>
      <ChevronDown
        aria-hidden="true"
        className="pointer-events-none absolute end-3 top-1/2 size-4 -translate-y-1/2 text-ink-muted"
      />
    </div>
  );
}

export function SearchField({ className, ...props }: InputHTMLAttributes<HTMLInputElement>) {
  return (
    <div className={cn('relative', className)}>
      <Search
        aria-hidden="true"
        className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-ink-muted"
      />
      <input type="search" className={cn(CONTROL, 'h-9 border-field ps-9')} {...props} />
    </div>
  );
}

/** Character count for a text field, announced politely only near the limit. */
export function CharacterCount({ value, max }: { value: string; max: number }) {
  const { t } = useI18n();
  const near = value.length > max * 0.9;
  return (
    <span
      className={cn(
        'text-meta tabular-nums',
        near ? 'font-medium text-warning' : 'text-ink-subtle',
      )}
      aria-live={near ? 'polite' : 'off'}
    >
      {t('form.characterCount', { count: value.length, max })}
    </span>
  );
}
