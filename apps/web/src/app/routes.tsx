import type { RouteObject } from 'react-router';
import { DashboardPage } from '../features/dashboard/DashboardPage';
import { NotFoundPage } from '../features/errors/NotFoundPage';
import { RouteErrorPage } from '../features/errors/RouteErrorPage';
import { ModulePlaceholderPage } from '../features/modules/ModulePlaceholderPage';
import { DemoPlayerPage } from '../features/player/DemoPlayerPage';
import { SimulationsPage } from '../features/simulations/SimulationsPage';
import { SystemPage } from '../features/system/SystemPage';
import { AppShell } from './AppShell';

/** Route table shared by the browser router and tests. */
export const routes: RouteObject[] = [
  {
    path: '/',
    element: <AppShell />,
    errorElement: <RouteErrorPage />,
    children: [
      { index: true, element: <DashboardPage /> },
      { path: 'simulations', element: <SimulationsPage /> },
      { path: 'simulations/:simulationId/play', element: <DemoPlayerPage /> },
      { path: 'agents', element: <ModulePlaceholderPage module="agents" phase={4} /> },
      { path: 'knowledge', element: <ModulePlaceholderPage module="knowledge" phase={5} /> },
      { path: 'workshops', element: <ModulePlaceholderPage module="workshops" phase={7} /> },
      { path: 'analytics', element: <ModulePlaceholderPage module="analytics" phase={8} /> },
      { path: 'organization', element: <ModulePlaceholderPage module="organization" phase={2} /> },
      { path: 'system', element: <SystemPage /> },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
];
