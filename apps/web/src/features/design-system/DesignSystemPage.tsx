import { Inbox, Pencil, Trash2 } from 'lucide-react';
import { useState } from 'react';
import type { ReactNode } from 'react';
import { Wordmark } from '../../app/Wordmark';
import { MeterList } from '../../components/charts/MeterList';
import { ColumnChart } from '../../components/charts/ColumnChart';
import { SummaryStrip } from '../../components/charts/SummaryStrip';
import { TrendChart } from '../../components/charts/TrendChart';
import { Composer } from '../../components/conversation/Composer';
import { Transcript, TypingRow } from '../../components/conversation/Transcript';
import { Badge, RefCode, SampleTag } from '../../components/ui/Badge';
import { Button, IconButton } from '../../components/ui/Button';
import { Checkbox, SegmentedControl, Switch } from '../../components/ui/Choice';
import { Field, Select, TextInput } from '../../components/ui/Field';
import { FileDropzone } from '../../components/ui/FileDropzone';
import type { SelectedFile } from '../../components/ui/FileDropzone';
import { PageHeader, Sheet } from '../../components/ui/Layout';
import { ActionMenu } from '../../components/ui/Menu';
import { Notice } from '../../components/ui/Notice';
import { ConfirmDialog } from '../../components/ui/Overlay';
import { EmptyState, InlineSpinner, SkeletonRows } from '../../components/ui/States';
import { TabPanel, Tabs } from '../../components/ui/Tabs';
import { useToast } from '../../components/ui/toast-context';
import { useI18n } from '../../i18n/context';
import { contrastRatio } from '../../lib/contrast';
import { isolateLtr } from '../../lib/format';
import { usePageTitle } from '../../lib/use-page-title';

const WHITE = '#FFFFFF';
const SURFACE = '#F5F5F7';

const BRAND = [
  { token: 'magenta-500', hex: '#EC008C', role: 'Primary · focus, highlights, large marks' },
  { token: 'plum-900', hex: '#241C35', role: 'Deep plum · navigation field, ink' },
  { token: 'ink-subtle', hex: '#71717A', role: 'Neutral · meta text on white only' },
  { token: 'canvas', hex: '#F5F5F7', role: 'Surface · page ground' },
  { token: 'sheet', hex: '#FFFFFF', role: 'White · sheets and controls' },
] as const;

const DERIVED = [
  {
    token: 'accent (magenta-600)',
    hex: '#C4006F',
    role: 'Text and filled buttons (brand 500 is 4.25:1 on white)',
  },
  { token: 'accent-hover (magenta-700)', hex: '#A3005D', role: 'Hover and pressed' },
  { token: 'ink-muted', hex: '#52525B', role: 'Secondary text on any light ground' },
  {
    token: 'ink-on-canvas',
    hex: '#5F5F68',
    role: 'Secondary text on canvas (brand neutral is 4.44:1 there)',
  },
  { token: 'field', hex: '#8E8E96', role: 'Form control borders (≥3:1)' },
  { token: 'rail-accent (magenta-300)', hex: '#FF66B8', role: 'Active marker on the plum field' },
  { token: 'data (plum-500)', hex: '#5E4B8B', role: 'Single data series' },
  { token: 'highlight (magenta-50)', hex: '#FDF0F7', role: 'Cited evidence background' },
] as const;

const TYPE_SCALE = [
  {
    name: 'Figure · 48/56 semibold',
    className: 'text-5xl font-semibold leading-[56px]',
    sample: '74',
  },
  { name: 'Title · 20/32 semibold', className: 'text-xl font-semibold', sample: null },
  { name: 'Section · 15/24 semibold', className: 'text-[15px] font-semibold', sample: null },
  { name: 'Reading · 15/28 regular', className: 'text-[15px] leading-7', sample: null },
  { name: 'Body · 14/20 regular', className: 'text-sm', sample: null },
  { name: 'Meta · 13/20 medium', className: 'text-meta font-medium text-ink-muted', sample: null },
] as const;

function Ratio({ fg, bg }: { fg: string; bg: string }) {
  const ratio = contrastRatio(fg, bg);
  const pass = ratio >= 4.5 ? 'AA' : ratio >= 3 ? 'AA large / UI' : 'decorative';
  return (
    <span className="tabular-nums">
      {ratio.toFixed(2)}:1 <span className="text-ink-subtle">({pass})</span>
    </span>
  );
}

function Swatch({ token, hex, role }: { token: string; hex: string; role: string }) {
  const { t } = useI18n();
  return (
    <li className="flex items-start gap-3 py-3">
      <span
        aria-hidden="true"
        className="size-10 shrink-0 rounded-control ring-1 ring-inset ring-rule-strong"
        style={{ backgroundColor: hex }}
      />
      <div className="min-w-0 flex-1 text-sm">
        <p className="font-medium" dir="ltr">
          <span className="font-semibold">{token}</span> · {hex}
        </p>
        <p className="text-meta text-ink-muted" dir="ltr">
          {role}
        </p>
        <p className="mt-1 flex flex-wrap gap-x-4 text-meta">
          <span>
            {t('designSystem.onWhite')}: <Ratio fg={hex} bg={WHITE} />
          </span>
          <span>
            {t('designSystem.onSurface')}: <Ratio fg={hex} bg={SURFACE} />
          </span>
        </p>
      </div>
    </li>
  );
}

function Specimen({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="space-y-3 border-b border-rule px-4 py-5 last:border-b-0 sm:px-5">
      <h3 className="text-meta font-semibold text-ink-muted">{title}</h3>
      {children}
    </div>
  );
}

export function DesignSystemPage() {
  const { t, messages } = useI18n();
  usePageTitle(t('designSystem.title'));
  const toast = useToast();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [switchOn, setSwitchOn] = useState(true);
  const [checked, setChecked] = useState(true);
  const [segment, setSegment] = useState<'a' | 'b' | 'c'>('a');
  const [tab, setTab] = useState<'one' | 'two'>('one');
  const [files, setFiles] = useState<SelectedFile[]>([
    { id: 'sample', name: 'מדיניות-משוב.pdf', size: 482_000 },
  ]);
  const [draft, setDraft] = useState('');

  return (
    <>
      <PageHeader title={t('designSystem.title')} description={t('designSystem.description')} />
      <div className="space-y-6">
        <Sheet title={t('designSystem.sections.logo')} bodyClassName="p-4 sm:p-5">
          <p className="mb-4 max-w-[65ch] text-sm text-ink-muted">{t('designSystem.logoIntro')}</p>
          <div className="grid gap-4 sm:grid-cols-2">
            <figure className="min-w-0 space-y-2">
              <div className="flex h-20 items-center justify-center rounded-control bg-rail">
                <Wordmark tone="rail" />
              </div>
              <figcaption className="text-meta text-ink-muted">
                {t('designSystem.logoOnRail')}
              </figcaption>
            </figure>
            <figure className="min-w-0 space-y-2">
              <div className="flex h-20 items-center justify-center rounded-control border border-rule bg-sheet">
                <Wordmark />
              </div>
              <figcaption className="text-meta text-ink-muted">
                {t('designSystem.logoOnWhite')}
              </figcaption>
            </figure>
          </div>
        </Sheet>

        <Sheet title={t('designSystem.sections.color')} bodyClassName="p-4 sm:p-5">
          <p className="mb-2 max-w-[65ch] text-sm text-ink-muted">{t('designSystem.colorIntro')}</p>
          <div className="grid gap-x-8 lg:grid-cols-2">
            <div>
              <h3 className="mt-3 text-meta font-semibold text-ink-muted">
                {t('designSystem.brand')}
              </h3>
              <ul className="divide-y divide-rule">
                {BRAND.map((swatch) => (
                  <Swatch key={swatch.token} {...swatch} />
                ))}
              </ul>
            </div>
            <div>
              <h3 className="mt-3 text-meta font-semibold text-ink-muted">
                {t('designSystem.derived')}
              </h3>
              <ul className="divide-y divide-rule">
                {DERIVED.map((swatch) => (
                  <Swatch key={swatch.token} {...swatch} />
                ))}
              </ul>
            </div>
          </div>
        </Sheet>

        <Sheet title={t('designSystem.sections.type')} bodyClassName="p-4 sm:p-5">
          <p className="mb-4 max-w-[65ch] text-sm text-ink-muted">{t('designSystem.typeIntro')}</p>
          <ul className="divide-y divide-rule">
            {TYPE_SCALE.map((step) => (
              <li
                key={step.name}
                className="grid gap-1 py-3 sm:grid-cols-[14rem_minmax(0,1fr)] sm:items-baseline"
              >
                <span dir="ltr" className="text-meta text-ink-subtle sm:text-start">
                  {step.name}
                </span>
                <span className={step.className}>
                  {step.sample ?? t('designSystem.typeSample')}
                </span>
              </li>
            ))}
          </ul>
        </Sheet>

        <Sheet
          title={t('designSystem.sections.spacing')}
          bodyClassName="grid gap-6 p-4 sm:grid-cols-3 sm:p-5"
        >
          <div className="space-y-2">
            {[4, 8, 12, 16, 24, 32].map((size) => (
              <div key={size} className="flex items-center gap-3 text-meta">
                <span className="h-2 rounded-full bg-plum-200" style={{ width: size * 2 }} />
                <span className="tabular-nums text-ink-muted" dir="ltr">
                  {size}px
                </span>
              </div>
            ))}
          </div>
          <div className="flex items-end gap-3 text-meta text-ink-muted" dir="ltr">
            <span className="grid size-14 place-items-center rounded-control border border-field">
              6
            </span>
            <span className="grid size-14 place-items-center rounded-sheet border border-field">
              10
            </span>
            <span className="grid size-14 place-items-center rounded-dialog border border-field">
              14
            </span>
          </div>
          <div
            className="rounded-sheet bg-sheet p-4 text-meta text-ink-muted shadow-overlay"
            dir="ltr"
          >
            shadow-overlay: dialogs, menus, toasts only
          </div>
        </Sheet>

        <Sheet title={t('designSystem.sections.components')}>
          <Specimen title="Button">
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="primary">{t('editor.save.now')}</Button>
              <Button>{t('common.cancel')}</Button>
              <Button variant="ghost">{t('editor.tabs.preview')}</Button>
              <Button variant="danger">{t('editor.leave.confirm')}</Button>
              <Button variant="primary" loading>
                {t('editor.save.now')}
              </Button>
              <Button variant="primary" disabled>
                {t('simulations.create.submit')}
              </Button>
              <IconButton
                label={t('simulations.actions.edit')}
                icon={<Pencil />}
                variant="secondary"
              />
              <ActionMenu
                label={t('columns.actions')}
                actions={[
                  {
                    label: t('simulations.actions.edit'),
                    icon: <Pencil />,
                    onSelect: () => undefined,
                  },
                  {
                    label: t('upload.remove', { name: '…' }),
                    icon: <Trash2 />,
                    onSelect: () => undefined,
                    disabled: true,
                    hint: t('common.phase', { phase: 3 }),
                  },
                ]}
              />
            </div>
          </Specimen>
          <Specimen title="Field">
            <div className="grid gap-5 md:grid-cols-3">
              <Field label={t('designSystem.sampleField')} hint={t('designSystem.sampleHint')}>
                {({ id, describedBy }) => (
                  <TextInput id={id} defaultValue="שיחת משוב" aria-describedby={describedBy} />
                )}
              </Field>
              <Field label={t('designSystem.sampleField')} error={t('designSystem.sampleError')}>
                {({ id, describedBy, invalid }) => (
                  <TextInput id={id} aria-describedby={describedBy} invalid={invalid} />
                )}
              </Field>
              <Field label={t('editor.general.category')}>
                {({ id }) => (
                  <Select id={id} defaultValue="managerial-feedback">
                    <option value="managerial-feedback">
                      {t('categories.managerial-feedback')}
                    </option>
                    <option value="sales">{t('categories.sales')}</option>
                  </Select>
                )}
              </Field>
            </div>
          </Specimen>
          <Specimen title="Choice">
            <div className="grid gap-5 md:grid-cols-3">
              <Switch
                label={t('designSystem.sampleField')}
                description={t('designSystem.sampleHint')}
                checked={switchOn}
                onCheckedChange={setSwitchOn}
              />
              <Checkbox
                label={t('designSystem.sampleField')}
                description={t('designSystem.sampleHint')}
                checked={checked}
                onCheckedChange={setChecked}
              />
              <SegmentedControl
                legend={t('simulations.filterLabel')}
                value={segment}
                onChange={setSegment}
                options={[
                  { value: 'a', label: t('simulations.filters.all'), count: 3 },
                  { value: 'b', label: t('simulations.filters.draft'), count: 1 },
                  { value: 'c', label: t('simulations.filters.published'), count: 2 },
                ]}
              />
            </div>
          </Specimen>
          <Specimen title="Tabs">
            <Tabs
              value={tab}
              onValueChange={setTab}
              label="Tabs"
              items={[
                { value: 'one', label: t('editor.tabs.general') },
                { value: 'two', label: t('editor.tabs.character'), badge: 2, badgeTone: 'danger' },
              ]}
            >
              <TabPanel value="one" className="pt-3 text-sm text-ink-muted">
                {t('editor.general.descriptionHint')}
              </TabPanel>
              <TabPanel value="two" className="pt-3 text-sm text-ink-muted">
                {t('editor.character.intro')}
              </TabPanel>
            </Tabs>
          </Specimen>
          <Specimen title={t('designSystem.states')}>
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone="info">{t('status.simulation.draft')}</Badge>
              <Badge tone="success">{t('status.simulation.published')}</Badge>
              <Badge tone="neutral">{t('status.simulation.archived')}</Badge>
              <Badge tone="accent">{t('status.workshop.live')}</Badge>
              <Badge tone="danger">{t('status.knowledge.failed')}</Badge>
              <SampleTag />
              <RefCode>SIM-001</RefCode>
              <InlineSpinner label={t('common.loading')} />
            </div>
            <div className="grid gap-3 md:grid-cols-2">
              <Notice tone="info">{t('providers.configureDescription')}</Notice>
              <Notice tone="sample">{t('knowledge.sampleNotice')}</Notice>
              <Notice tone="warning">{t('workshops.capacityWarning', { limit: 8 })}</Notice>
              <Notice tone="error" title={t('api.offline')}>
                {t('api.offlineDetail')}
              </Notice>
            </div>
          </Specimen>
          <Specimen title="Empty · Loading">
            <div className="grid gap-4 md:grid-cols-2">
              <div className="rounded-sheet border border-rule">
                <EmptyState
                  icon={Inbox}
                  title={t('knowledge.emptyTitle')}
                  description={t('knowledge.emptyDescription')}
                />
              </div>
              <div className="rounded-sheet border border-rule">
                <SkeletonRows rows={4} label={t('common.loading')} />
              </div>
            </div>
          </Specimen>
          <Specimen title="File upload">
            <div className="max-w-lg">
              <FileDropzone
                label={t('knowledge.create.files')}
                files={files}
                onChange={setFiles}
                rule={{
                  extensions: ['.pdf', '.docx', '.txt', '.md'],
                  maxBytes: 10 * 1024 * 1024,
                  maxFiles: 10,
                }}
              />
            </div>
          </Specimen>
          <Specimen title="Dialog · Toast">
            <div className="flex flex-wrap gap-2">
              <Button onClick={() => setDialogOpen(true)}>{t('designSystem.demoDialog')}</Button>
              <Button
                onClick={() =>
                  toast({
                    title: t('editor.save.saved'),
                    description: t('editor.save.browserDetail'),
                  })
                }
              >
                {t('designSystem.demoToast')}
              </Button>
            </div>
            <ConfirmDialog
              open={dialogOpen}
              onOpenChange={setDialogOpen}
              title={t('designSystem.demoDialogTitle')}
              description={t('designSystem.demoDialogDescription')}
              confirmLabel={t('simulations.create.submit')}
              onConfirm={() => setDialogOpen(false)}
            />
          </Specimen>
        </Sheet>

        <Sheet title={t('designSystem.sections.conversation')}>
          <Transcript
            label={t('conversation.transcript')}
            characterName="יואב כהן"
            highlighted={2}
            messages={[
              { role: 'character', content: 'היי, ראיתי שנקבעה לנו פגישה. הכול בסדר?' },
              {
                role: 'learner',
                content: 'אני מבין שזו תקופה לא פשוטה. מה קורה אצלך בזמן האחרון?',
              },
              { role: 'character', content: 'האמת היא שקשה לי להתרכז בחודשים האחרונים.' },
            ]}
            footer={<TypingRow characterName="יואב כהן" n={4} />}
          />
          <div className="border-t border-rule p-4">
            <Composer
              value={draft}
              onChange={setDraft}
              onSubmit={() => setDraft('')}
              disabled={false}
              sending={false}
            />
          </div>
        </Sheet>

        <Sheet
          title={t('designSystem.sections.data')}
          meta={<SampleTag />}
          bodyClassName="space-y-8 p-4 sm:p-5"
        >
          <SummaryStrip
            label={t('analytics.summary')}
            figures={[
              {
                label: t('analytics.figures.sessions'),
                value: '128',
                delta: { text: isolateLtr('+18'), direction: 'up', good: true },
              },
              {
                label: t('analytics.figures.average'),
                value: '71',
                delta: { text: isolateLtr('+3'), direction: 'up', good: true },
              },
              {
                label: t('analytics.figures.passRate'),
                value: '58%',
                delta: { text: isolateLtr('−2%'), direction: 'down', good: false },
              },
              {
                label: t('analytics.figures.duration'),
                value: t('analytics.minutesValue', { value: 10 }),
              },
            ]}
          />
          <MeterList
            label={t('analytics.criteriaTitle')}
            target={70}
            emphasisId="b"
            rows={[
              { id: 'a', label: 'משוב ספציפי והתנהגותי', value: 74 },
              { id: 'b', label: 'הקשבה ואמפתיה', value: 62 },
              { id: 'c', label: 'שאלות פתוחות', value: 81 },
            ]}
          />
          <div className="grid gap-8 xl:grid-cols-2 [&>*]:min-w-0">
            <TrendChart
              title={t('analytics.trendTitle')}
              data={[58, 61, 60, 64, 66, 65, 69, 72].map((value, index) => ({
                label: String(index + 1),
                value,
              }))}
              target={70}
              valueLabel={t('analytics.score')}
              categoryLabel={t('analytics.week')}
            />
            <ColumnChart
              title={t('analytics.distributionTitle')}
              data={[
                { label: '0-49', value: 4 },
                { label: '50-59', value: 9 },
                { label: '60-69', value: 17 },
                { label: '70-79', value: 21 },
                { label: '80-89', value: 11 },
                { label: '90-100', value: 3 },
              ]}
              valueLabel={t('analytics.count')}
              categoryLabel={t('analytics.bucket')}
            />
          </div>
        </Sheet>

        <Sheet title={t('designSystem.sections.conventions')} bodyClassName="p-4 sm:p-5">
          <ul className="list-disc space-y-2 ps-5 text-sm marker:text-magenta-500">
            {messages.designSystem.conventionsList.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </Sheet>
      </div>
    </>
  );
}
