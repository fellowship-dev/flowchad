#!/usr/bin/env node
// planted.mjs — proof that the checker sees. Four faults are put into OpenSEO on
// purpose, in a build of their own; each must be reported with the way to it, and
// the real page must raise only what was seen there by hand.
//
//   node build.mjs --app <checkout> --out <folder> --plants planted.mjs
//   node planted.mjs --flows <folder>                    # the flow files, with a state nobody can reach
//   explore.mjs --page … --plan planted.mjs --flows <that folder> --out …
//   node planted.mjs --judge <planted report.json> --real <real report.json>
//
// Exit of --judge: 0 both searches finished, all four caught and nothing false, 1 otherwise.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isCommand } from '../../.flowchad/skills/flow-walk/scripts/flowmap.mjs';
import { edit } from '../../.flowchad/skills/flow-mock/scripts/boundary.mjs';
import { finished } from '../../.flowchad/skills/flow-mock/scripts/explore.mjs';
import { bounds as real_, explorations as real } from './plan.mjs';

export { title, viewport, calls, fills } from './plan.mjs';
// Coming back from another tab is left to the real page: the planted dead end takes
// half the page away while it is at work, and the two together are too many to try.
export const explorations = real.slice(0, 3).map((x) => ({ ...x, comeBack: false }));
export const bounds = [...real_.filter((b) => !b.startsWith('Going to another tab')), 'Not tried here: going to another tab and coming back.'];

const PAGE = 'src/routes/_app/projects.tsx';
const DIALOG = 'src/client/features/projects/CreateProjectModal.tsx';
export const plants = [
  // a dead end: the list fails, and the whole page is one sentence with nothing to press
  { file: PAGE, find: '  const projectsQuery = useQuery(projectsQueryOptions());\n', replace: '  const projectsQuery = useQuery(projectsQueryOptions());\n  if (projectsQuery.isError) return <h1>Projects are not available.</h1>;\n' },
  // a swallowed error: a project that cannot be restored just stays, without a word
  { file: PAGE, find: '      toast.success("Project restored");\n    },\n', replace: '      toast.success("Project restored");\n    },\n    meta: { errorToast: false },\n' },
  // a closed loop: creating fails, and two messages send the person back and forth
  { file: DIALOG, find: 'import { toast } from "sonner";\n', replace: 'import { toast } from "sonner";\nimport { useState } from "react";\n' },
  { file: DIALOG, find: '  const navigate = useNavigate();\n', replace: '  const navigate = useNavigate();\n  const [trap, setTrap] = useState(0);\n' },
  { file: DIALOG, find: '          toast.error(getStandardErrorMessage(error));\n', replace: '          setTrap(1);\n' },
  { file: DIALOG, find: '  return (\n    <Dialog\n      open\n', replace: '  if (trap) return (\n    <Dialog open><DialogContent showCloseButton={false}>\n      <DialogTitle>{trap === 1 ? "Check your plan first" : "Check your website first"}</DialogTitle>\n      <Button onClick={() => setTrap(3 - trap)}>Continue</Button>\n    </DialogContent></Dialog>\n  );\n  return (\n    <Dialog\n      open\n' },
];

// a state that is drawn well and that nothing leads to in the app
const DRAWN = [
  { find: '    [*] --> loading\n', replace: '    state "list.offline<br/>No connection" as offline\n    [*] --> loading\n    loading --> offline : no connection\n    offline --> loading : it is back\n' },
  { find: '| `list.refreshing` | The same, with', replace: '| `list.offline` | There is no connection | nowhere |\n| `list.refreshing` | The same, with' },
  { find: '| `list.failed` | `list.loading` | you: Try again, or come back from another tab |\n', replace: '| `list.failed` | `list.loading` | you: Try again, or come back from another tab |\n| `list.loading` | `list.offline` | server: gone |\n| `list.offline` | `list.loading` | server: back |\n' },
];

const EXPECTED = [
  ['an unreachable state', (r) => r.disagreements.find((x) => x.kind === 'never reached' && x.text.startsWith('list.offline '))],
  ['a dead end', (r) => r.findings.find((x) => x.kind === 'dead end' && x.steps.some((s) => s.do === 'fail' && s.call === 'getProjects'))],
  ['a closed loop', (r) => r.findings.find((x) => x.kind === 'closed loop' && x.steps.some((s) => s.do === 'fail' && s.call === 'createProject'))],
  ['a swallowed error', (r) => r.findings.find((x) => x.kind === 'silent failure' && x.call === 'restoreProject')],
];
// What the real page does wrong, seen by hand in the pictures and in the code.
const KNOWN = [
  // the archived part shows nothing when it fails, and its old rows when it fails later
  'silent failure archived.failed',
  'silent failure archived.outdated',
  'no way on archived.failed',
  // a name is refused: its message goes as a button is pressed, and the button with it
  'lost press create.name_refused',
];

function main(argv) {
  const given = (name) => { const i = argv.indexOf(`--${name}`); return i < 0 ? null : argv[i + 1]; };
  if (given('flows')) {
    const from = path.join(path.dirname(fileURLToPath(import.meta.url)), 'flows');
    fs.mkdirSync(given('flows'), { recursive: true });
    for (const f of fs.readdirSync(from)) { const text = fs.readFileSync(path.join(from, f), 'utf8'); fs.writeFileSync(path.join(given('flows'), f), f === 'list.md' ? edit(text, DRAWN, f) : text); }
    return;
  }
  if (!given('judge') || !given('real')) { process.stderr.write('usage: planted.mjs --flows <folder> | --judge <report.json> --real <report.json>\n'); process.exitCode = 2; return; }
  const [planted, true_] = [given('judge'), given('real')].map((f) => JSON.parse(fs.readFileSync(f, 'utf8')));
  let wrong = 0; const say = (ok, text) => { if (!ok) wrong++; process.stdout.write(`${ok ? 'ok  ' : 'FAIL'} ${text}\n`); };
  for (const [name, r] of [['planted', planted], ['real', true_]]) {
    say(finished(r), `the search of the ${name} page was finished`);
    say(!r.troubles.length && !r.merges.differ.length, `every step on the ${name} page led to the same place each time: ${r.troubles.length} went wrong, ${r.merges.differ.length} of ${r.merges.tried} sampled differed`);
  }
  for (const [name, find] of EXPECTED) { say(!!find(planted), `${name} that was planted is caught`); say(!find(true_), `${name} is not seen on the real page`); }
  const found = true_.findings.map((x) => `${x.kind} ${x.state || x.text}`).sort();
  say(JSON.stringify(found) === JSON.stringify([...KNOWN].sort()), `the real page raises what is known of it: ${found.join('; ') || 'nothing'}`);
  if (wrong) process.exitCode = 1;
}

if (isCommand(import.meta.url)) main(process.argv.slice(2));
