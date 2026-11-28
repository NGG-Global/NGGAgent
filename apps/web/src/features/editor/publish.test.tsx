import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { ParticipantLink, PublishingState } from '@ngg/shared';
import { ToastProvider } from '../../components/ui/ToastProvider';
import { I18nProvider } from '../../i18n/I18nProvider';
import { stubFetch } from '../../test/fetch-stub';
import { PublishDialog } from './PublishDialog';

const SIM = '11111111-1111-4111-8111-111111111111';
const VERSION = '22222222-2222-4222-8222-222222222222';
const link: ParticipantLink = {
  id: '33333333-3333-4333-8333-333333333333',
  versionId: VERSION,
  version: 1,
  label: 'סדנה בדויה',
  expiresAt: '2026-12-12T10:00:00.000Z',
  maxSessions: 30,
  sessionsStarted: 0,
  status: 'active',
  createdAt: '2026-11-28T10:00:00.000Z',
};
const unpublished: PublishingState = { versions: [], links: [], draftChanged: true };
const published: PublishingState = {
  versions: [
    {
      id: VERSION,
      version: 1,
      status: 'published',
      title: 'שיחת משוב',
      publishedAt: '2026-11-28T10:00:00.000Z',
      sessions: 0,
    },
  ],
  links: [],
  draftChanged: false,
};

function renderDialog(props: Partial<Parameters<typeof PublishDialog>[0]> = {}) {
  return render(
    <I18nProvider initialLocale="he">
      <ToastProvider>
        <PublishDialog
          open
          onOpenChange={() => undefined}
          simulationId={SIM}
          getRevision={() => 4}
          dirty={false}
          issueCount={0}
          {...props}
        />
      </ToastProvider>
    </I18nProvider>,
  );
}

describe('publishing and participant links', () => {
  it('asks to save and complete the draft before publishing', async () => {
    stubFetch({ [`GET /api/studio/simulations/${SIM}/publishing`]: { body: unpublished } });
    renderDialog({ dirty: true });
    expect(await screen.findByText(/יש שינויים שלא נשמרו/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'פרסום גרסה 1' })).toBeDisabled();
  });

  it('publishes the saved revision, creates a link shown once, and revokes it', async () => {
    const fetchMock = stubFetch({
      [`GET /api/studio/simulations/${SIM}/publishing`]: { body: unpublished },
      [`POST /api/studio/simulations/${SIM}/publish`]: { status: 201, body: published },
      [`POST /api/studio/simulations/${SIM}/links`]: {
        status: 201,
        body: { link, url: `http://localhost/join/${'B'.repeat(43)}` },
      },
      [`POST /api/studio/simulations/${SIM}/links/${link.id}/revoke`]: {
        body: { ...published, links: [{ ...link, status: 'revoked' }] },
      },
    });
    renderDialog();
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'פרסום גרסה 1' }));
    expect(await screen.findByText(/גרסה 1 פורסמה ב-/)).toBeInTheDocument();
    const publishCall = fetchMock.mock.calls.find(([url]) => String(url).endsWith('/publish'));
    expect(JSON.parse(String(publishCall?.[1]?.body))).toEqual({ revision: 4 });

    await user.type(screen.getByLabelText(/שם לקישור/), 'סדנה בדויה');
    await user.click(screen.getByRole('button', { name: 'יצירת קישור לגרסה 1' }));
    expect(await screen.findByText(/לא יוצג שוב/)).toBeInTheDocument();
    expect(screen.getByText(`http://localhost/join/${'B'.repeat(43)}`)).toBeInTheDocument();

    const table = screen.getByRole('table');
    expect(within(table).getByText('סדנה בדויה')).toBeInTheDocument();
    await user.click(within(table).getByRole('button', { name: 'ביטול' }));
    await waitFor(() => expect(within(table).getByText('בוטל')).toBeInTheDocument());
  });
});
