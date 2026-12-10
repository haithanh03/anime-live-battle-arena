import { createRoot } from 'react-dom/client';
import { lazy, Suspense } from 'react';
import '@fontsource-variable/inter';
import '@fontsource/barlow-condensed/700.css';
import '@fontsource/barlow-condensed/800.css';
import '@fontsource/barlow-condensed/800-italic.css';
import './styles.css';

const Page = location.pathname.startsWith('/admin')
  ? lazy(async () => ({ default: (await import('../../admin-dashboard/src/admin')).Admin }))
  : lazy(async () => ({ default: (await import('./game')).Game }));
createRoot(document.getElementById('root')!).render(
  <Suspense fallback={null}>
    <Page />
  </Suspense>,
);
