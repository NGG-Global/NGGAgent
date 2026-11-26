import { CircleCheck, Copy, ExternalLink } from 'lucide-react';
import { Link } from 'react-router';
import { Button } from '../../components/ui/Button';
import { FactList, Sheet } from '../../components/ui/Layout';
import { Notice } from '../../components/ui/Notice';
import { useToast } from '../../components/ui/toast-context';
import { useI18n } from '../../i18n/context';
import type { MessageKey } from '../../i18n/types';
import { SimulationStatusBadge } from '../simulations/SimulationStatusBadge';
import type { EditorDraft, EditorTab, FieldIssue } from './draft-model';

const FIELD_LABELS: Record<string, MessageKey> = {
  title: 'editor.details.title',
  clientName: 'editor.details.client',
  summary: 'editor.details.summary',
  estimatedMinutes: 'editor.details.minutes',
  dataClassification: 'editor.details.dataClass',
  'persona.name': 'editor.character.name',
  'persona.role': 'editor.character.role',
  'persona.background': 'editor.character.background',
  'persona.personality': 'editor.character.personality',
  'persona.hiddenMotivation': 'editor.character.motivation',
  'persona.speakingStyle': 'editor.character.style',
  'persona.openingLine': 'editor.character.opening',
  'scenario.learnerRole': 'editor.scenario.learnerRole',
  'scenario.learnerBriefing': 'editor.scenario.briefing',
  'scenario.maxTurns': 'editor.scenario.maxTurns',
  'rubric.passingScore': 'editor.evaluation.passing',
};

export function PublishSection({
  draft,
  issues,
  isPublishedOnServer,
  onGoTo,
}: {
  draft: EditorDraft;
  issues: readonly FieldIssue[];
  isPublishedOnServer: boolean;
  onGoTo: (issue: FieldIssue) => void;
}) {
  const { t } = useI18n();
  const toast = useToast();
  const link = `${window.location.origin}/p/${draft.id}`;

  const labelFor = (issue: FieldIssue) => {
    const key = FIELD_LABELS[issue.path];
    if (key) return t(key);
    const objective = /^scenario\.objectives\.(\d+)$/.exec(issue.path);
    if (objective) return t('editor.scenario.objective', { n: Number(objective[1]) + 1 });
    const criterion = /^rubric\.criteria\.(\d+)/.exec(issue.path);
    if (criterion) return t('editor.evaluation.criterion', { n: Number(criterion[1]) + 1 });
    return t(`editor.tabs.${issue.tab as EditorTab}`);
  };

  return (
    <div className="space-y-6">
      <Sheet title={t('editor.publish.statusTitle')} bodyClassName="px-4">
        <FactList
          items={[
            { label: t('columns.status'), value: <SimulationStatusBadge status={draft.status} /> },
            {
              label: t('editor.details.version'),
              value: <span className="tabular-nums">v{draft.version}</span>,
            },
          ]}
        />
      </Sheet>

      <Sheet title={t('editor.publish.checklistTitle')} bodyClassName="p-4">
        {issues.length === 0 ? (
          <p className="flex items-center gap-2 text-sm text-success">
            <CircleCheck aria-hidden="true" className="size-4" />
            {t('editor.publish.ready')}
          </p>
        ) : (
          <>
            <p className="mb-3 text-sm font-medium">
              {t('editor.publish.issues', { count: issues.length })}
            </p>
            <ul className="divide-y divide-rule rounded-control border border-rule">
              {issues.map((issue) => (
                <li key={issue.path} className="flex items-center justify-between gap-3 px-3 py-2">
                  <span className="min-w-0 text-sm">
                    <span className="font-medium">{labelFor(issue)}</span>
                    <span className="text-ink-muted"> · {t(issue.message, issue.params)}</span>
                  </span>
                  <Button size="sm" variant="ghost" onClick={() => onGoTo(issue)}>
                    {t('editor.publish.goTo')}
                  </Button>
                </li>
              ))}
            </ul>
          </>
        )}
      </Sheet>

      <Sheet title={t('editor.publish.link')} bodyClassName="space-y-3 p-4">
        {isPublishedOnServer ? (
          <div className="flex flex-col gap-2 sm:flex-row">
            <code
              dir="ltr"
              className="min-w-0 flex-1 truncate rounded-control border border-rule bg-canvas px-3 py-2 text-meta"
            >
              {link}
            </code>
            <div className="flex gap-2">
              <Button
                size="sm"
                onClick={() => {
                  void navigator.clipboard
                    ?.writeText(link)
                    .then(() => toast({ title: t('editor.publish.copied') }));
                }}
              >
                <Copy aria-hidden="true" className="size-4" />
                {t('editor.publish.copy')}
              </Button>
              <Button asChild size="sm" variant="ghost">
                <Link to={`/p/${draft.id}`} target="_blank" rel="noopener">
                  <ExternalLink aria-hidden="true" className="size-4" />
                  {t('editor.preview')}
                </Link>
              </Button>
            </div>
          </div>
        ) : (
          <p className="text-sm text-ink-muted">{t('editor.publish.linkUnavailable')}</p>
        )}
        <Notice tone="info">{t('editor.publish.publishUnavailable')}</Notice>
        <Button variant="primary" disabled>
          {t('editor.publish.publish')}
        </Button>
      </Sheet>
    </div>
  );
}
