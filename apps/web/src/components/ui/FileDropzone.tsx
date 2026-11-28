import { FileText, Trash2, Upload } from 'lucide-react';
import { useId, useState } from 'react';
import type { DragEvent } from 'react';
import { useI18n } from '../../i18n/context';
import { cn } from '../../lib/cn';
import { formatBytes } from '../../lib/format';
import { IconButton } from './Button';

export interface SelectedFile {
  id: string;
  name: string;
  size: number;
  /** The file itself, for callers that read it (e.g. text extraction in the browser). */
  file?: File;
}

export interface FileRule {
  /** Lower-case extensions including the dot, e.g. ['.pdf', '.docx']. */
  extensions: readonly string[];
  maxBytes: number;
  maxFiles: number;
}

type Rejection = { name: string; reason: 'type' | 'size' | 'count' };

/**
 * Drag-and-drop or browse. The native file input stays in the tab order (visually hidden),
 * so keyboard and screen-reader users get the platform's own picker.
 */
export function FileDropzone({
  label,
  files,
  onChange,
  rule,
}: {
  label: string;
  files: readonly SelectedFile[];
  onChange: (files: SelectedFile[]) => void;
  rule: FileRule;
}) {
  const { t, locale } = useI18n();
  const inputId = useId();
  const hintId = `${inputId}-hint`;
  const [dragging, setDragging] = useState(false);
  const [rejections, setRejections] = useState<Rejection[]>([]);

  function accept(list: FileList | null) {
    if (!list) return;
    const next = [...files];
    const rejected: Rejection[] = [];
    for (const file of Array.from(list)) {
      const extension = file.name.slice(file.name.lastIndexOf('.')).toLowerCase();
      if (!rule.extensions.includes(extension)) rejected.push({ name: file.name, reason: 'type' });
      else if (file.size > rule.maxBytes) rejected.push({ name: file.name, reason: 'size' });
      else if (next.length >= rule.maxFiles) rejected.push({ name: file.name, reason: 'count' });
      else
        next.push({
          id: `${file.name}-${file.size}-${file.lastModified}`,
          name: file.name,
          size: file.size,
          file,
        });
    }
    setRejections(rejected);
    onChange(next);
  }

  function onDrop(event: DragEvent<HTMLLabelElement>) {
    event.preventDefault();
    setDragging(false);
    accept(event.dataTransfer.files);
  }

  const reasonText = (reason: Rejection['reason']) =>
    reason === 'type'
      ? t('upload.rejectType', { types: rule.extensions.join(', ') })
      : reason === 'size'
        ? t('upload.rejectSize', { size: formatBytes(rule.maxBytes, locale) })
        : t('upload.rejectCount', { count: rule.maxFiles });

  return (
    <div className="space-y-2">
      <p className="text-sm font-medium">{label}</p>
      <label
        htmlFor={inputId}
        onDragOver={(event) => {
          event.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
        className={cn(
          'flex cursor-pointer flex-col items-center gap-1 rounded-sheet border border-dashed px-4 py-6 text-center transition-colors duration-150',
          'has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-focus',
          dragging
            ? 'border-magenta-500 bg-magenta-50'
            : 'border-field bg-canvas hover:border-plum-500 hover:bg-plum-50',
        )}
      >
        <Upload aria-hidden="true" className="mb-1 size-5 text-plum-500" />
        <span className="text-sm font-medium text-ink">
          {t('upload.prompt')} <span className="text-accent underline">{t('upload.browse')}</span>
        </span>
        <span id={hintId} className="text-meta text-ink-muted">
          {t('upload.hint', {
            types: rule.extensions.join(', '),
            size: formatBytes(rule.maxBytes, locale),
            count: rule.maxFiles,
          })}
        </span>
        <input
          id={inputId}
          type="file"
          multiple
          accept={rule.extensions.join(',')}
          aria-describedby={hintId}
          className="sr-only"
          onChange={(event) => {
            accept(event.target.files);
            event.target.value = '';
          }}
        />
      </label>

      {rejections.length > 0 && (
        <ul role="alert" className="space-y-1 text-meta text-danger">
          {rejections.map((rejection) => (
            <li key={rejection.name}>
              <bdi className="font-medium">{rejection.name}</bdi>: {reasonText(rejection.reason)}
            </li>
          ))}
        </ul>
      )}

      {files.length > 0 && (
        <ul
          aria-label={t('upload.selected')}
          className="divide-y divide-rule rounded-sheet border border-rule"
        >
          {files.map((file) => (
            <li key={file.id} className="flex items-center gap-3 px-3 py-2">
              <FileText aria-hidden="true" className="size-4 shrink-0 text-plum-500" />
              <bdi className="min-w-0 flex-1 truncate text-sm">{file.name}</bdi>
              <span className="text-meta tabular-nums text-ink-subtle">
                {formatBytes(file.size, locale)}
              </span>
              <IconButton
                size="sm"
                label={t('upload.remove', { name: file.name })}
                icon={<Trash2 />}
                onClick={() => onChange(files.filter((item) => item.id !== file.id))}
              />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
