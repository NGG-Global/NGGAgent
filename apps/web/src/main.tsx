import '@fontsource-variable/heebo';
import './styles.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createBrowserRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { routes } from './app/routes';
import { ToastProvider } from './components/ui/ToastProvider';
import { I18nProvider } from './i18n/I18nProvider';
import { HealthProvider } from './lib/HealthProvider';

const container = document.getElementById('root');
if (!container) throw new Error('Root element #root is missing from index.html');

const router = createBrowserRouter(routes);

createRoot(container).render(
  <StrictMode>
    <I18nProvider>
      <HealthProvider>
        <ToastProvider>
          <RouterProvider router={router} />
        </ToastProvider>
      </HealthProvider>
    </I18nProvider>
  </StrictMode>,
);
