// The plan of an atlas of mockups (scripts/mockup-atlas.mjs). The Prancing Pony's
// .flowchad/mock/atlas/plan.mjs, in fellowship-dev/prancing-pony, is a whole one.

export const title = 'Booking, as a phone app';
export const intro = 'Today’s page beside the proposal, made of the app’s own components around a made-up server.';
// Whose parts these are, and where the source is.
export const source = 'Made from the app’s own components (its licence) around made-up data.';

// Each build that photograph-mockups.mjs took: `today` (at most one), `proposed` (one),
// and an `option` for each option of a decision that needs a build of its own. Left
// out when the builds are git refs (compare-refs.sh): each ref is then a build by its name.
export const builds = {
  today: { kind: 'today', label: 'Today' },
  proposed: { kind: 'proposed', label: 'Proposed' },
  'times-first': { kind: 'option', label: 'Times before the account' },
};

// Flows by the names of their files, without .md; any not named come last.
export const order = ['book', 'account'];

// Up to five lines a reader needs to catch up: where it stands, what was decided, what is asked.
export const catchup = [
  'Proposal only: nothing here is built.',
  'Decided since last time: `D-1` A, the account after booking.',
  'Asked now: two decisions below.',
];

// The screen of each option of each open decision in the flow files.
export const cards = {
  'D-2': { A: { build: 'proposed', state: 'book.times' }, B: { build: 'times-first', state: 'book.times' } },
};

// What the page does not show, and why.
export const gaps = ['Paying: the payment provider is not part of the mockup.'];
