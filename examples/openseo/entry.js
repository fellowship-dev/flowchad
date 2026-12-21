// entry.js — OpenSEO's own router, root and providers, opened on the Projects
// page. Their root renders <html>, so the whole document is theirs.
import { followPath, followQueries, mock } from './mock.js';
import { unseen } from '../../.flowchad/skills/flow-mock/runtime/react-query.js';
import { createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { RouterProvider, createMemoryHistory } from '@tanstack/react-router';
import { getRouter } from '@/router';
import { queryClient } from '@/client/tanstack-db';

const router = getRouter();
const history = createMemoryHistory({ initialEntries: ['/projects'] });
// Pointing at a link loads its page ahead of the click: those pages are not in here.
router.update({ history, defaultPreload: false });
followPath(() => history.location.pathname);

// Restore and Create wait for the lists to load again, which no screen shows.
followQueries(unseen(queryClient, mock));

// React Query waits 1, 2 and 4 seconds between its tries. The tries stay; when
// the page is being walked somewhere, the waits are skipped.
const defaults = queryClient.getDefaultOptions();
queryClient.setDefaultOptions({ ...defaults, queries: { ...defaults.queries, retryDelay: (n) => (mock.hurry() ? 0 : Math.min(1000 * 2 ** n, 30000)) } });

window.addEventListener('message', (e) => { if (e.source === window.parent && e.data?.flowMock === 'back') router.navigate({ to: '/projects' }); });

// A gallery in Playwright's sense: window.mount({ story, props }) shows it (runtime/mock.js).
let root;
mock.gallery({
  render: () => { root = createRoot(document); root.render(createElement(RouterProvider, { router })); },
  unmount: () => root?.unmount(),
});
