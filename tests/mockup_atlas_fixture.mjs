// mockup_atlas_fixture.mjs — a small atlas for the tests: one flow file with an open
// decision, a plan, pictures, and a build that behaves as flow-mock's runtime does
// where photograph-mockups.mjs looks at it.
import fs from 'node:fs';
import path from 'node:path';

export const FLOWS = {
  'demo.md': `# Doing the demo

- **Value moment:** The demo is done (\`demo.done\`).

\`\`\`mermaid
stateDiagram-v2
    state "demo.start<br/>A button" as start
    state "demo.done<br/>Done" as done
    [*] --> start : open the page
    start --> done : Go
    done --> [*]
\`\`\`

## States

| ID | What the screen shows | Code today |
| --- | --- | --- |
| \`demo.start\` | One button, \`Go\` | **Not built** |
| \`demo.done\` | The word Done | **Not built** |

## Transitions

| From | To | Caused by |
| --- | --- | --- |
| \`demo.start\` | \`demo.done\` | you: Go |

## Decisions

**DM-1. Where the button goes.**

The button can sit at the top or at the foot.

- A. At the top, under the title.
- B. At the foot of the screen.

Recommend **A**. Basis: Our own walk of the demo, where the foot was under the keyboard.
`,
};

export const PLAN = {
  title: 'A demo atlas',
  intro: 'Two screens of a demo.',
  builds: { today: { kind: 'today', label: 'As it is' }, proposed: { kind: 'proposed', label: 'The change' }, option: { kind: 'option', label: 'Button at the foot' } },
  order: ['demo'],
  catchup: ['Where we are: a demo.'],
  cards: { 'DM-1': { A: { build: 'proposed', state: 'demo.start' }, B: { build: 'option', state: 'demo.start' } } },
  gaps: ['Recording a voice note: no microphone in the build.'],
};

// [build, state, nearest?] -> what photograph-mockups.mjs writes
export function shotsFor(list) {
  const shots = {};
  for (const [build, state, nearest] of list) shots[`${build} ${state}`] = { nearest: !!nearest, checked: !nearest, notes: [], '390x844': `${build}-${state}-390.jpg`, '360x640': `${build}-${state}-360.jpg` };
  return { taken: '2026-12-16', builds: { today: 'a', proposed: 'b', option: 'c' }, shots, missed: [] };
}

const write = (dir, files) => { for (const [name, text] of Object.entries(files)) { const to = path.join(dir, name); fs.mkdirSync(path.dirname(to), { recursive: true }); fs.writeFileSync(to, text); } return dir; };

// Flow files, plan and pictures in folders, as the command reads them.
export function writeFixture(dir) {
  const shots = shotsFor([['today', 'demo.start', true], ['proposed', 'demo.start'], ['proposed', 'demo.done'], ['option', 'demo.start']]);
  const pictures = Object.fromEntries(Object.values(shots.shots).flatMap((s) => [[s['390x844'], 'big'], [s['360x640'], 'small']]));
  write(path.join(dir, 'shots'), { ...pictures, 'shots.json': JSON.stringify(shots) });
  write(path.join(dir, 'flows'), FLOWS);
  write(dir, { 'plan.mjs': Object.entries(PLAN).map(([k, v]) => `export const ${k} = ${JSON.stringify(v)};`).join('\n') });
  return { flows: path.join(dir, 'flows'), plan: path.join(dir, 'plan.mjs'), shots: path.join(dir, 'shots') };
}

// A build as flow-mock makes one: a gallery whose window.mount({ story, props }) does the
// steps, and says which state it is in. `wrong` lands elsewhere.
export function writeBuild(dir, { colour = '#2d6a4f', wrong = false } = {}) {
  return write(dir, {
    'app.html': '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><link rel="stylesheet" href="app.css"></head><body><h1 id="title">Demo</h1><button id="go">Go</button><p id="done" hidden>Done</p><script src="app.js"></script></body></html>',
    'app.css': `body { margin: 0; font: 20px sans-serif; background: ${colour}; color: #fff; height: 100vh; } button { font: inherit; padding: 12px; }`,
    'NOTICES.txt': 'made up',
    'app.js': `(() => {
  const $ = (id) => document.getElementById(id);
  $('go').onclick = () => { $('done').hidden = ${wrong ? 'true' : 'false'}; $('go').hidden = true; };
  globalThis.flowMock = {
    ready: false, trouble: null, loud: [],
    config: { regions: { demo: { 'demo.start': 1, 'demo.done': 1 } } },
    settled: () => new Promise((done) => requestAnimationFrame(() => done(true))),
    states: () => ({ demo: !$('done').hidden ? ['demo.done'] : !$('go').hidden ? ['demo.start'] : [] }),
  };
  window.mount = async ({ props = {} } = {}) => {
    for (const step of props.steps || []) if (step.do === 'click') $('go').click(); else globalThis.flowMock.trouble = 'unknown step ' + step.do;
    globalThis.flowMock.ready = true;
    if (globalThis.flowMock.trouble) throw new Error(globalThis.flowMock.trouble);
  };
})();`,
  });
}
