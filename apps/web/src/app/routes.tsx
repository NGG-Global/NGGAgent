import type { RouteObject } from 'react-router';
import { NotFoundPage } from '../features/errors/NotFoundPage';
import { RouteErrorPage } from '../features/errors/RouteErrorPage';
import { ParticipantLayout } from '../features/participant/ParticipantLayout';
import { CreatorLayout } from './CreatorLayout';
import { LegacyPlayRedirect } from './LegacyPlayRedirect';
import { RequireCreator } from './RequireCreator';
import {
  OverviewPage,
  SimulationsPage,
  EditorPage,
  KnowledgeBasesPage,
  WorkshopsPage,
  AnalyticsPage,
  ProvidersPage,
  SettingsPage,
  DesignSystemPage,
  IntroPage,
  ConversationPage,
  ReportPage,
  SignInPage,
} from './lazy-pages';
import { PageSuspense } from './PageSuspense';

/** Route table shared by the browser router and tests. */
export const routes: RouteObject[] = [
  {
    // Participant workspace: separate layout, no creator navigation or controls.
    path: '/p/:simulationId',
    element: <ParticipantLayout />,
    errorElement: <RouteErrorPage />,
    children: [
      { index: true, element: <IntroPage /> },
      { path: 'conversation', element: <ConversationPage /> },
      { path: 'report', element: <ReportPage /> },
    ],
  },
  {
    path: '/sign-in',
    element: (
      <PageSuspense>
        <SignInPage />
      </PageSuspense>
    ),
    errorElement: <RouteErrorPage />,
  },
  {
    // Every creator screen requires a creator session in Supabase mode (none in demo mode).
    element: <RequireCreator />,
    errorElement: <RouteErrorPage />,
    children: [
      {
        path: '/simulations/new',
        element: (
          <PageSuspense>
            <EditorPage isNew />
          </PageSuspense>
        ),
        errorElement: <RouteErrorPage />,
      },
      {
        path: '/simulations/:simulationId/edit',
        element: <EditorPage />,
        errorElement: <RouteErrorPage />,
      },
      { path: '/simulations/:simulationId/play', element: <LegacyPlayRedirect /> },
      {
        path: '/',
        element: <CreatorLayout />,
        errorElement: <RouteErrorPage />,
        children: [
          { index: true, element: <OverviewPage /> },
          { path: 'simulations', element: <SimulationsPage /> },
          { path: 'knowledge', element: <KnowledgeBasesPage /> },
          { path: 'workshops', element: <WorkshopsPage /> },
          { path: 'analytics', element: <AnalyticsPage /> },
          { path: 'providers', element: <ProvidersPage /> },
          { path: 'settings', element: <SettingsPage /> },
          { path: 'design-system', element: <DesignSystemPage /> },
          { path: '*', element: <NotFoundPage /> },
        ],
      },
    ],
  },
];
