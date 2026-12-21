#!/usr/bin/env node
// mockup-atlas.mjs — an atlas made of mockups instead of a deployment: the flows of
// the flow files, each state as the screens that photograph-mockups.mjs took of
// flow-mock builds (today, the proposal, and options of a decision), in phone frames,
// in one HTML file that asks for nothing. Open decisions of the flow files become
// cards: one decision each, every option a real screen, an answer to copy.
//
//   node mockup-atlas.mjs --flows <folder> --plan <atlas.mjs> --shots <folder> --out <file.html>
//
// <folder> of --shots holds shots.json and the pictures it names. The plan names the
// builds and what they are, maps each option of an open decision to a screen, and
// may say what a reader needs to catch up (plan.example.mjs). When the pictures were
// taken of git refs (photograph-mockups.mjs --refs), every ref is a build of its own,
// named and labelled by its ref, and the page has a picker of the two to show side by
// side; the flow files are held to the last ref given, unless the plan names a proposal.
// Of one ref there is no picker: the page is that ref's gallery.
//
// Exit: 0 written, 1 written with a screen missed or a state of the flow files without a
// screen of the proposal at both sizes (both listed at the end of the page),
// 2 bad input. Node built-ins only.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { isCommand } from '../../flow-walk/scripts/flowmap.mjs';
import { END, START, proposal, readFlowFiles } from '../../flow-walk/scripts/flowfile.mjs';
import { slug } from '../../flow-mock/scripts/page.mjs';
import { esc } from '../../flow-scan/scripts/page.mjs';

export class AtlasError extends Error {}

// The two phones of the atlas: a large one, and a small one with a short screen.
export const SIZES = { '390x844': { width: 390, height: 844 }, '360x640': { width: 360, height: 640 } };
export const KINDS = ['today', 'proposed', 'option', 'ref'];
export { slug };
export const shotKey = (build, state) => `${build} ${state}`;
export const answerOf = (id, key) => `${id}: ${key}`;

const ticks = (t) => esc(t).replace(/`([^`]+)`/g, '<code>$1</code>');

// What the plan says of the builds: a label each, and whether it is today, the proposal or an option.
export function checkBuilds(builds) {
  const list = Object.entries(builds || {});
  if (!list.some(([, b]) => b.kind === 'proposed' || b.kind === 'ref')) throw new AtlasError('the plan needs `builds` with one of kind "proposed", or pictures of git refs');
  for (const [name, b] of list) {
    if (!KINDS.includes(b.kind)) throw new AtlasError(`build ${name}: kind is one of ${KINDS.join(', ')}`);
    if (!b.label) throw new AtlasError(`build ${name} needs a label`);
  }
  if (list.filter(([, b]) => b.kind === 'today').length > 1) throw new AtlasError('one build at most is today');
  return list.map(([name, b]) => ({ name, ...b }));
}

// Where an arrow goes: a state, another flow's state named after a comma, or the end.
function arrow(chart, [from, to, label]) {
  const sid = (id) => chart.nodes.get(id)?.sid || null;
  const words = (label || '').trim();
  if (to === END) {
    const exit = words.match(/,\s*([a-z][a-z0-9]*\.[a-z][a-z0-9_]*)\s*$/);
    return { from: from === START ? null : sid(from), to: exit ? exit[1] : null, label: exit ? words.slice(0, exit.index).trim() : words, ends: !exit };
  }
  return { from: from === START ? null : sid(from), to: sid(to), label: words, ends: false };
}

// Every open decision is a card, and each of its options shows a screen that was taken.
// Of git refs (a pull request's check), a decision the plan maps no screens for is older than
// the refs, not theirs to fail: it is listed as waiting, with no screens yet. Otherwise it fails.
export function cardsOf(flows, plan, has, { refs = false } = {}) {
  const mapped = plan.cards || {}; const cards = []; const waiting = [];
  for (const f of flows) for (const d of f.decisions || []) {
    if (d.decided) continue;
    const screens = mapped[d.id];
    if (!screens && refs) { waiting.push({ id: d.id, anchor: `card-${slug(d.id).toLowerCase()}`, title: d.title, flow: f.id }); continue; }
    if (!screens) throw new AtlasError(`${d.id} is open and has no screens: map each option to { build, state } in the plan's cards, or close it`);
    if (d.choices.length < 2 || d.choices.length > 4) throw new AtlasError(`${d.id} has ${d.choices.length} options: a card shows two to four`);
    if (new Set(d.choices.map((c) => c.key)).size !== d.choices.length) throw new AtlasError(`${d.id} names an option twice`);
    for (const key of Object.keys(screens)) if (!d.choices.some((c) => c.key === key)) throw new AtlasError(`${d.id} has no option ${key}`);
    const options = d.choices.map((c) => {
      const at = screens[c.key];
      if (!at?.build || !at?.state) throw new AtlasError(`${d.id} ${c.key} has no screen: give { build, state }`);
      if (!has(at.build, at.state)) throw new AtlasError(`${d.id} ${c.key}: no screen of ${at.state} was taken in ${at.build}`);
      return { key: c.key, text: c.text, shot: shotKey(at.build, at.state), state: at.state, build: at.build, recommended: d.recommended === c.key };
    });
    cards.push({ id: d.id, anchor: `card-${slug(d.id).toLowerCase()}`, title: d.title, context: d.context, because: d.because, recommended: d.recommended, flow: f.id, options });
  }
  const known = new Set(cards.map((c) => c.id));
  for (const id of Object.keys(mapped)) if (!known.has(id)) throw new AtlasError(`the plan maps screens for ${id}, which is no open decision of these flow files`);
  return refs ? { cards, waiting } : cards;
}

// The builds of git refs, as refs.mjs made them: each its own, labelled by its ref (by its
// name when the ref is a whole commit id) and its commit.
export function refBuilds(refs) {
  return Object.fromEntries((refs || []).filter((r) => r.built).map((r) => [r.name, { kind: 'ref', label: /^[0-9a-f]{40}$/.test(r.ref) ? r.name : r.ref, sha: (r.sha || '').slice(0, 7) }]));
}

export function atlasData({ flows, plan, shots }) {
  if (!plan.title) throw new AtlasError('the plan needs a title');
  const builds = checkBuilds({ ...refBuilds(shots.refs), ...plan.builds });
  for (const b of Object.keys(shots.builds || {})) if (!builds.some((x) => x.name === b)) throw new AtlasError(`the pictures are of build ${b}, which the plan does not name`);
  const catchup = plan.catchup || [];
  if (catchup.length > 5 || catchup.some((t) => t.length > 220)) throw new AtlasError('catch up is short: five lines at most, of 220 characters each');
  const taken = (build, state) => shots.shots[shotKey(build, state)];
  const has = (build, state) => { const s = taken(build, state); return !!s && Object.keys(SIZES).every((size) => s[size]); };
  // asked for and not taken is not the same as a state that build does not have
  const asked = (build, state) => !!taken(build, state) || (shots.missed || []).some((m) => m.build === build && m.state === state);
  const order = (f) => (plan.order || []).indexOf(f.id) >>> 0;
  const proposed = (builds.find((b) => b.kind === 'proposed') || builds.filter((b) => b.kind === 'ref').pop()).name;
  const shown = builds.filter((b) => b.kind !== 'option').sort((a, b) => KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind));
  const ids = new Set();
  const groups = [...flows].sort((a, b) => order(a) - order(b)).map((f) => {
    const chart = proposal(f.charts); const arrows = chart.edges.map((e) => arrow(chart, e));
    const states = [...chart.nodes.values()].filter((n) => n.sid).map((n) => {
      if (ids.has(n.sid)) throw new AtlasError(`${n.sid} is drawn in two flows`); ids.add(n.sid);
      return {
        id: n.sid, anchor: `s-${slug(n.sid)}`, name: n.text, shows: (chart.states?.find((s) => s.id === n.sid)?.shows || '').trim(),
        frames: shown.map((b) => ({ build: b.name, label: b.label, sha: b.sha || '', kind: b.kind, absent: b.name !== proposed && !!(shots.absent || []).some((a) => a.build === b.name && a.state === n.sid), apart: !!(shots.apart || []).some((a) => a.build === b.name), shot: has(b.name, n.sid) ? shotKey(b.name, n.sid) : null, nearest: !!taken(b.name, n.sid)?.nearest, checked: taken(b.name, n.sid)?.checked !== false, asked: asked(b.name, n.sid) })),
        next: arrows.filter((a) => a.from === n.sid),
      };
    });
    return { id: f.id, anchor: `f-${slug(f.id)}`, name: f.name, value: (f.value_moment || '').replace(/^-?\s*\*\*Value moment:\*\*\s*/, ''), entries: arrows.filter((a) => a.from === null), states };
  });
  const all = groups.flatMap((g) => g.states);
  for (const a of groups.flatMap((g) => g.states.flatMap((s) => s.next).concat(g.entries))) if (a.to && !ids.has(a.to)) a.to = null;
  const { cards, waiting } = shots.refs ? cardsOf(flows, plan, has, { refs: true }) : { cards: cardsOf(flows, plan, has), waiting: [] };
  const of = builds.find((b) => b.name === proposed).kind === 'ref' ? `of ${builds.find((b) => b.name === proposed).label}` : 'of the proposal';
  const gaps = [
    ...(shots.refs || []).filter((r) => !r.built).map((r) => `${r.ref}: not built: ${r.why}`),
    ...(shots.apart || []).map((a) => `${builds.find((b) => b.name === a.build)?.label || a.build}: not comparable: ${a.why}`),
    ...all.filter((s) => !has(proposed, s.id)).map((s) => `${s.id}: no screen ${of}${taken(proposed, s.id) ? ' at both sizes' : ''}.`),
    ...(shots.missed || []).map((m) => `${m.state} in ${m.build} at ${m.size}: ${m.why}`),
    ...(plan.gaps || []),
  ];
  const used = new Set([...all.flatMap((s) => s.frames.map((f) => f.shot)), ...cards.flatMap((c) => c.options.map((o) => o.shot))].filter(Boolean));
  return {
    title: plan.title, intro: plan.intro || '', source: plan.source || '', catchup, taken: shots.taken || '',
    builds, groups, cards, waiting, gaps, proposed,
    // One build (a ref's gallery) has nothing to put beside it: no picker.
    pick: shown.length > 2 || (shown.length > 1 && shown.some((b) => b.kind === 'ref')) ? { left: shown[0].name, right: shown.length > 1 && shown[0].name === proposed ? shown[1].name : proposed, builds: shown.map((b) => ({ name: b.name, label: b.label, sha: b.sha || '' })) } : null,
    complete: all.every((s) => has(proposed, s.id)),
    count: `${all.filter((s) => has(proposed, s.id)).length} of ${all.length} states of the flow files have a screen ${of} at both sizes.`,
    used: [...used].sort(),
  };
}

// ---------- the page ----------

function frame({ build, shot, label, sha, kind, nearest, checked, asked, absent, apart }) {
  const unchecked = shot && !nearest && !checked ? ', not checked' : '';
  const caption = kind === 'ref'
    ? `<b>${esc(label)}</b>${sha ? ` <code>${esc(sha)}</code>` : ''}${nearest ? ' <span class="muted">nearest screen</span>' : ''}${esc(unchecked)}`
    : `<span class="tag ${kind}">${esc((kind === 'proposed' ? 'Proposed' : kind === 'option' ? 'Option' : nearest ? 'Today, nearest screen' : 'Today') + unchecked)}</span> ${esc(label)}`;
  const empty = apart ? 'Not comparable: see <a href="#gaps">what is not here</a>.' : absent ? `Not in ${esc(label)}.` : asked ? 'Not taken: see <a href="#gaps">what is not here</a>.' : kind === 'today' ? 'Not on today’s page.' : 'No screen was taken.';
  return `<figure class="frame ${kind}" data-build="${esc(build)}"><figcaption>${caption}</figcaption>`
    + (shot ? `<div class="phone"><img data-shot="${esc(shot)}" alt="${esc(`${label}: ${shot.split(' ')[1]}`)}"></div>` : `<div class="phone empty"><p>${empty}</p></div>`)
    + '</figure>';
}

// Which two builds are side by side: any two of them, the reader picks.
function picker(pick) {
  const choice = (side, chosen) => `<label>${side} <select data-side="${side.toLowerCase()}">${pick.builds.map((b) => `<option value="${esc(b.name)}"${b.name === chosen ? ' selected' : ''}>${esc(b.label)}${b.sha ? ` (${esc(b.sha)})` : ''}</option>`).join('')}</select></label>`;
  return `<div class="pick" role="group" aria-label="Side by side">${choice('Left', pick.left)} ${choice('Right', pick.right)}</div>`;
}

function arrowLine(a, flowOf) {
  const where = a.to ? `<a href="#s-${slug(a.to)}">${esc(a.to)}</a>${flowOf(a.to) ? ` <span class="muted">(${esc(flowOf(a.to))})</span>` : ''}` : a.ends ? '<span class="muted">the flow ends</span>' : '<span class="muted">not drawn</span>';
  return `<li>${a.label ? `${esc(a.label)} → ` : ''}${where}</li>`;
}

function waitingHtml(c) {
  return `<article class="card waiting" id="${c.anchor}" data-waiting="${esc(c.id)}">
<h3><span class="id">${esc(c.id)}</span> ${esc(c.title)}</h3>
<p class="muted">No screens yet: the plan maps none to its options.</p>
</article>`;
}

function cardHtml(c) {
  return `<article class="card" id="${c.anchor}" data-card="${esc(c.id)}">
<h3><span class="id">${esc(c.id)}</span> ${esc(c.title)}</h3>
${c.context ? `<p>${ticks(c.context)}</p>` : ''}
<div class="options">${c.options.map((o) => `<figure class="option"><div class="phone"><img data-shot="${esc(o.shot)}" alt="${esc(`Option ${o.key}: ${o.state}`)}"></div>
<figcaption><b>${esc(o.key)}.</b> ${ticks(o.text)}${o.recommended ? ' <span class="tag rec">Recommended</span>' : ''}</figcaption>
<button type="button" class="choose" data-answer="${esc(answerOf(c.id, o.key))}" aria-pressed="false">Choose ${esc(o.key)}</button></figure>`).join('')}</div>
${c.recommended ? `<p class="basis">Recommend <b>${esc(c.recommended)}</b>.${c.because ? ` Basis: ${ticks(c.because)}` : ''}</p>` : ''}
<p class="answer">Answer: <output>Choose an option</output> <button type="button" class="copy" disabled>Copy</button></p>
</article>`;
}

export function renderAtlas(data, pictures) {
  const waiting = data.waiting || []; const decisions = data.cards.length + waiting.length;
  const flowOf = (id) => data.groups.find((g) => g.states.some((s) => s.id === id))?.name;
  const index = data.groups.map((g) => `<li><a href="#${g.anchor}">${esc(g.name)}</a> <span class="muted">${g.states.length} screens</span>${g.value ? `<br><span class="muted">${ticks(g.value)}</span>` : ''}</li>`).join('');
  const flows = data.groups.map((g) => `<section class="flow" id="${g.anchor}">
<h2>${esc(g.name)}</h2>
${g.value ? `<p class="goal">${ticks(g.value)}</p>` : ''}
${g.entries.length ? `<p class="muted">Starts: ${g.entries.map((a) => `${esc(a.label || 'open')} → ${a.to ? `<a href="#s-${slug(a.to)}">${esc(a.to)}</a>` : ''}`).join('; ')}</p>` : ''}
<nav class="strip" aria-label="Screens of ${esc(g.name)}">${g.states.map((s) => `<a href="#${s.anchor}">${esc(s.id)}</a>`).join('')}</nav>
${g.states.map((s) => `<article class="screen" id="${s.anchor}">
<h3><a class="self" href="#${s.anchor}">${esc(s.id)}</a> ${esc(s.name)}</h3>
${s.shows ? `<p>${ticks(s.shows)}</p>` : ''}
<div class="frames">${s.frames.map(frame).join('')}</div>
${s.next.length ? `<ul class="next">${s.next.map((a) => arrowLine(a, flowOf)).join('')}</ul>` : ''}
</article>`).join('\n')}
</section>`).join('\n');
  const body = `<header class="top">
<h1>${esc(data.title)}</h1>
${data.intro ? `<p>${ticks(data.intro)}</p>` : ''}
<p class="muted">${data.builds.map((b) => (b.kind === 'ref' ? `<b>${esc(b.label)}</b>${b.sha ? ` <code>${esc(b.sha)}</code>` : ''}` : `<span class="tag ${b.kind}">${esc(b.kind === 'proposed' ? 'Proposed' : b.kind === 'option' ? 'Option' : 'Today')}</span> ${esc(b.label)}`)).join(' · ')}${data.taken ? ` · taken ${esc(data.taken)}` : ''}</p>
${data.pick ? picker(data.pick) : ''}
<div class="sizes" role="group" aria-label="Phone">${Object.keys(SIZES).map((size, i) => `<button type="button" data-size="${size}" aria-pressed="${i === 0}">${size.replace('x', ' × ')}</button>`).join('')}</div>
</header>
${data.catchup.length ? `<section class="catchup" aria-label="Catch up"><h2>Catch up</h2><ul>${data.catchup.map((t) => `<li>${ticks(t)}</li>`).join('')}</ul></section>` : ''}
<nav class="index" aria-label="Flows"><h2>Flows</h2><ol>${index}</ol>${decisions ? `<p><a href="#decisions">${decisions} decision${decisions === 1 ? '' : 's'} waiting</a> · ` : '<p>'}<a href="#gaps">What is not here</a></p></nav>
${decisions ? `<section id="decisions" class="cards"><h2>Decisions</h2>${data.cards.length ? `<p class="muted">One decision a card. Choose an option, then copy the answer and send it back where you were asked.</p>${data.cards.map(cardHtml).join('\n')}<p class="answer all">All answers: <output id="allAnswers"></output> <button type="button" class="copy" data-all>Copy all</button></p>` : ''}${waiting.map(waitingHtml).join('\n')}</section>` : ''}
${flows}
<section id="gaps" class="gaps"><h2>What is not here</h2><p class="muted">${esc(data.count)}</p>${data.gaps.length ? `<ul>${data.gaps.map((g) => `<li>${ticks(g)}</li>`).join('')}</ul>` : '<p>Nothing.</p>'}${data.source ? `<p class="muted">${ticks(data.source)}</p>` : ''}</section>`;
  const shots = Object.fromEntries(data.used.map((key) => [key, pictures(key)]));
  const template = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '../templates/mockup-atlas.html'), 'utf8');
  return template
    .replace('<title></title>', () => `<title>${esc(data.title)}</title>`)
    .replace('<!--ATLAS-->', () => body)
    .replace('/*SHOTS*/null', () => JSON.stringify(shots).replace(/</g, '\\u003c'));
}

// The pictures of shots.json, as addresses that need nothing else.
export function picturesIn(dir, shots) {
  return (key) => {
    const s = shots.shots[key];
    return Object.fromEntries(Object.keys(SIZES).map((size) => {
      const file = path.join(dir, s[size]);
      return [size, `data:image/jpeg;base64,${fs.readFileSync(file).toString('base64')}`];
    }));
  };
}

async function main(argv) {
  const given = (name) => { const i = argv.indexOf(`--${name}`); return i < 0 ? null : argv[i + 1]; };
  const [flowDir, planFile, shotDir, out] = ['flows', 'plan', 'shots', 'out'].map(given);
  if (!flowDir || !planFile || !shotDir || !out) throw new AtlasError('usage: mockup-atlas.mjs --flows <folder> --plan <atlas.mjs> --shots <folder> --out <file.html>');
  const plan = await import(pathToFileURL(path.resolve(planFile)).href);
  const shots = JSON.parse(fs.readFileSync(path.join(shotDir, 'shots.json'), 'utf8'));
  const data = atlasData({ flows: readFlowFiles([flowDir]), plan, shots });
  fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true });
  fs.writeFileSync(out, renderAtlas(data, picturesIn(shotDir, shots)));
  process.stdout.write(`${out}: ${data.groups.length} flows, ${data.cards.length + (data.waiting || []).length} decisions, ${(fs.statSync(out).size / 1e6).toFixed(1)} MB. ${data.count}\n`);
  for (const g of data.gaps) process.stdout.write(`  not here: ${g}\n`);
  // a state of the flow files without its screen fails, as a screen that was missed does
  if ((shots.missed || []).length || !data.complete) process.exitCode = 1;
}

if (isCommand(import.meta.url)) {
  main(process.argv.slice(2)).catch((e) => { process.stderr.write(`mockup-atlas: ${e instanceof AtlasError || e?.name === 'MapError' ? e.message : e.stack}\n`); process.exitCode = 2; });
}
