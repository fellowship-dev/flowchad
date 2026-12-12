#!/usr/bin/env node
// page.mjs — the page around a mockup: the app in a frame, every state of its
// flow files by name, and one tap to any of them. How to get there is not written
// by hand: it is the path the checker found and walked.
//
//   node page.mjs --page <built folder> --flows <folder> --plan <plan.mjs> --report <report.json>
//
// Writes index.html beside app.html. Exit: 0 written, 2 bad input. Node built-ins only.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { isCommand } from '../../flow-walk/scripts/flowmap.mjs';
import { START, proposal, readFlowFiles } from '../../flow-walk/scripts/flowfile.mjs';
import { fillTemplate } from '../../flow-diff/scripts/compare.mjs';

export class PageError extends Error {}
const TEMPLATE = path.join(path.dirname(fileURLToPath(import.meta.url)), '../templates/mock.html');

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

async function main(argv) {
  const given = (name) => { const i = argv.indexOf(`--${name}`); return i < 0 ? null : argv[i + 1]; };
  const [dir, flowDir, planFile, reportFile] = ['page', 'flows', 'plan', 'report'].map(given);
  if (!dir || !flowDir || !planFile || !reportFile) throw new PageError('usage: page.mjs --page <folder> --flows <folder> --plan <plan.mjs> --report <report.json>');
  if (!fs.existsSync(path.join(dir, 'app.html'))) throw new PageError(`${dir} has no app.html: build the mockup first`);
  const plan = await import(pathToFileURL(path.resolve(planFile)).href);
  if (!fs.existsSync(path.join(dir, 'NOTICES.txt'))) throw new PageError(`${dir} has no NOTICES.txt: the licences of what it holds go with it`);
  if (!plan.search || plan.search.length > 600) throw new PageError('the plan needs `search`: what the page is, in two to four sentences and under 600 characters');
  const data = pageData(readFlowFiles([flowDir]), plan, JSON.parse(fs.readFileSync(reportFile, 'utf8')));
  fs.writeFileSync(path.join(dir, 'index.html'), fillTemplate(TEMPLATE, data.title, data).replace('name="claude:search" content=""', () => `name="claude:search" content="${plan.search.replace(/&/g, '&amp;').replace(/"/g, '&quot;')}"`));
  const all = data.groups.flatMap((g) => g.states);
  process.stdout.write(`${path.join(dir, 'index.html')}: ${all.length} states, ${all.filter((s) => s.path).length} to go to\n`);
}

if (isCommand(import.meta.url)) {
  main(process.argv.slice(2)).catch((e) => { process.stderr.write(`page: ${e instanceof PageError ? e.message : e.stack}\n`); process.exitCode = 2; });
}
