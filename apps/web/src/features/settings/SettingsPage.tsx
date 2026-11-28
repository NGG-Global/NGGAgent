import { ArrowLeft, Palette } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { z } from 'zod';
import { LocaleSchema, SUPPORTED_LOCALES } from '@ngg/shared';
import { Button } from '../../components/ui/Button';
import { Field, Select, TextInput } from '../../components/ui/Field';
import { FactList, PageHeader, Sheet } from '../../components/ui/Layout';
import { TabPanel, Tabs } from '../../components/ui/Tabs';
import { useToast } from '../../components/ui/toast-context';
import { useI18n } from '../../i18n/context';
import { useHealth } from '../../lib/health-context';
import { useCreatorSession } from '../../lib/session-context';
import { readStorage, writeStorage } from '../../lib/storage';
import { usePageTitle } from '../../lib/use-page-title';
import { BrandingPanel } from './BrandingPanel';

const SETTINGS_KEY = 'ngg.studio.settings.v1';
const SettingsSchema = z.object({
  teamName: z.string().max(80),
  defaultLocale: LocaleSchema,
  timezone: z.enum(['jerusalem', 'utc']),
  weekStart: z.enum(['sunday', 'monday']),
});
type Settings = z.infer<typeof SettingsSchema>;
const DEFAULTS: Settings = {
  teamName: 'צוות הלמידה, NGG',
  defaultLocale: 'he',
  timezone: 'jerusalem',
  weekStart: 'sunday',
};

function loadSettings(): Settings {
  return (
    readStorage('local', SETTINGS_KEY, (value) => {
      const parsed = SettingsSchema.safeParse(value);
      return parsed.success ? parsed.data : null;
    }) ?? DEFAULTS
  );
}

export function SettingsPage() {
  const { t } = useI18n();
  usePageTitle(t('settings.title'));
  const toast = useToast();
  const health = useHealth();
  const { session } = useCreatorSession();
  const memberships = session?.memberships ?? [];
  const [tab, setTab] = useState<'general' | 'branding' | 'about'>('general');
  const [saved, setSaved] = useState<Settings>(loadSettings);
  const [form, setForm] = useState<Settings>(saved);
  const dirty = JSON.stringify(form) !== JSON.stringify(saved);

  function save() {
    writeStorage('local', SETTINGS_KEY, form);
    setSaved(form);
    toast({ title: t('settings.saved'), description: t('settings.savedDescription') });
  }

  return (
    <>
      <PageHeader title={t('settings.title')} description={t('settings.description')} />
      <Tabs
        value={tab}
        onValueChange={setTab}
        label={t('settings.tabsLabel')}
        items={[
          { value: 'general', label: t('settings.tabs.general') },
          // Branding is stored per organisation on the server (not in demo mode).
          ...(memberships.length > 0
            ? [{ value: 'branding' as const, label: t('settings.tabs.branding') }]
            : []),
          { value: 'about', label: t('settings.tabs.about') },
        ]}
      >
        <TabPanel value="general" className="max-w-2xl space-y-4">
          <Sheet bodyClassName="space-y-5 p-4 sm:p-5">
            <Field label={t('settings.orgName')} hint={t('settings.orgNameHint')}>
              {({ id, describedBy }) => (
                <TextInput
                  id={id}
                  value={form.teamName}
                  maxLength={80}
                  aria-describedby={describedBy}
                  onChange={(event) =>
                    setForm((current) => ({ ...current, teamName: event.target.value }))
                  }
                />
              )}
            </Field>
            <Field label={t('settings.defaultLocale')}>
              {({ id }) => (
                <Select
                  id={id}
                  value={form.defaultLocale}
                  onChange={(event) =>
                    setForm((current) => ({
                      ...current,
                      defaultLocale: LocaleSchema.parse(event.target.value),
                    }))
                  }
                >
                  {SUPPORTED_LOCALES.map((locale) => (
                    <option key={locale} value={locale}>
                      {t(`locales.${locale}`)}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <div className="grid gap-5 sm:grid-cols-2">
              <Field label={t('settings.timezone')}>
                {({ id }) => (
                  <Select
                    id={id}
                    value={form.timezone}
                    onChange={(event) =>
                      setForm((current) => ({
                        ...current,
                        timezone: event.target.value as Settings['timezone'],
                      }))
                    }
                  >
                    <option value="jerusalem">{t('settings.timezones.jerusalem')}</option>
                    <option value="utc">{t('settings.timezones.utc')}</option>
                  </Select>
                )}
              </Field>
              <Field label={t('settings.weekStart')}>
                {({ id }) => (
                  <Select
                    id={id}
                    value={form.weekStart}
                    onChange={(event) =>
                      setForm((current) => ({
                        ...current,
                        weekStart: event.target.value as Settings['weekStart'],
                      }))
                    }
                  >
                    <option value="sunday">{t('settings.weekStarts.sunday')}</option>
                    <option value="monday">{t('settings.weekStarts.monday')}</option>
                  </Select>
                )}
              </Field>
            </div>
            <div className="flex flex-wrap items-center justify-end gap-2 border-t border-rule pt-4">
              <p className="me-auto text-meta text-ink-muted">{t('settings.localNotice')}</p>
              <Button variant="ghost" disabled={!dirty} onClick={() => setForm(saved)}>
                {t('common.cancel')}
              </Button>
              <Button variant="primary" disabled={!dirty} onClick={save}>
                {t('common.save')}
              </Button>
            </div>
          </Sheet>
        </TabPanel>
        {memberships.length > 0 && (
          <TabPanel value="branding" className="max-w-2xl">
            <BrandingPanel memberships={memberships} />
          </TabPanel>
        )}
        <TabPanel value="about" className="max-w-2xl space-y-4">
          <Sheet bodyClassName="px-4">
            {health.status === 'success' ? (
              <FactList
                items={[
                  {
                    label: t('settings.version'),
                    value: (
                      <span dir="ltr" className="tabular-nums">
                        {health.data.version}
                      </span>
                    ),
                  },
                  {
                    label: t('settings.environment'),
                    value: t(`settings.environments.${health.data.environment}`),
                  },
                  { label: t('settings.mode'), value: t(`settings.modes.${health.data.mode}`) },
                ]}
              />
            ) : (
              <p className="py-3 text-sm text-ink-muted">
                {health.status === 'loading' ? t('common.loading') : t('api.offline')}
              </p>
            )}
          </Sheet>
          <Sheet bodyClassName="flex items-center justify-between gap-4 p-4">
            <div className="flex items-start gap-3">
              <Palette aria-hidden="true" className="mt-0.5 size-5 text-plum-500" />
              <div>
                <p className="font-medium">{t('settings.designSystem')}</p>
                <p className="text-meta text-ink-muted">{t('settings.designSystemDescription')}</p>
              </div>
            </div>
            <Button asChild size="sm">
              <Link to="/design-system">
                {t('settings.open')}
                <ArrowLeft aria-hidden="true" className="size-4 ltr:rotate-180" />
              </Link>
            </Button>
          </Sheet>
        </TabPanel>
      </Tabs>
    </>
  );
}
