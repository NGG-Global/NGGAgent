import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type {
  HealthResponse,
  KnowledgeBaseDetail,
  KnowledgeBaseSummary,
  KnowledgeDocumentSummary,
  KnowledgeVersionSummary,
  SessionResponse,
} from '@ngg/shared';
import { stubFetch } from '../../test/fetch-stub';
import { healthDemo } from '../../test/fixtures';
import { renderApp } from '../../test/render-app';

const ORG = '00000000-0000-4000-8000-0000000000aa';
const BASE = '00000000-0000-4000-8000-0000000000b1';
const DOC = '00000000-0000-4000-8000-0000000000d1';
const V1 = '00000000-0000-4000-8000-0000000000e1';
const V2 = '00000000-0000-4000-8000-0000000000e2';
const NOW = '2026-11-28T10:00:00.000Z';

const healthSupabase: HealthResponse = { ...healthDemo, auth: 'supabase', database: 'configured' };
const session: SessionResponse = {
  user: {
    id: '00000000-0000-4000-8000-000000000001',
    email: 'creator@example.test',
    displayName: 'Noa Creator',
    isPlatformAdmin: false,
  },
  memberships: [
    { organizationId: ORG, slug: 'client-a', name: 'Fictional Client A', role: 'creator' },
  ],
  expiresAt: '2026-11-28T12:00:00.000Z',
};

const base: KnowledgeBaseSummary = {
  id: BASE,
  organizationId: ORG,
  name: 'נהלי אופק',
  description: 'נהלים בדויים',
  status: 'active',
  documentCount: 1,
  readyCount: 0,
  updatedAt: NOW,
};

function version(overrides: Partial<KnowledgeVersionSummary>): KnowledgeVersionSummary {
  return {
    id: V1,
    versionNo: 1,
    origin: 'upload',
    status: 'ready',
    method: 'pdf',
    file: { name: 'סרוק.pdf', mimeType: 'application/pdf', sizeBytes: 20000 },
    pageCount: 1,
    pagesWithText: 1,
    warnings: [],
    failure: null,
    language: 'he',
    charCount: 120,
    chunkCount: 1,
    createdAt: NOW,
    createdBy: 'Noa Creator',
    isCurrent: true,
    ...overrides,
  };
}

const scanned = version({
  status: 'needs_ocr',
  pagesWithText: 0,
  charCount: 0,
  chunkCount: 0,
  language: null,
  isCurrent: false,
  warnings: ['images_ignored'],
});
const scannedDocument: KnowledgeDocumentSummary = {
  id: DOC,
  title: 'סרוק',
  kind: 'file',
  status: 'active',
  removedAt: null,
  purgeAfter: null,
  current: null,
  latest: scanned,
  versionCount: 1,
  updatedAt: NOW,
};
const detail: KnowledgeBaseDetail = {
  knowledgeBase: base,
  documents: [scannedDocument],
  limits: {
    maxFileBytes: 10 * 1024 * 1024,
    maxTextChars: 150000,
    retentionDays: 30,
    usedChars: 0,
    maxCharsPerOrganization: 3000000,
  },
  canDeletePermanently: false,
};

const json = (body: unknown, status = 200) =>
  new Response(body === null ? null : JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

/** A signed-in creator's API, recording every request with its body. */
function stubKnowledgeApi(overrides: Record<string, (init?: RequestInit) => Response> = {}) {
  const calls: { key: string; body: unknown; headers: Record<string, string> }[] = [];
  const routes: Record<string, (init?: RequestInit) => Response> = {
    'GET /api/health': () => json(healthSupabase),
    'GET /api/auth/session': () => json(session),
    'GET /api/knowledge/bases': () =>
      json({ knowledgeBases: [base], editableOrganizationIds: [ORG] }),
    [`GET /api/knowledge/bases/${BASE}`]: () => json(detail),
    'POST /api/knowledge/bases': () => json(base, 201),
    ...overrides,
  };
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(typeof input === 'string' ? input : input.toString(), 'http://localhost');
    const key = `${init?.method ?? 'GET'} ${url.pathname}`;
    const body =
      typeof init?.body === 'string' ? (JSON.parse(init.body) as unknown) : (init?.body ?? null);
    calls.push({ key, body, headers: (init?.headers ?? {}) as Record<string, string> });
    const route = routes[key];
    if (!route) throw new Error(`Unexpected request in test: ${key}`);
    return route(init);
  });
  vi.stubGlobal('fetch', fetchMock);
  return calls;
}

describe('knowledge bases in demo mode', () => {
  it('labels the sample register and reads a local file in the browser without sending it', async () => {
    const fetchMock = stubFetch({ 'GET /api/health': { body: healthDemo } });
    renderApp('/knowledge');
    expect(await screen.findAllByText('נתוני דוגמה')).not.toHaveLength(0);
    const user = userEvent.setup({ applyAccept: false });
    const reader = screen.getByRole('region', { name: 'בדיקת קריאה בדפדפן' });
    const input = reader.querySelector('input[type="file"]') as HTMLInputElement;

    await user.upload(input, new File(['# כותרת\n\nהזמנה דחופה מטופלת בתוך שעתיים.'], 'faq.md'));
    expect(await within(reader).findByText('הטקסט נקרא')).toBeInTheDocument();
    expect(within(reader).getByText(/הזמנה דחופה מטופלת בתוך שעתיים/)).toBeInTheDocument();

    await user.upload(input, new File(['plain text'], 'fake.pdf'));
    expect(await within(reader).findByText('הקובץ לא נקרא')).toBeInTheDocument();
    expect(
      within(reader).getByText('סוג הקובץ אינו נתמך, או שתוכן הקובץ אינו תואם לסיומת שלו.'),
    ).toBeInTheDocument();
    // Nothing but the health check went to the server.
    expect(fetchMock.mock.calls.map(([url]) => String(url))).toEqual(
      expect.not.arrayContaining([expect.stringContaining('/api/knowledge')]),
    );
  });
});

describe('knowledge bases for signed-in creators', () => {
  it('lists knowledge bases and creates one', async () => {
    const calls = stubKnowledgeApi();
    renderApp('/knowledge');
    const user = userEvent.setup();
    expect(await screen.findByRole('link', { name: 'נהלי אופק' })).toBeInTheDocument();
    expect(screen.getByText('0 מתוך 1 מוכנים')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'מאגר ידע חדש' }));
    const dialog = await screen.findByRole('dialog', { name: 'מאגר ידע חדש' });
    await user.click(within(dialog).getByRole('button', { name: 'יצירת המאגר' }));
    expect(within(dialog).getByText('שדה חובה')).toBeInTheDocument();
    await user.type(within(dialog).getByRole('textbox', { name: 'שם המאגר' }), 'נהלי אופק');
    await user.click(within(dialog).getByRole('button', { name: 'יצירת המאגר' }));
    await waitFor(() =>
      expect(calls.find((call) => call.key === 'POST /api/knowledge/bases')?.body).toEqual({
        organizationId: ORG,
        name: 'נהלי אופק',
        description: '',
      }),
    );
    expect(await screen.findByRole('heading', { name: 'נהלי אופק' })).toBeInTheDocument();
  });

  it('uploads a file: reads it in the browser, registers, uploads, then sends the text', async () => {
    const ready = version({
      id: V2,
      method: 'markdown',
      file: { name: 'faq.md', mimeType: 'text/markdown', sizeBytes: 40 },
    });
    const calls = stubKnowledgeApi({
      [`POST /api/knowledge/bases/${BASE}/documents/file`]: () =>
        json({ documentId: DOC, versionId: V2, maxBytes: 40 }, 201),
      [`PUT /api/knowledge/versions/${V2}/file`]: () => json(null, 204),
      [`PUT /api/knowledge/versions/${V2}/extraction`]: () =>
        json({ ...scannedDocument, current: ready, latest: ready }),
    });
    renderApp(`/knowledge/${BASE}`);
    const user = userEvent.setup({ applyAccept: false });
    await user.click(await screen.findByRole('button', { name: 'העלאת קבצים' }));
    const dialog = await screen.findByRole('dialog', { name: 'העלאת קבצים' });
    const upload = within(dialog).getByRole('button', { name: 'העלאה' });
    const input = dialog.querySelector('input[type="file"]') as HTMLInputElement;
    await user.upload(input, new File(['# שאלות\n\nהזמנה דחופה מטופלת בתוך שעתיים.'], 'faq.md'));
    // The fictional-content confirmation is required.
    expect(upload).toBeDisabled();
    await user.click(within(dialog).getByRole('checkbox', { name: 'התוכן בדוי או אינו חסוי' }));
    await user.click(upload);

    expect(await within(dialog).findByText('מוכן')).toBeInTheDocument();
    const keys = calls.map((call) => call.key).filter((key) => !key.startsWith('GET'));
    expect(keys).toEqual([
      `POST /api/knowledge/bases/${BASE}/documents/file`,
      `PUT /api/knowledge/versions/${V2}/file`,
      `PUT /api/knowledge/versions/${V2}/extraction`,
    ]);
    expect(calls.find((call) => call.key.endsWith('/documents/file'))?.body).toMatchObject({
      title: 'faq',
      file: { fileName: 'faq.md', mimeType: 'text/markdown' },
      dataClassification: 'fictional',
    });
    expect(
      calls.find((call) => call.key.endsWith('/file') && call.key.startsWith('PUT'))?.headers,
    ).toMatchObject({
      'Content-Type': 'text/markdown',
    });
    expect(calls.find((call) => call.key.endsWith('/extraction'))?.body).toMatchObject({
      method: 'markdown',
      outcome: 'ok',
      text: '# שאלות\n\nהזמנה דחופה מטופלת בתוך שעתיים.',
    });
  });

  it('tests retrieval and shows the passages with their source', async () => {
    stubKnowledgeApi({
      [`POST /api/knowledge/bases/${BASE}/search`]: () =>
        json({
          excerpts: [
            {
              knowledgeBaseName: 'נהלי אופק',
              documentTitle: 'נוהל הזמנות',
              versionNo: 2,
              heading: 'אחריות',
              text: 'ראש הצוות אחראי לוודא שיש מחליף בכל משמרת.',
            },
          ],
          budgetChars: 1800,
        }),
    });
    renderApp(`/knowledge/${BASE}`);
    const user = userEvent.setup();
    const search = await screen.findByRole('region', { name: 'בדיקת שליפה' });
    await user.type(within(search).getByRole('textbox', { name: 'שאלה' }), 'מי אחראי על משמרות?');
    await user.click(within(search).getByRole('button', { name: 'חיפוש' }));
    expect(await within(search).findByText('נוהל הזמנות · גרסה 2 · אחריות')).toBeInTheDocument();
    expect(
      within(search).getByText('ראש הצוות אחראי לוודא שיש מחליף בכל משמרת.'),
    ).toBeInTheDocument();
  });

  it('explains a scanned PDF and saves a typed transcription as a new version', async () => {
    const corrected = version({
      id: V2,
      versionNo: 2,
      origin: 'correction',
      method: 'manual',
      charCount: 24,
    });
    const calls = stubKnowledgeApi({
      [`GET /api/knowledge/documents/${DOC}`]: () =>
        json({ document: scannedDocument, versions: [scanned] }),
      [`GET /api/knowledge/versions/${V1}/text`]: () =>
        json({ versionId: V1, text: '', charCount: 0 }),
      [`POST /api/knowledge/documents/${DOC}/versions/text`]: () =>
        json({ ...scannedDocument, current: corrected, latest: corrected, versionCount: 2 }, 201),
    });
    renderApp(`/knowledge/${BASE}/documents/${DOC}`);
    const user = userEvent.setup();
    expect(await screen.findByText('קובץ סרוק: נדרש OCR')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'הקלדת הטקסט' }));
    await user.type(
      await screen.findByRole('textbox', { name: 'תיקון הטקסט' }),
      'דנה עובדת בחברה תשע שנים.',
    );
    await user.click(screen.getByRole('button', { name: 'שמירה כגרסה חדשה' }));
    await waitFor(() =>
      expect(calls.find((call) => call.key.endsWith('/versions/text'))?.body).toEqual({
        basedOnVersionId: V1,
        text: 'דנה עובדת בחברה תשע שנים.',
      }),
    );
  });
});
