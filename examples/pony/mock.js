// mock.js — set up before any of the page's own code runs (entry.js imports it first).
import { installMock } from '../../.flowchad/skills/flow-mock/runtime/mock.js';
import { openInn } from './inn.js';
import { server, store } from './server.js';
import { regions } from './states.js';

export const mock = installMock({
  ...server,
  regions,
  onPage: () => true,
  // Around the note and the earlier lines, not part of them. The phone version's steps
  // go through the whole page, so there nothing is around.
  get chrome() { return store.phone ? null : '#inns, #rooms .row:not(#noteBtn), main > .head, #composer, #people, #log .msg, #replying, #pill, #suggest, #picker'; },
});
openInn(mock);
