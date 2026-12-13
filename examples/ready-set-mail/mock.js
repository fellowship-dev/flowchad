// mock.js — set up before any of the app's own code runs (entry.js imports it first).
import { installMock } from '../../.flowchad/skills/flow-mock/runtime/mock.js';
import { memoryWindow } from '../../.flowchad/skills/flow-mock/runtime/address.js';
import { PAGE, clipboard, server } from './server.js';
import { regions } from './states.js';

// what `window.location` is in this build, here and in the app's own files (build.mjs)
globalThis.flowWindow = memoryWindow('https://app.readysetmail.com/');
Object.defineProperty(navigator, 'clipboard', { value: clipboard, configurable: true });

let hidden = () => null;
export const followQueries = (read) => { hidden = read; };

export const mock = installMock({
  ...server,
  regions,
  onPage: () => server.data().signedIn && PAGE.test(window.location.hash),
  hidden: () => hidden(),
  // Of Settings only the danger zone, its last section, is part of a flow, and of
  // Members only the invitation, its first.
  chrome: 'aside, header, main footer, main:not(:has(#invite-email)) section:not(:last-of-type), main:has(#invite-email) section:not(:first-of-type)',
  notice: '[role=region][aria-label^=Notifications] li',
});
