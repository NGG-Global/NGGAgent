import { ImageUp, Trash2 } from 'lucide-react';
import { useRef, useState } from 'react';
import type { ChangeEvent } from 'react';
import { BRANDING_LIMITS, NGG_BRAND_COLOR, accessibleAccent } from '@ngg/shared';
import type { Membership, OrganizationBranding, UpdateBrandingRequest } from '@ngg/shared';
import { Button } from '../../components/ui/Button';
import { CharacterCount, Field, Select, TextArea, TextInput } from '../../components/ui/Field';
import { Sheet } from '../../components/ui/Layout';
import { Notice } from '../../components/ui/Notice';
import { ErrorState, SkeletonRows } from '../../components/ui/States';
import { useToast } from '../../components/ui/toast-context';
import { useI18n } from '../../i18n/context';
import { brandingApi, toApiRequestError } from '../../lib/api';
import { isolateLtr } from '../../lib/format';
import { useApiQuery } from '../../lib/use-api-query';
import { accentStyle } from '../participant/branding';

const HEX = /^#[0-9a-f]{6}$/i;

interface Form {
  displayName: string;
  primaryColor: string;
  welcomeMessage: string;
  completionMessage: string;
  retention: string;
}

function toForm(branding: OrganizationBranding): Form {
  return {
    displayName: branding.displayName ?? '',
    primaryColor: branding.primaryColor ?? '',
    welcomeMessage: branding.welcomeMessage ?? '',
    completionMessage: branding.completionMessage ?? '',
    retention:
      branding.transcriptRetentionDays === null ? '' : String(branding.transcriptRetentionDays),
  };
}

const orNull = (value: string) => (value.trim() === '' ? null : value.trim());

/**
 * What participants see of the organisation: name, logo, colour, and the messages before and
 * after a conversation, plus how long transcripts are kept. Organisation administrators edit it;
 * other members see it. Without branding, participants see NGG's identity.
 */
export function BrandingPanel({ memberships }: { memberships: Membership[] }) {
  const { t } = useI18n();
  const [organizationId, setOrganizationId] = useState(
    () => (memberships.find((m) => m.role === 'org_admin') ?? memberships[0])?.organizationId ?? '',
  );
  const query = useApiQuery(`branding:${organizationId}`, (signal) =>
    brandingApi.get(organizationId, signal),
  );

  return (
    <div className="space-y-4">
      {memberships.length > 1 && (
        <Field label={t('settings.branding.organization')}>
          {({ id }) => (
            <Select
              id={id}
              value={organizationId}
              onChange={(event) => setOrganizationId(event.target.value)}
            >
              {memberships.map((membership) => (
                <option key={membership.organizationId} value={membership.organizationId}>
                  {membership.name}
                </option>
              ))}
            </Select>
          )}
        </Field>
      )}
      {query.status === 'loading' && <SkeletonRows rows={4} label={t('common.loading')} />}
      {query.status === 'error' && <ErrorState error={query.error} onRetry={query.reload} />}
      {query.status === 'success' && (
        <BrandingForm key={organizationId} initial={query.data} organizationId={organizationId} />
      )}
    </div>
  );
}

function BrandingForm({
  initial,
  organizationId,
}: {
  initial: OrganizationBranding;
  organizationId: string;
}) {
  const { t } = useI18n();
  const toast = useToast();
  const [branding, setBranding] = useState(initial);
  const [form, setForm] = useState<Form>(() => toForm(initial));
  const [busy, setBusy] = useState<'save' | 'logo' | 'remove' | null>(null);
  const [touched, setTouched] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const editable = branding.canEdit;
  const dirty = JSON.stringify(form) !== JSON.stringify(toForm(branding));

  const colorError =
    touched && form.primaryColor.trim() !== '' && !HEX.test(form.primaryColor.trim())
      ? t('settings.branding.colorInvalid')
      : undefined;
  const retentionValue = form.retention.trim() === '' ? null : Number(form.retention);
  const retentionError =
    touched &&
    retentionValue !== null &&
    (!Number.isInteger(retentionValue) ||
      retentionValue < BRANDING_LIMITS.retentionMinDays ||
      retentionValue > branding.platformRetentionDays)
      ? t('settings.branding.retentionInvalid', {
          min: BRANDING_LIMITS.retentionMinDays,
          max: branding.platformRetentionDays,
        })
      : undefined;
  const color = HEX.test(form.primaryColor.trim()) ? form.primaryColor.trim().toLowerCase() : null;
  const accent = color ? accessibleAccent(color) : null;

  const set = (key: keyof Form) => (event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setForm((current) => ({ ...current, [key]: event.target.value }));

  async function save() {
    setTouched(true);
    if (form.primaryColor.trim() !== '' && !HEX.test(form.primaryColor.trim())) return;
    if (
      retentionValue !== null &&
      (!Number.isInteger(retentionValue) ||
        retentionValue < BRANDING_LIMITS.retentionMinDays ||
        retentionValue > branding.platformRetentionDays)
    ) {
      return;
    }
    const body: UpdateBrandingRequest = {
      displayName: orNull(form.displayName),
      primaryColor: color,
      welcomeMessage: orNull(form.welcomeMessage),
      completionMessage: orNull(form.completionMessage),
      transcriptRetentionDays: retentionValue,
    };
    setBusy('save');
    try {
      const next = await brandingApi.update(organizationId, body);
      setBranding(next);
      setForm(toForm(next));
      setTouched(false);
      toast({ title: t('settings.branding.saved') });
    } catch (caught) {
      toast({ title: t(`errors.${toApiRequestError(caught).code}`), tone: 'error' });
    } finally {
      setBusy(null);
    }
  }

  async function upload(file: File) {
    if (file.size > BRANDING_LIMITS.logoMaxBytes) {
      toast({ title: t('settings.branding.logoTooLarge'), tone: 'error' });
      return;
    }
    if (!(BRANDING_LIMITS.logoTypes as readonly string[]).includes(file.type)) {
      toast({ title: t('settings.branding.logoType'), tone: 'error' });
      return;
    }
    setBusy('logo');
    try {
      setBranding(await brandingApi.uploadLogo(organizationId, file));
      toast({ title: t('settings.branding.logoSaved') });
    } catch (caught) {
      toast({ title: t(`errors.${toApiRequestError(caught).code}`), tone: 'error' });
    } finally {
      setBusy(null);
    }
  }

  async function removeLogo() {
    setBusy('remove');
    try {
      setBranding(await brandingApi.deleteLogo(organizationId));
    } catch (caught) {
      toast({ title: t(`errors.${toApiRequestError(caught).code}`), tone: 'error' });
    } finally {
      setBusy(null);
    }
  }

  return (
    <Sheet
      title={t('settings.branding.title', { name: branding.organizationName })}
      bodyClassName="space-y-5 p-4 sm:p-5"
    >
      <p className="text-sm text-ink-muted">{t('settings.branding.description')}</p>
      {!editable && <Notice tone="info">{t('settings.branding.readOnly')}</Notice>}

      <Field
        label={t('settings.branding.displayName')}
        hint={t('settings.branding.displayNameHint')}
        optional
      >
        {({ id, describedBy }) => (
          <TextInput
            id={id}
            aria-describedby={describedBy}
            value={form.displayName}
            maxLength={BRANDING_LIMITS.displayNameMax}
            disabled={!editable}
            onChange={set('displayName')}
          />
        )}
      </Field>

      <div className="space-y-2">
        <p className="text-sm font-medium">{t('settings.branding.logo')}</p>
        <p className="text-meta text-ink-muted">
          {t('settings.branding.logoHint', {
            size: isolateLtr(`${BRANDING_LIMITS.logoMaxBytes / 1024} KB`),
          })}
        </p>
        <div className="flex flex-wrap items-center gap-3">
          <div className="grid h-14 w-40 place-items-center rounded-control border border-rule bg-sheet p-2">
            {branding.hasLogo ? (
              <img
                src={brandingApi.logoUrl(organizationId, branding.logoUpdatedAt)}
                alt={t('settings.branding.logoPreview')}
                className="max-h-10 w-auto max-w-full object-contain"
              />
            ) : (
              <span className="text-meta text-ink-subtle">{t('settings.branding.noLogo')}</span>
            )}
          </div>
          {editable && (
            <>
              <input
                ref={fileInput}
                type="file"
                accept={BRANDING_LIMITS.logoTypes.join(',')}
                className="sr-only"
                tabIndex={-1}
                aria-hidden="true"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  event.target.value = '';
                  if (file) void upload(file);
                }}
              />
              <Button
                size="sm"
                loading={busy === 'logo'}
                disabled={busy !== null}
                onClick={() => fileInput.current?.click()}
              >
                <ImageUp aria-hidden="true" className="size-4" />
                {branding.hasLogo
                  ? t('settings.branding.replaceLogo')
                  : t('settings.branding.uploadLogo')}
              </Button>
              {branding.hasLogo && (
                <Button
                  size="sm"
                  variant="ghost"
                  loading={busy === 'remove'}
                  disabled={busy !== null}
                  onClick={() => void removeLogo()}
                >
                  <Trash2 aria-hidden="true" className="size-4" />
                  {t('settings.branding.removeLogo')}
                </Button>
              )}
            </>
          )}
        </div>
      </div>

      <Field
        label={t('settings.branding.color')}
        hint={t('settings.branding.colorHint')}
        error={colorError}
        optional
      >
        {({ id, describedBy, invalid }) => (
          <div className="flex flex-wrap items-center gap-3">
            <input
              type="color"
              aria-label={t('settings.branding.colorPicker')}
              value={color ?? NGG_BRAND_COLOR}
              disabled={!editable}
              className="h-10 w-12 shrink-0 cursor-pointer rounded-control border border-field bg-sheet p-1 disabled:cursor-default"
              onChange={(event) =>
                setForm((current) => ({ ...current, primaryColor: event.target.value }))
              }
            />
            <div className="w-36">
              <TextInput
                id={id}
                aria-describedby={describedBy}
                invalid={invalid}
                dir="ltr"
                value={form.primaryColor}
                placeholder={t('settings.branding.colorPlaceholder')}
                maxLength={7}
                disabled={!editable}
                className="font-mono"
                onChange={set('primaryColor')}
              />
            </div>
            {form.primaryColor && editable && (
              <Button
                size="sm"
                variant="ghost"
                onClick={() => setForm((current) => ({ ...current, primaryColor: '' }))}
              >
                {t('settings.branding.colorReset')}
              </Button>
            )}
          </div>
        )}
      </Field>
      <div
        className="flex flex-wrap items-center gap-3 rounded-control border border-rule p-3"
        style={accentStyle(accent)}
        data-testid="branding-sample"
      >
        <Button size="sm" variant="primary" tabIndex={-1} aria-hidden="true">
          {t('settings.branding.sampleButton')}
        </Button>
        <p className="min-w-0 flex-1 text-meta text-ink-muted">
          {accent && color && accent !== color
            ? t('settings.branding.adjusted', { color: isolateLtr(accent.toUpperCase()) })
            : accent
              ? t('settings.branding.accessible')
              : t('settings.branding.defaultColor')}
        </p>
      </div>

      <Field
        label={t('settings.branding.welcome')}
        hint={t('settings.branding.welcomeHint')}
        optional
        aside={<CharacterCount value={form.welcomeMessage} max={BRANDING_LIMITS.messageMax} />}
      >
        {({ id, describedBy }) => (
          <TextArea
            id={id}
            aria-describedby={describedBy}
            value={form.welcomeMessage}
            maxLength={BRANDING_LIMITS.messageMax}
            disabled={!editable}
            onChange={set('welcomeMessage')}
          />
        )}
      </Field>
      <Field
        label={t('settings.branding.completion')}
        hint={t('settings.branding.completionHint')}
        optional
        aside={<CharacterCount value={form.completionMessage} max={BRANDING_LIMITS.messageMax} />}
      >
        {({ id, describedBy }) => (
          <TextArea
            id={id}
            aria-describedby={describedBy}
            value={form.completionMessage}
            maxLength={BRANDING_LIMITS.messageMax}
            disabled={!editable}
            onChange={set('completionMessage')}
          />
        )}
      </Field>
      <Field
        label={t('settings.branding.retention')}
        hint={t('settings.branding.retentionHint', { days: branding.platformRetentionDays })}
        error={retentionError}
        optional
      >
        {({ id, describedBy, invalid }) => (
          <div className="w-36">
            <TextInput
              id={id}
              aria-describedby={describedBy}
              invalid={invalid}
              type="number"
              inputMode="numeric"
              min={BRANDING_LIMITS.retentionMinDays}
              max={branding.platformRetentionDays}
              value={form.retention}
              disabled={!editable}
              className="tabular-nums"
              onChange={set('retention')}
            />
          </div>
        )}
      </Field>

      {editable && (
        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-rule pt-4">
          <Button
            variant="ghost"
            disabled={!dirty || busy !== null}
            onClick={() => {
              setForm(toForm(branding));
              setTouched(false);
            }}
          >
            {t('common.cancel')}
          </Button>
          <Button
            variant="primary"
            disabled={!dirty || busy !== null}
            loading={busy === 'save'}
            onClick={() => void save()}
          >
            {t('common.save')}
          </Button>
        </div>
      )}
    </Sheet>
  );
}
