#!/usr/bin/env node
// page.mjs — the page around a mockup: the app in a frame, every state of its
// flow files by name, and one tap to any of them. How to get there is not written
// by hand: it is the path the checker found and walked.
//
//   node page.mjs --page <built folder> --flows <folder> --plan <plan.mjs> --report <report.json>
//
// Writes index.html beside app.html. Or two builds in one page, side by side:
//
//   node page.mjs --before <built folder> --after <built folder> --sides <sides.json> --out <folder>
//       --flows <folder> --plan <plan.mjs> --report <report.json> [--one-file <file.html>]
//
// sides.mjs finds what differs. Writes index.html, before/ and after/; with --one-file also
// all of it as one file, licences too, for a place that opens a single file and loads nothing.
// Exit: 0 written, 2 bad input. Node built-ins only.

import fs from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { isCommand } from '../../flow-walk/scripts/flowmap.mjs';
import { START, proposal, readFlowFiles } from '../../flow-walk/scripts/flowfile.mjs';
import { fillTemplate } from '../../flow-diff/scripts/compare.mjs';
import { PRESSED_AT } from './photograph.mjs';

export class PageError extends Error {}
const template = (name) => path.join(path.dirname(fileURLToPath(import.meta.url)), '../templates', name);

// A state's name in an address: some hosts pass on letters, digits and hyphens only.
export const slug = (id) => id.replace(/[^a-z0-9]+/gi, '-');

export function pageData(flows, plan, report) {
  const order = (f) => (plan.order || []).indexOf(f.id) >>> 0; // a flow nobody placed comes last
  const ids = flows.flatMap((f) => [...proposal(f.charts).nodes.values()].filter((n) => n.sid).map((n) => n.sid));
  if (new Set(ids.map(slug)).size !== new Set(ids).size) throw new PageError('two states have one name in the address');
  return {
    title: plan.title, intro: plan.intro, left: plan.left, calls: plan.calls, source: plan.source,
    groups: [...flows].sort((a, b) => order(a) - order(b)).map((f) => {
      const { nodes, edges, states } = proposal(f.charts);
      const rest = new Set(edges.filter(([a]) => a === START).map(([, b]) => b));
      return {
        name: f.name,
        states: [...nodes.values()].filter((n) => n.sid).map((n) => ({
          id: n.sid, hash: slug(n.sid), name: n.text, shows: (states?.find((s) => s.id === n.sid)?.shows || '').replace(/`/g, ''), rest: rest.has(n.id),
          path: report.paths[n.sid] || null,
          controls: [...new Set(report.findings.filter((x) => x.state === n.sid).flatMap((x) => x.controls || []))],
          problems: [...new Set(report.findings.filter((x) => x.state === n.sid).map((x) => plan.problems?.[`${n.sid} ${x.kind}`] || x.text))],
        })),
      };
    }),
  };
}

// What was found of two builds is true of those two only: their files, as one word.
export function buildId(dir) {
  const hash = createHash('sha1');
  for (const f of fs.readdirSync(dir, { recursive: true }).map(String).sort()) { const file = path.join(dir, f); if (f !== 'index.html' && fs.statSync(file).isFile()) hash.update(`${f.split(path.sep).join('/')}\0`).update(fs.readFileSync(file)); }
  return hash.digest('hex');
}

// The same list of states, with what was found of the two builds in each. It was found
// of the states as they were then reached: another list, or another way, is refused.
const wayOf = (way) => (way ? JSON.stringify([way.scenario, way.steps]) : null);
export function sidesData(flows, plan, report, found) {
  const data = pageData(flows, plan, { paths: report.paths, findings: [] });
  for (const g of data.groups) g.states = g.states.map(({ id, hash, name, path: way }) => {
    if (!found[id]) throw new PageError(`nothing was found of ${id}: run sides.mjs on these flow files`);
    if (found[id].path === undefined || wayOf(found[id].path) !== wayOf(way)) throw new PageError(`what was found of ${id} was found on another way than this report has: run sides.mjs with the same report`);
    return { id, hash, name, path: way, verdict: found[id].verdict, missed: !!found[id].missed, apart: !!found[id].apart, says: found[id].says };
  });
  const all = data.groups.flatMap((g) => g.states); const extra = Object.keys(found).find((id) => !all.some((s) => s.id === id));
  if (extra) throw new PageError(`something was found of ${extra}, which these flow files do not have: run sides.mjs on them`);
  return { ...data, wide: plan.wide || 800, sum: sumOf(all), compared: COMPARED };
}
export function sumOf(all) {
  const count = (v) => all.filter((s) => s.verdict === v).length; const [differ, moving, unknown, same] = ['differs', 'moving', 'unknown', 'same'].map(count); const apart = all.filter((s) => s.apart).length;
  return `${differ} of ${all.length} states ${differ === 1 ? 'differs' : 'differ'}${moving ? `, ${moving} ${moving === 1 ? 'was' : 'were'} still changing when read${apart ? ` (${apart} read differently)` : ''}` : ''}${unknown ? `, ${unknown} could not be compared` : ''}, ${same} ${same === 1 ? 'is' : 'are'} the same.`;
}

// What "Same" stands for, and what it does not.
const at = ({ width, height }) => `${width} × ${height}`;
const COMPARED = `Compared in each state, on a phone and a desktop, at one time of day and a second and a half after the last step: the words, every element on the page with what it holds, the address after #, where the keyboard is, and the picture from top to bottom. Where a field has the keyboard, also what comes of a press on each button, link, field and other thing that shows a hand or listens for a press itself, as far as it can be reached, scrolled just far enough, with a finger at ${at(PRESSED_AT.phone)} and with a mouse at ${at(PRESSED_AT.desktop)}: the words, elements, colours, places and sizes on the whole page, and the picture of what is in the window then. A question of the browser’s own is answered with yes. In the other states nothing was pressed: a button that works on one side only does not show there. Where a timer, an animation, a worker or the like was still due then and changes the page, it is “Still changing”. Not seen: keys, and what only shows while a mouse points at it; a part that listens for a press around other buttons; what is hidden, names only the code uses, and a style that changes nothing in the picture; motion, with the animations of style sheets switched off, so that a message or carousel that waits for one stands still; what came and went before the page was read; a timer or loop that changes nothing in the ten seconds after it, and then does; what comes while the page is scrolled and is over before its end, but in the pictures; how often a page tried what fails in real time, such as a WebSocket, so that one that counts its tries can read “Differs” against itself; work of the browser’s own that takes longer than a quarter of a second and is not waited for; and movement in an animated WebP or PNG, a GIF in the background, or a drawing that starts with a click.`;

const checked = (dir) => {
  if (!fs.existsSync(path.join(dir, 'app.html'))) throw new PageError(`${dir} has no app.html: build the mockup first`);
  if (!fs.existsSync(path.join(dir, 'NOTICES.txt'))) throw new PageError(`${dir} has no NOTICES.txt: the licences of what it holds go with it`);
};

// One side as one document that asks for no other file. A script that stands in a page
// may hold neither "<!--" nor "</script": both would end or hide it.
export function inline(dir) {
  const used = new Set(['index.html', 'NOTICES.txt']); const read = (f) => { used.add(path.normalize(f)); return fs.readFileSync(path.join(dir, f), 'utf8'); };
  const html = read('app.html').replace(/<link\b[^>]*? href="([^":]+\.css)"[^>]*>/g, (_, f) => `<style>${read(f)}</style>`)
    .replace(/<script\b([^>]*) src="([^":]+)"([^>]*)><\/script>/g, (_, a, f, b) => `<script${a}${b}>${read(f).replace(/<(!--|\/script)/gi, '\\x3c$1')}</script>`);
  const left = fs.readdirSync(dir, { recursive: true }).map(String).filter((f) => !used.has(f) && fs.statSync(path.join(dir, f)).isFile());
  if (left.length) throw new PageError(`${dir} cannot be one file, it also loads ${left.join(', ')}: put that into the script or the style sheet (assetsInlineLimit)`);
  return html;
}
const write = (file, name, plan, data) => fs.writeFileSync(file, fillTemplate(template(name), data.title, data).replace('name="claude:search" content=""', () => `name="claude:search" content="${plan.search.replace(/&/g, '&amp;').replace(/"/g, '&quot;')}"`));

async function main(argv) {
  const given = (name) => { const i = argv.indexOf(`--${name}`); return i < 0 ? null : argv[i + 1]; };
  const [dir, before, after, sidesFile, out, flowDir, planFile, reportFile, oneFile] = ['page', 'before', 'after', 'sides', 'out', 'flows', 'plan', 'report', 'one-file'].map(given);
  const two = before && after && sidesFile && out;
  if (!(dir ? !before && !after : two) || !flowDir || !planFile || !reportFile) throw new PageError('usage: page.mjs (--page <folder> | --before <folder> --after <folder> --sides <sides.json> --out <folder> [--one-file <file.html>]) --flows <folder> --plan <plan.mjs> --report <report.json>');
  for (const d of dir ? [dir] : [before, after]) checked(d);
  const plan = await import(pathToFileURL(path.resolve(planFile)).href);
  if (!plan.search || plan.search.length > 600) throw new PageError('the plan needs `search`: what the page is, in two to four sentences and under 600 characters');
  const flows = readFlowFiles([flowDir]); const report = JSON.parse(fs.readFileSync(reportFile, 'utf8'));
  if (dir) {
    const data = pageData(flows, plan, report);
    write(path.join(dir, 'index.html'), 'mock.html', plan, data);
    const all = data.groups.flatMap((g) => g.states);
    process.stdout.write(`${path.join(dir, 'index.html')}: ${all.length} states, ${all.filter((s) => s.path).length} to go to\n`);
    return;
  }
  const found = JSON.parse(fs.readFileSync(sidesFile, 'utf8')); const data = sidesData(flows, plan, report, found.states); const notices = [];
  for (const [side, from] of Object.entries({ before, after })) {
    if (found.builds[side] !== buildId(from)) throw new PageError(`${sidesFile} was made from another build than ${from}: run sides.mjs again`);
    const to = path.join(out, side); if (path.resolve(from) !== path.resolve(to)) { fs.rmSync(to, { recursive: true, force: true }); fs.cpSync(from, to, { recursive: true }); }
    fs.rmSync(path.join(to, 'index.html'), { force: true }); notices.push(fs.readFileSync(path.join(to, 'NOTICES.txt'), 'utf8'));
  }
  data.notices = notices[0] === notices[1] ? [['Licences', 'before/NOTICES.txt']] : [['Licences of today’s page', 'before/NOTICES.txt'], ['Licences of the proposal', 'after/NOTICES.txt']];
  write(path.join(out, 'index.html'), 'sides.html', plan, data);
  process.stdout.write(`${path.join(out, 'index.html')}: ${data.sum}\n`);
  if (!oneFile) return;
  const whole = data.notices.map(([text, file]) => [text, null, fs.readFileSync(path.join(out, file), 'utf8')]);
  write(oneFile, 'sides.html', plan, { ...data, notices: whole, apps: { before: inline(path.join(out, 'before')), after: inline(path.join(out, 'after')) } });
  process.stdout.write(`${oneFile}: all of it in one file, ${(fs.statSync(oneFile).size / 1e6).toFixed(1)} MB\n`);
}

if (isCommand(import.meta.url)) {
  main(process.argv.slice(2)).catch((e) => { process.stderr.write(`page: ${e instanceof PageError ? e.message : e.stack}\n`); process.exitCode = 2; });
}
