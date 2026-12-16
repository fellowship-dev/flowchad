// plan.mjs — the atlas of The Prancing Pony's first phone version (flow-atlas, --mockups).
// The builds are the Pony's own page around the made-up inn of ../: today, with
// phone.patch, and with phone.patch and one option patch each.

export const title = 'The Prancing Pony on a phone';
export const intro = 'The first phone version of the Pony is its own page, installed from the browser. Each screen below is that page, built from its own Preact components and style sheets around a made-up inn, today and with the proposed change. Nothing here is built in the Pony yet.';
export const source = "Made from The Prancing Pony's own page and components (AGPL-3.0) at aa27332c, around a made-up inn with made-up people. Source: github.com/fellowship-dev/prancing-pony and examples/pony/phone in github.com/fellowship-dev/flowchad.";

export const builds = {
  today: { kind: 'today', label: 'The page today' },
  proposed: { kind: 'proposed', label: 'The phone version' },
  'two-sections': { kind: 'option', label: 'Rooms and You only' },
  'bar-in-room': { kind: 'option', label: 'The bar inside a room' },
};

export const order = ['door', 'rooms', 'agents', 'you'];

export const catchup = [
  'The first phone app is the Pony’s page itself, installed from the browser, so these are its real components at phone size.',
  'Proposed: a bar at the foot with Rooms, Agents and You; a room is a screen of its own; settings move to You (D-77); voice notes are written out only when turned on (D-60).',
  'The door, a room, replying, saving your key and logging out work as they do today.',
  'Asked now: four decisions, FL-61 to FL-64. Choose on each card and send the line back in the room.',
];

export const cards = {
  'FL-61': { A: { build: 'proposed', state: 'rooms.list' }, B: { build: 'two-sections', state: 'rooms.list' } },
  'FL-62': { A: { build: 'proposed', state: 'rooms.room' }, B: { build: 'bar-in-room', state: 'rooms.room' } },
  'FL-63': { A: { build: 'proposed', state: 'rooms.list' }, B: { build: 'proposed', state: 'rooms.room' } },
  'FL-64': { A: { build: 'proposed', state: 'rooms.list' }, B: { build: 'proposed', state: 'rooms.list_quiet' } },
};

export const gaps = [
  'Installing from the browser (Add to Home screen) and the phone’s own notification prompt: the browser’s, not the page’s.',
  'Recording a voice note and its written-out text: the mockup has no microphone and the Pony does not record voice notes yet. Only the setting is shown, off by default.',
  'An agent arriving after its line is pasted, and the agents talking (`firstagent.waiting` onwards in the Pony’s flows): that needs a real agent.',
  'Opening an invitation link, and a refused key: the made-up inn answers only for the inn that is kept.',
  'Today has no Agents section, no You page and no card about notifications; where a today’s screen is marked nearest, it is the page as it is at that point.',
];
