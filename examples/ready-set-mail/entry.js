// entry.js — Ready Set Mail's own app, with its router, session and shell, opened on
// Settings or Members. It is the app's main.tsx without the page it was written for.
import { followQueries, mock } from './mock.js';
import { address } from './server.js';
import { unseen } from '../../.flowchad/skills/flow-mock/runtime/react-query.js';
import { StrictMode, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { dismissToast, toast } from '@ready-set-mail/ui';
import { App } from '@web/app';
import { createQueryClient } from '@web/lib/query';
import styles from '@web/app.css?inline';

document.head.append(Object.assign(document.createElement('style'), { textContent: styles }));
document.body.append(Object.assign(document.createElement('div'), { id: 'root' }));

const queryClient = createQueryClient();
followQueries(unseen(queryClient, mock));

let root;
const open = () => { root = createRoot(document.getElementById('root')); root.render(createElement(StrictMode, null, createElement(App, { queryClient }))); };

// Once an account is gone the app loads its page again, and nothing of the old one
// stays: not what it knew, nor its message. A real reload would start the visit over.
function reload() {
  root.unmount(); queryClient.clear();
  for (let { id } = toast({}); id > 0; id--) dismissToast(id);
  open();
}
window.addEventListener('flow-mock:reload', reload);

window.addEventListener('message', (e) => {
  if (e.source !== window.parent || e.data?.flowMock !== 'back') return;
  const out = !mock.config.data().signedIn; if (out) mock.config.scenarios.usual();
  window.location.hash = address(); if (out) reload();
});

// A gallery in Playwright's sense: window.mount({ story, props }) shows it (runtime/mock.js).
// The story has set the store up by then, and with it the page to open.
mock.gallery({
  render: () => { window.location.replace(address()); open(); },
  unmount: () => root?.unmount(),
});
