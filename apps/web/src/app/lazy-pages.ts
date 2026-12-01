import { lazy } from 'react';

// Screens load on demand, so a participant never downloads the creator workspace and vice versa.
export const OverviewPage = lazy(() =>
  import('../features/overview/OverviewPage').then((m) => ({ default: m.OverviewPage })),
);
export const SimulationsPage = lazy(() =>
  import('../features/simulations/SimulationsPage').then((m) => ({ default: m.SimulationsPage })),
);
export const EditorPage = lazy(() =>
  import('../features/editor/EditorPage').then((m) => ({ default: m.EditorPage })),
);
export const KnowledgeBasesPage = lazy(() =>
  import('../features/knowledge/KnowledgeBasesPage').then((m) => ({
    default: m.KnowledgeBasesPage,
  })),
);
export const KnowledgeBasePage = lazy(() =>
  import('../features/knowledge/KnowledgeBasePage').then((m) => ({
    default: m.KnowledgeBasePage,
  })),
);
export const KnowledgeDocumentPage = lazy(() =>
  import('../features/knowledge/KnowledgeDocumentPage').then((m) => ({
    default: m.KnowledgeDocumentPage,
  })),
);
export const ResultsPage = lazy(() =>
  import('../features/results/ResultsPage').then((m) => ({ default: m.ResultsPage })),
);
export const SessionReviewPage = lazy(() =>
  import('../features/results/SessionReviewPage').then((m) => ({
    default: m.SessionReviewPage,
  })),
);
export const WorkshopsPage = lazy(() =>
  import('../features/workshops/WorkshopsPage').then((m) => ({ default: m.WorkshopsPage })),
);
export const WorkshopFormPage = lazy(() =>
  import('../features/workshops/WorkshopFormPage').then((m) => ({ default: m.WorkshopFormPage })),
);
export const WorkshopDashboardPage = lazy(() =>
  import('../features/workshops/WorkshopDashboardPage').then((m) => ({
    default: m.WorkshopDashboardPage,
  })),
);
export const AnalyticsPage = lazy(() =>
  import('../features/analytics/AnalyticsPage').then((m) => ({ default: m.AnalyticsPage })),
);
export const ProvidersPage = lazy(() =>
  import('../features/providers/ProvidersPage').then((m) => ({ default: m.ProvidersPage })),
);
export const SettingsPage = lazy(() =>
  import('../features/settings/SettingsPage').then((m) => ({ default: m.SettingsPage })),
);
export const DesignSystemPage = lazy(() =>
  import('../features/design-system/DesignSystemPage').then((m) => ({
    default: m.DesignSystemPage,
  })),
);
export const IntroPage = lazy(() =>
  import('../features/participant/IntroPage').then((m) => ({ default: m.IntroPage })),
);
export const ConversationPage = lazy(() =>
  import('../features/participant/ConversationPage').then((m) => ({ default: m.ConversationPage })),
);
export const ReportPage = lazy(() =>
  import('../features/participant/ReportPage').then((m) => ({ default: m.ReportPage })),
);
export const SignInPage = lazy(() =>
  import('../features/auth/SignInPage').then((m) => ({ default: m.SignInPage })),
);
