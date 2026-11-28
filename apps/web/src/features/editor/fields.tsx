import { EyeOff, Eye, Plus, Trash2 } from 'lucide-react';
import { useId } from 'react';
import type { ReactNode } from 'react';
import { Button, IconButton } from '../../components/ui/Button';
import { CharacterCount, Field, Select, TextArea, TextInput } from '../../components/ui/Field';
import { useI18n } from '../../i18n/context';
import { cn } from '../../lib/cn';
import { useEditor } from './editor-context';
import { fieldId } from './model';

/** Marks who sees a field: participants, or the character/evaluator only. */
function Audience({ hidden }: { hidden: boolean }) {
  const { t } = useI18n();
  const Icon = hidden ? EyeOff : Eye;
  return (
    <span className="inline-flex items-center gap-1 whitespace-nowrap text-meta text-ink-muted">
      <Icon aria-hidden="true" className="size-3.5" />
      {t(hidden ? 'editor.hidden' : 'editor.shown')}
    </span>
  );
}

/** A text control bound to a definition path. */
export function TextField({
  path,
  label,
  hint,
  value,
  onChange,
  maxLength,
  multiline = false,
  rows,
  audience,
  placeholder,
  optional,
}: {
  path: string;
  label: string;
  hint?: string;
  value: string;
  onChange: (value: string) => void;
  maxLength: number;
  multiline?: boolean;
  rows?: number;
  /** `hidden`: character or evaluator only; `shown`: participants see it. */
  audience?: 'hidden' | 'shown';
  placeholder?: string;
  optional?: boolean;
}) {
  const { errorFor, touch, readOnly } = useEditor();
  const aside = (
    <span className="flex items-center gap-3">
      {audience && <Audience hidden={audience === 'hidden'} />}
      {multiline && <CharacterCount value={value} max={maxLength} />}
    </span>
  );
  return (
    <Field
      id={fieldId(path)}
      label={label}
      hint={hint}
      error={errorFor(path)}
      aside={aside}
      optional={optional}
    >
      {({ id, describedBy, invalid }) =>
        multiline ? (
          <TextArea
            id={id}
            value={value}
            rows={rows ?? 4}
            maxLength={maxLength}
            placeholder={placeholder}
            readOnly={readOnly}
            onChange={(event) => onChange(event.target.value)}
            onBlur={() => touch(path)}
            aria-describedby={describedBy}
            invalid={invalid}
          />
        ) : (
          <TextInput
            id={id}
            value={value}
            maxLength={maxLength}
            placeholder={placeholder}
            readOnly={readOnly}
            onChange={(event) => onChange(event.target.value)}
            onBlur={() => touch(path)}
            aria-describedby={describedBy}
            invalid={invalid}
          />
        )
      }
    </Field>
  );
}

/** A whole number. Empty input stores null, which completeness checks report. */
export function NumberField({
  path,
  label,
  hint,
  value,
  onChange,
  min,
  max,
}: {
  path: string;
  label: string;
  hint?: string;
  value: number | null;
  onChange: (value: number | null) => void;
  min: number;
  max: number;
}) {
  const { errorFor, touch, readOnly } = useEditor();
  return (
    <Field id={fieldId(path)} label={label} hint={hint} error={errorFor(path)}>
      {({ id, describedBy, invalid }) => (
        <TextInput
          id={id}
          type="number"
          inputMode="numeric"
          min={min}
          max={max}
          step={1}
          value={value ?? ''}
          readOnly={readOnly}
          onChange={(event) => {
            const raw = event.target.value.trim();
            if (raw === '') return onChange(null);
            const number = Math.round(Number(raw));
            if (Number.isFinite(number)) onChange(Math.min(max, Math.max(min, number)));
          }}
          onBlur={() => touch(path)}
          aria-describedby={describedBy}
          invalid={invalid}
          className="max-w-32 tabular-nums"
        />
      )}
    </Field>
  );
}

export function SelectField<T extends string>({
  path,
  label,
  hint,
  value,
  options,
  onChange,
}: {
  path: string;
  label: string;
  hint?: string;
  value: T;
  options: readonly { value: T; label: string; disabled?: boolean }[];
  onChange: (value: T) => void;
}) {
  const { errorFor, touch, readOnly } = useEditor();
  return (
    <Field id={fieldId(path)} label={label} hint={hint} error={errorFor(path)}>
      {({ id, describedBy, invalid }) => (
        <Select
          id={id}
          value={value}
          disabled={readOnly}
          aria-describedby={describedBy}
          invalid={invalid}
          onBlur={() => touch(path)}
          onChange={(event) => onChange(event.target.value as T)}
        >
          {options.map((option) => (
            <option key={option.value} value={option.value} disabled={option.disabled}>
              {option.label}
            </option>
          ))}
        </Select>
      )}
    </Field>
  );
}

/**
 * Mutually exclusive options as a labelled row of radio buttons (difficulty, scales, modes).
 * Native radios keep keyboard and screen-reader behaviour.
 */
export function ChoiceRow<T extends string | number>({
  path,
  label,
  hint,
  value,
  options,
  onChange,
}: {
  path: string;
  label: string;
  hint?: string;
  value: T;
  options: readonly { value: T; label: string; disabled?: boolean }[];
  onChange: (value: T) => void;
}) {
  const { readOnly } = useEditor();
  const name = useId();
  const hintId = `${name}-hint`;
  return (
    <fieldset
      id={fieldId(path)}
      className="min-w-0 space-y-1.5"
      aria-describedby={hint ? hintId : undefined}
    >
      <legend className="text-sm font-medium text-ink">{label}</legend>
      {hint && (
        <p id={hintId} className="text-meta text-ink-muted">
          {hint}
        </p>
      )}
      <div className="flex flex-wrap gap-1.5">
        {options.map((option) => {
          const selected = option.value === value;
          const disabled = readOnly || option.disabled;
          return (
            <label
              key={String(option.value)}
              className={cn(
                'inline-flex h-9 cursor-pointer items-center rounded-control border px-3 text-sm transition-colors duration-150 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-focus',
                selected
                  ? 'border-plum-900 bg-plum-900 font-medium text-white'
                  : 'border-field bg-sheet text-ink hover:border-plum-500',
                disabled &&
                  !selected &&
                  'cursor-not-allowed border-rule text-ink-subtle hover:border-rule',
                disabled && 'cursor-not-allowed',
              )}
            >
              <input
                type="radio"
                name={name}
                checked={selected}
                disabled={disabled}
                onChange={() => onChange(option.value)}
                className="sr-only"
              />
              <span className="tabular-nums">{option.label}</span>
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}

/** A list of short texts with add and remove (objectives, boundaries, triggers…). */
export function ListField({
  path,
  label,
  hint,
  noun,
  values,
  onChange,
  max,
  maxLength,
  audience,
}: {
  path: string;
  label: string;
  hint?: string;
  /** Singular noun for items, e.g. "Objective". */
  noun: string;
  values: readonly string[];
  onChange: (values: string[]) => void;
  max: number;
  maxLength: number;
  audience?: 'hidden' | 'shown';
}) {
  const { t } = useI18n();
  const { errorFor, touch, readOnly } = useEditor();
  const listError = errorFor(path);
  const headingId = useId();
  return (
    <div
      id={fieldId(path)}
      tabIndex={-1}
      className="space-y-2 focus:outline-none"
      role="group"
      aria-labelledby={headingId}
    >
      <div className="flex items-baseline justify-between gap-3">
        <p id={headingId} className="text-sm font-medium text-ink">
          {label}
        </p>
        {audience && <Audience hidden={audience === 'hidden'} />}
      </div>
      {hint && <p className="text-meta text-ink-muted">{hint}</p>}
      {values.length === 0 && <p className="text-meta text-ink-subtle">{t('editor.list.empty')}</p>}
      <ol className="space-y-2">
        {values.map((value, index) => {
          const itemPath = `${path}.${index}`;
          const itemLabel = t('editor.list.item', { noun, n: index + 1 });
          const error = errorFor(itemPath);
          const inputId = fieldId(itemPath);
          return (
            <li key={index} className="space-y-1">
              <div className="flex items-center gap-2">
                <span
                  aria-hidden="true"
                  className="w-5 shrink-0 text-end text-meta text-ink-subtle tabular-nums"
                >
                  {index + 1}
                </span>
                <TextInput
                  id={inputId}
                  aria-label={itemLabel}
                  value={value}
                  maxLength={maxLength}
                  readOnly={readOnly}
                  invalid={Boolean(error)}
                  aria-describedby={error ? `${inputId}-error` : undefined}
                  onChange={(event) =>
                    onChange(values.map((v, i) => (i === index ? event.target.value : v)))
                  }
                  onBlur={() => touch(itemPath)}
                />
                {!readOnly && (
                  <IconButton
                    label={t('editor.list.remove', { noun, n: index + 1 })}
                    icon={<Trash2 aria-hidden="true" />}
                    onClick={() => onChange(values.filter((_, i) => i !== index))}
                  />
                )}
              </div>
              {error && (
                <p id={`${inputId}-error`} className="ps-7 text-meta font-medium text-danger">
                  {error}
                </p>
              )}
            </li>
          );
        })}
      </ol>
      {listError && <p className="text-meta font-medium text-danger">{listError}</p>}
      {!readOnly && values.length < max && (
        <Button size="sm" variant="ghost" onClick={() => onChange([...values, ''])}>
          <Plus aria-hidden="true" className="size-4" />
          {t('editor.list.add', { noun })}
        </Button>
      )}
    </div>
  );
}

/** Heading inside a sheet, separating groups of fields. */
export function GroupTitle({ children }: { children: ReactNode }) {
  return <h3 className="text-sm font-semibold text-ink">{children}</h3>;
}
