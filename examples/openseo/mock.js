// mock.js — set up before any of the app's own code runs (entry.js imports it first).
import { installMock } from '../../.flowchad/skills/flow-mock/runtime/mock.js';
import { server } from './server.js';
import { regions } from './states.js';

let path = () => '/projects';
export const followPath = (read) => { path = read; };

let hidden = () => null;
export const followQueries = (read) => { hidden = read; };

export const mock = installMock({
  ...server,
  regions,
  onPage: () => path() === '/projects',
  hidden: () => hidden(),
  // The sidebar and the phone's top bar belong to the whole app, not to this page.
  chrome: '[data-slot=sidebar], [data-slot=sidebar-inset] > .md\\:hidden:first-child, [data-slot=sidebar-rail]',
  notice: '[data-sonner-toast]',
  gone: '[data-sonner-toast][data-removed=true], [data-ending-style]',
});
