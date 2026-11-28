import { FileSearch } from 'lucide-react';
import { useId, useState } from 'react';
import { KNOWLEDGE_FILE_TYPES } from '@ngg/shared';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Sheet } from '../../components/ui/Layout';
import { InlineSpinner } from '../../components/ui/States';
import { useI18n } from '../../i18n/context';
import { extractKnowledgeFile } from './extract';
import type { ExtractionResult } from './extract';
import { WarningList } from './parts';

const ACCEPT = Object.keys(KNOWLEDGE_FILE_TYPES).join(',');

/**
 * Demo mode: reads a local file in this browser exactly as an upload would, and shows the
 * outcome, metadata and text. Nothing is sent to the server.
 */
export function ExtractionPreview() {
  const { t, locale } = useI18n();
  const inputId = useId();
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ name: string; extraction: ExtractionResult } | null>(null);

  async function read(file: File | undefined) {
    if (!file) return;
    setBusy(true);
    setResult(null);
    const extraction = await extractKnowledgeFile(file);
    setResult({ name: file.name, extraction });
    setBusy(false);
  }

  const extraction = result?.extraction;
  const outcome = extraction?.outcome;
  return (
    <Sheet title={t('knowledge.preview.title')} bodyClassName="space-y-4 p-4 sm:p-5">
      <p className="text-sm text-ink-muted">{t('knowledge.preview.description')}</p>
      <div>
        <input
          id={inputId}
          type="file"
          accept={ACCEPT}
          className="sr-only"
          onChange={(event) => {
            void read(event.target.files?.[0]);
            event.target.value = '';
          }}
        />
        <Button variant="secondary" asChild>
          <label htmlFor={inputId} className="cursor-pointer">
            <FileSearch aria-hidden="true" className="size-4" />
            {t('knowledge.preview.choose')}
          </label>
        </Button>
      </div>
      <div aria-live="polite" className="space-y-3">
        {busy && <InlineSpinner label={t('knowledge.preview.reading')} />}
        {result && extraction && (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-medium text-ink">{result.name}</span>
              <Badge
                tone={outcome === 'ok' ? 'success' : outcome === 'failed' ? 'danger' : 'warning'}
              >
                {outcome === 'ok'
                  ? t('knowledge.preview.ok')
                  : outcome === 'needs_ocr'
                    ? t('knowledge.preview.needsOcr')
                    : outcome === 'empty'
                      ? t('knowledge.preview.empty')
                      : t('knowledge.preview.failed')}
              </Badge>
              {outcome === 'ok' && (
                <span className="text-meta text-ink-muted tabular-nums">
                  {t('knowledge.preview.chars', {
                    count: extraction.text.length.toLocaleString(locale),
                  })}
                </span>
              )}
              {extraction.pageCount !== null && (
                <span className="text-meta text-ink-muted tabular-nums">
                  {t('knowledge.preview.pages', {
                    pages: extraction.pageCount,
                    withText: extraction.pagesWithText ?? 0,
                  })}
                </span>
              )}
            </div>
            {extraction.failure && (
              <p className="text-sm text-danger">{t(`knowledge.failures.${extraction.failure}`)}</p>
            )}
            {outcome === 'needs_ocr' && (
              <p className="text-sm text-ink">{t('knowledge.ocr.body')}</p>
            )}
            <WarningList warnings={extraction.warnings} />
            {extraction.text && (
              <div>
                <p className="mb-1 text-meta font-medium text-ink-muted">
                  {t('knowledge.preview.textLabel')}
                </p>
                <pre
                  dir="auto"
                  className="max-h-80 overflow-auto whitespace-pre-wrap rounded-control border border-rule bg-canvas p-3 font-sans text-sm leading-6 text-ink"
                >
                  {extraction.text}
                </pre>
              </div>
            )}
          </>
        )}
      </div>
    </Sheet>
  );
}
