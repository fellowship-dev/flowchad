// mock.js — set up before any of the app's own code runs (entry.js imports it first).
import { installMock } from '../../.flowchad/skills/flow-mock/runtime/mock.js';
import { server } from './server.js';
import { regions } from './states.js';

let hidden = () => null;
export const followQueries = (read) => { hidden = read; };

export const mock = installMock({
  ...server,
  regions,
  onPage: () => server.data().signedIn && /^#\/w\/[^/]+\/settings(\?|$)/.test(location.hash),
  hidden: () => hidden(),
  // Everything but the danger zone, which is the last section, is around this flow.
  chrome: 'aside, header, main section:not(:last-of-type), main footer',
  notice: '[role=region][aria-label^=Notifications] li',
});
