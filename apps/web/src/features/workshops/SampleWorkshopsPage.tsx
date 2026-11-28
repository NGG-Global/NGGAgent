import { CalendarDays, Plus, TriangleAlert } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Badge, RefCode, SampleTag } from '../../components/ui/Badge';
import type { Tone } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { SegmentedControl } from '../../components/ui/Choice';
import { Field, Select, TextInput } from '../../components/ui/Field';
import { PageHeader, Sheet } from '../../components/ui/Layout';
import { Notice } from '../../components/ui/Notice';
import { Dialog } from '../../components/ui/Overlay';
import { EmptyState } from '../../components/ui/States';
import { Table, Td, Th, THead, Tr } from '../../components/ui/Table';
import { useToast } from '../../components/ui/toast-context';
import { useI18n } from '../../i18n/context';
import { formatDateTime } from '../../lib/format';
import { usePageTitle } from '../../lib/use-page-title';
import { FREE_TIER_CONCURRENCY_LIMIT, SAMPLE_WORKSHOPS } from '../../sample-data';
import type { SampleWorkshop } from '../../sample-data';
import { useStudioSimulations } from '../simulations/use-studio-simulations';

type Filter = 'upcoming' | 'live' | 'completed';
const TONE: Record<SampleWorkshop['status'], Tone> = {
  scheduled: 'info',
  live: 'accent',
  completed: 'neutral',
};
const matches = (workshop: SampleWorkshop, filter: Filter) =>
  filter === 'upcoming'
    ? workshop.status === 'scheduled'
    : filter === 'live'
      ? workshop.status === 'live'
      : workshop.status === 'completed';

interface FormState {
  name: string;
  client: string;
  simulation: string;
  date: string;
  time: string;
  participants: string;
}

const EMPTY_FORM: FormState = {
  name: '',
  client: '',
  simulation: '',
  date: '',
  time: '09:00',
  participants: '8',
};

/** Demo mode (no sign-in): sample workshops, labelled as such. */
export function SampleWorkshopsPage() {
  const { t, locale } = useI18n();
  usePageTitle(t('workshops.title'));
  const toast = useToast();
  const simulations = useStudioSimulations();
  const [workshops, setWorkshops] = useState<SampleWorkshop[]>([...SAMPLE_WORKSHOPS]);
  const [filter, setFilter] = useState<Filter>('upcoming');
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [submitted, setSubmitted] = useState(false);

  const published =
    simulations.status === 'success'
      ? simulations.data.filter((row) => row.status === 'published' && row.source !== 'browser')
      : [];
  const visible = useMemo(
    () => workshops.filter((workshop) => matches(workshop, filter)),
    [workshops, filter],
  );
  const participants = Number(form.participants);
  const errors = {
    name: form.name.trim() === '' ? t('editor.validation.required') : undefined,
    simulation: form.simulation === '' ? t('editor.validation.required') : undefined,
    date: form.date === '' ? t('editor.validation.required') : undefined,
    participants:
      !Number.isInteger(participants) || participants < 1 || participants > 40
        ? t('editor.validation.range', { min: 1, max: 40 })
        : undefined,
  };
  const shown = (key: keyof typeof errors) => (submitted ? errors[key] : undefined);
  const set = (key: keyof FormState) => (value: string) =>
    setForm((current) => ({ ...current, [key]: value }));

  function create() {
    setSubmitted(true);
    if (Object.values(errors).some(Boolean)) return;
    const simulation = published.find((row) => row.id === form.simulation);
    setWorkshops((current) => [
      {
        id: `ws-local-${Date.now()}`,
        reference: `WS-${String(21 + current.length - SAMPLE_WORKSHOPS.length).padStart(3, '0')}`,
        name: form.name.trim(),
        clientName: form.client.trim() || simulation?.clientName || '—',
        simulationTitle: simulation?.title ?? '',
        startsAt: new Date(`${form.date}T${form.time || '09:00'}`).toISOString(),
        enrolled: 0,
        capacity: participants,
        status: 'scheduled',
      },
      ...current,
    ]);
    setFilter('upcoming');
    setOpen(false);
    setForm(EMPTY_FORM);
    setSubmitted(false);
    toast({
      title: t('workshops.create.created'),
      description: t('workshops.create.createdDescription'),
      tone: 'info',
    });
  }

  return (
    <>
      <PageHeader
        title={t('workshops.title')}
        description={t('workshops.description')}
        meta={<SampleTag detail={t('workshops.sampleNotice')} />}
        actions={
          <Button variant="primary" onClick={() => setOpen(true)}>
            <Plus aria-hidden="true" className="size-4" />
            {t('workshops.new')}
          </Button>
        }
      />

      <div className="mb-3">
        <SegmentedControl<Filter>
          legend={t('workshops.filterLabel')}
          value={filter}
          onChange={setFilter}
          options={(['upcoming', 'live', 'completed'] as const).map((value) => ({
            value,
            label: t(`workshops.filters.${value}`),
            count: workshops.filter((workshop) => matches(workshop, value)).length,
          }))}
        />
      </div>

      <Sheet>
        {visible.length === 0 ? (
          <EmptyState
            icon={CalendarDays}
            title={t('workshops.emptyTitle')}
            description={t('workshops.emptyDescription')}
          />
        ) : (
          <Table label={t('workshops.register')}>
            <THead>
              <Th className="w-20">{t('workshops.columns.reference')}</Th>
              <Th>{t('workshops.columns.name')}</Th>
              <Th className="hidden lg:table-cell">{t('workshops.columns.simulation')}</Th>
              <Th>{t('workshops.columns.when')}</Th>
              <Th className="text-end">{t('workshops.columns.participants')}</Th>
              <Th className="hidden sm:table-cell">{t('workshops.columns.status')}</Th>
            </THead>
            <tbody>
              {visible.map((workshop) => {
                const overCapacity = workshop.capacity > FREE_TIER_CONCURRENCY_LIMIT;
                return (
                  <Tr key={workshop.id}>
                    <Td className="align-top">
                      <RefCode>{workshop.reference}</RefCode>
                    </Td>
                    <Td className="min-w-36 align-top sm:min-w-48">
                      <p className="font-medium">{workshop.name}</p>
                      <p className="text-meta text-ink-subtle">{workshop.clientName}</p>
                    </Td>
                    <Td className="hidden align-top text-ink-muted lg:table-cell">
                      {workshop.simulationTitle}
                    </Td>
                    <Td className="whitespace-nowrap align-top tabular-nums text-ink-muted">
                      {formatDateTime(workshop.startsAt, locale)}
                    </Td>
                    <Td className="align-top text-end">
                      <span className="tabular-nums">
                        {t('workshops.capacity', {
                          enrolled: workshop.enrolled,
                          capacity: workshop.capacity,
                        })}
                      </span>
                      {overCapacity && (
                        <p
                          className="mt-0.5 inline-flex items-center gap-1 text-meta font-medium text-warning"
                          title={t('workshops.capacityWarning', {
                            limit: FREE_TIER_CONCURRENCY_LIMIT,
                          })}
                        >
                          <TriangleAlert aria-hidden="true" className="size-3.5" />
                          {t('workshops.capacityShort')}
                        </p>
                      )}
                    </Td>
                    <Td className="hidden align-top sm:table-cell">
                      <Badge tone={TONE[workshop.status]}>
                        {t(`status.workshop.${workshop.status}`)}
                      </Badge>
                    </Td>
                  </Tr>
                );
              })}
            </tbody>
          </Table>
        )}
      </Sheet>
      <p className="mt-3 flex items-start gap-1.5 text-meta text-ink-on-canvas">
        <TriangleAlert aria-hidden="true" className="mt-0.5 size-3.5 shrink-0 text-warning" />
        {t('workshops.capacityWarning', { limit: FREE_TIER_CONCURRENCY_LIMIT })}
      </p>

      <Dialog
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          if (!next) {
            setForm(EMPTY_FORM);
            setSubmitted(false);
          }
        }}
        title={t('workshops.create.title')}
        description={t('workshops.create.description')}
        footer={
          <>
            <Button variant="ghost" onClick={() => setOpen(false)}>
              {t('common.cancel')}
            </Button>
            <Button variant="primary" onClick={create}>
              {t('workshops.create.submit')}
            </Button>
          </>
        }
      >
        <div className="space-y-5">
          <Field label={t('workshops.create.name')} error={shown('name')}>
            {({ id, describedBy, invalid }) => (
              <TextInput
                id={id}
                value={form.name}
                maxLength={120}
                onChange={(e) => set('name')(e.target.value)}
                aria-describedby={describedBy}
                invalid={invalid}
              />
            )}
          </Field>
          <Field label={t('workshops.create.simulation')} error={shown('simulation')}>
            {({ id, describedBy, invalid }) => (
              <Select
                id={id}
                value={form.simulation}
                onChange={(e) => set('simulation')(e.target.value)}
                aria-describedby={describedBy}
                invalid={invalid}
              >
                <option value="" disabled>
                  {t('workshops.create.simulationPlaceholder')}
                </option>
                {published.map((row) => (
                  <option key={row.id} value={row.id}>
                    {row.reference} · {row.title}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label={t('workshops.create.client')} optional>
            {({ id }) => (
              <TextInput
                id={id}
                value={form.client}
                maxLength={120}
                onChange={(e) => set('client')(e.target.value)}
              />
            )}
          </Field>
          <div className="grid gap-5 sm:grid-cols-2">
            <Field label={t('workshops.create.date')} error={shown('date')}>
              {({ id, describedBy, invalid }) => (
                <TextInput
                  id={id}
                  type="date"
                  value={form.date}
                  onChange={(e) => set('date')(e.target.value)}
                  aria-describedby={describedBy}
                  invalid={invalid}
                />
              )}
            </Field>
            <Field label={t('workshops.create.time')}>
              {({ id }) => (
                <TextInput
                  id={id}
                  type="time"
                  value={form.time}
                  onChange={(e) => set('time')(e.target.value)}
                />
              )}
            </Field>
          </div>
          <Field
            label={t('workshops.create.participants')}
            hint={t('workshops.create.participantsHint')}
            error={shown('participants')}
          >
            {({ id, describedBy, invalid }) => (
              <TextInput
                id={id}
                type="number"
                inputMode="numeric"
                min={1}
                max={40}
                value={form.participants}
                onChange={(e) => set('participants')(e.target.value)}
                aria-describedby={describedBy}
                invalid={invalid}
                className="max-w-40 tabular-nums"
              />
            )}
          </Field>
          {participants > FREE_TIER_CONCURRENCY_LIMIT && participants <= 40 && (
            <Notice tone="warning">
              {t('workshops.capacityWarning', { limit: FREE_TIER_CONCURRENCY_LIMIT })}
            </Notice>
          )}
        </div>
      </Dialog>
    </>
  );
}
