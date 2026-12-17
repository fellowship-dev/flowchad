// states.js — how to tell, from the page itself, which state each part of it is in.
// Every id here is a state of flows/*.md, and one list reads both builds. `see` is
// described in flow-mock/runtime/mock.js. Where the screen does not say it (today, a
// note that failed looks like no note), the server's last answer does.
import { store } from './server.js';

const FIELD = '#sheet input.field'; const GO = '#sheet .go';
const sheet = (see) => see.sees('#sheet');
const answer = (see) => (see.waiting('getNote') ? 'loading' : see.outcome('getNote') === 'failed' ? 'failed' : see.outcome('getNote') !== 'answered' ? 'loading' : see.sees('#roomNote') ? 'shown' : 'none');

const reading = (see, is) => !store.moderator && !sheet(see) && answer(see) === is;

// What a moderator is in the middle of, or what the last thing done came to.
function change(see) {
  if (store.wiped || store.pressed) return 'wiped';
  if (sheet(see)) {
    if (see.sees(GO, 'Saving')) return 'saving';
    if (see.sees('#sheet', 'server error')) return 'save_failed';
    const is = answer(see); return is === 'shown' ? 'editing' : is === 'none' ? 'writing' : `sheet_${is}`;
  }
  if (!see.waiting('getNote') && see.lastWrite()?.name === 'saveNote' && see.lastWrite().outcome === 'answered') return 'saved';
  return answer(see);
}
const changing = (is) => (see) => store.moderator && change(see) === is;

const earlier = (see) => (store.room !== 'orders' ? null : see.waiting('getEarlier') ? 'asking' : { failed: 'failed', answered: 'shown' }[see.outcome('getEarlier')] || (see.all('#earlier').length ? 'offered' : null));
const looking = (is) => (see) => earlier(see) === is;

// The phone version (phone/flows): which section is on screen, and what is open in it.
const on = (is) => (see) => see.sees(`#app[data-view="${is}"]`);
const phone = (rules) => Object.fromEntries(Object.entries(rules).map(([id, rule]) => [id, (see) => !!store.phone && rule(see)]));
const titled = (see, words) => see.sees('#sheet h3', words);
const asked = (see) => see.sees('#pushAsk .offer'); const replying = (see) => see.sees('#replying');
const transcribing = (see) => see.sees('#youPage [aria-checked="true"]');

export const regions = {
  door: phone({ 'door.invitation': (see) => see.sees('#invite'), 'door.key': (see) => see.sees('#keyFields') }),
  rooms: phone({
    'rooms.list': (see) => on('rooms')(see) && asked(see), 'rooms.list_quiet': (see) => on('rooms')(see) && !asked(see),
    'rooms.room': (see) => on('room')(see) && !replying(see), 'rooms.replying': (see) => on('room')(see) && replying(see),
  }),
  agents: phone({
    'agents.offer': (see) => on('agents')(see) && see.sees('#agentsPage .choices'),
    'agents.terminal': (see) => on('agents')(see) && see.sees('#agentsPage .line'),
    'agents.app': (see) => on('agents')(see) && see.sees('#agentsPage .address'),
  }),
  you: phone({
    'you.page': (see) => on('you')(see) && !see.sees('#sheet') && !transcribing(see),
    'you.transcribe_on': (see) => on('you')(see) && !see.sees('#sheet') && transcribing(see),
    'you.key': (see) => on('you')(see) && titled(see, 'Save your key'),
    'you.logout': (see) => on('you')(see) && titled(see, 'Log out'),
  }),
  note: {
    ...Object.fromEntries(['loading', 'shown', 'none', 'failed'].map((is) => [`note.${is}`, (see) => reading(see, is)])),
    'note.reading': (see) => !store.moderator && sheet(see) && !see.sees(FIELD),
  },
  change: Object.fromEntries(['loading', 'shown', 'none', 'failed', 'sheet_loading', 'sheet_failed', 'wiped', 'editing', 'writing', 'saving', 'save_failed', 'saved'].map((is) => [`change.${is}`, changing(is)])),
  earlier: Object.fromEntries(['offered', 'asking', 'failed', 'shown'].map((is) => [`earlier.${is}`, looking(is)])),
};
