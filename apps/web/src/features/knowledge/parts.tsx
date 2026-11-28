import type {
  ExtractionWarning,
  KnowledgeDocumentSummary,
  KnowledgeVersionSummary,
} from '@ngg/shared';
import { Badge } from '../../components/ui/Badge';
import type { Tone } from '../../components/ui/Badge';
import { Notice } from '../../components/ui/Notice';
import { useI18n } from '../../i18n/context';

const STATUS_TONE: Record<KnowledgeVersionSummary['status'], Tone> = {
  awaiting_file: 'neutral',
  awaiting_text: 'info',
  ready: 'success',
  needs_ocr: 'warning',
  empty: 'warning',
  failed: 'danger',
};

export function VersionStatusBadge({ status }: { status: KnowledgeVersionSummary['status'] }) {
  const { t } = useI18n();
  return <Badge tone={STATUS_TONE[status]}>{t(`knowledge.versionStatus.${status}`)}</Badge>;
}

/** Status of a document: removed, or its latest version's status. */
export function DocumentStatusBadge({ document }: { document: KnowledgeDocumentSummary }) {
  const { t } = useI18n();
  if (document.status === 'removed') return <Badge tone="neutral">{t('knowledge.removed')}</Badge>;
  return <VersionStatusBadge status={document.latest.status} />;
}

export function WarningList({ warnings }: { warnings: readonly ExtractionWarning[] }) {
  const { t } = useI18n();
  if (warnings.length === 0) return null;
  return (
    <Notice tone="info" title={t('knowledge.document.facts.warnings')}>
      <ul className="list-disc space-y-1 ps-5">
        {warnings.map((warning) => (
          <li key={warning}>{t(`knowledge.warnings.${warning}`)}</li>
        ))}
      </ul>
    </Notice>
  );
}
