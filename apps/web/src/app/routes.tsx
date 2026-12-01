import { Navigate } from 'react-router';
import type { RouteObject } from 'react-router';
import { NotFoundPage } from '../features/errors/NotFoundPage';
import { RouteErrorPage } from '../features/errors/RouteErrorPage';
import {
  LiveParticipantLayout,
  ParticipantLayout,
} from '../features/participant/ParticipantLayout';
import { CreatorLayout } from './CreatorLayout';
import { LegacyPlayRedirect } from './LegacyPlayRedirect';
import { RequireCreator } from './RequireCreator';
import {
  OverviewPage,
  SimulationsPage,
  EditorPage,
  KnowledgeBasePage,
  KnowledgeBasesPage,
  KnowledgeDocumentPage,
  WorkshopsPage,
  WorkshopFormPage,
  WorkshopDashboardPage,
  ResultsPage,
  SessionReviewPage,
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
    // A live session from a participant link: the published version and a server session.
    path: '/join/:token',
    element: <LiveParticipantLayout />,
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
      // Creating starts from the register's dialog (template, blank page or file).
      { path: '/simulations/new', element: <Navigate to="/simulations?new=1" replace /> },
      {
        path: '/simulations/:simulationId/edit',
        element: (
          <PageSuspense>
            <EditorPage />
          </PageSuspense>
        ),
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
          { path: 'simulations/:simulationId/results', element: <ResultsPage /> },
          { path: 'results/:sessionId', element: <SessionReviewPage /> },
          { path: 'knowledge', element: <KnowledgeBasesPage /> },
          { path: 'knowledge/:knowledgeBaseId', element: <KnowledgeBasePage /> },
          {
            path: 'knowledge/:knowledgeBaseId/documents/:documentId',
            element: <KnowledgeDocumentPage />,
          },
          { path: 'workshops', element: <WorkshopsPage /> },
          { path: 'workshops/new', element: <WorkshopFormPage /> },
          { path: 'workshops/:workshopId', element: <WorkshopDashboardPage /> },
          { path: 'workshops/:workshopId/edit', element: <WorkshopFormPage /> },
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
