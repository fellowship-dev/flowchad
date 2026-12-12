// entry.js — OpenSEO's own router, root and providers, opened on the Projects
// page. Their root renders <html>, so the whole document is theirs.
import { followPath, mock } from './mock.js';
import { createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { RouterProvider, createMemoryHistory } from '@tanstack/react-router';
import { getRouter } from '@/router';
import { queryClient } from '@/client/tanstack-db';

const router = getRouter();
const history = createMemoryHistory({ initialEntries: ['/projects'] });
router.update({ history });
followPath(() => history.location.pathname);

// React Query waits 1, 2 and 4 seconds between its tries. The tries stay; when
// the page is being walked somewhere, the waits are skipped.
const defaults = queryClient.getDefaultOptions();
queryClient.setDefaultOptions({ ...defaults, queries: { ...defaults.queries, retryDelay: (n) => (mock.hurry() ? 0 : Math.min(1000 * 2 ** n, 30000)) } });

window.addEventListener('message', (e) => { if (e.source === window.parent && e.data?.flowMock === 'back') router.navigate({ to: '/projects' }); });

createRoot(document).render(createElement(RouterProvider, { router }));
mock.start();
