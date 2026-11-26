import { EyeOff } from 'lucide-react';
import { CharacterCount, Field, TextArea, TextInput } from '../../components/ui/Field';
import { useI18n } from '../../i18n/context';
import { fieldId } from './draft-model';

/** One labelled text control bound to a draft path. Errors appear after blur or a save attempt. */
export function EditorField({
  path,
  label,
  hint,
  value,
  onChange,
  onBlur,
  error,
  maxLength,
  multiline = false,
  rows,
  hidden = false,
  type = 'text',
}: {
  path: string;
  label: string;
  hint?: string;
  value: string;
  onChange: (value: string) => void;
  onBlur: () => void;
  error?: string | undefined;
  maxLength?: number;
  multiline?: boolean;
  rows?: number;
  /** Marks fields never shown to participants. */
  hidden?: boolean;
  type?: 'text' | 'number';
}) {
  const { t } = useI18n();
  const aside = (
    <span className="flex items-center gap-3">
      {hidden && (
        <span className="inline-flex items-center gap-1 text-meta text-ink-muted">
          <EyeOff aria-hidden="true" className="size-3.5" />
          {t('editor.hidden')}
        </span>
      )}
      {multiline && maxLength !== undefined && <CharacterCount value={value} max={maxLength} />}
    </span>
  );
  return (
    <Field id={fieldId(path)} label={label} hint={hint} error={error} aside={aside}>
      {({ id, describedBy, invalid }) =>
        multiline ? (
          <TextArea
            id={id}
            value={value}
            rows={rows ?? 4}
            maxLength={maxLength}
            onChange={(event) => onChange(event.target.value)}
            onBlur={onBlur}
            aria-describedby={describedBy}
            invalid={invalid}
          />
        ) : (
          <TextInput
            id={id}
            type={type}
            inputMode={type === 'number' ? 'numeric' : undefined}
            value={value}
            maxLength={maxLength}
            onChange={(event) => onChange(event.target.value)}
            onBlur={onBlur}
            aria-describedby={describedBy}
            invalid={invalid}
            className={type === 'number' ? 'max-w-40 tabular-nums' : undefined}
          />
        )
      }
    </Field>
  );
}
