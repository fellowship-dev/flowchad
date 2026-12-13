#!/usr/bin/env node
// compare.mjs — set builds of one flow side by side, state by state, in one page.
//
//   node compare.mjs <side folder> <side folder>... --out <folder>
//                    [--flow-file <file.md>] [--title <words>]
//
// A side is a folder of PNG pictures and a side.json (references/sides.md): one
// build of the product, or a drawing of it. The page opens on the first two
// sides, changed states first, and can show any two. --flow-file names the
// states from their chart (flow-walk/references/flow-files.md).
//
// Writes <out>/index.html, <out>/shots/ and <out>/compare.json, and prints one
// line per state. Exit: 0 written, 2 bad input. Node built-ins only.

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { MapError, isCommand } from '../../flow-walk/scripts/flowmap.mjs';
import { parseFlowFile } from '../../flow-walk/scripts/flowfile.mjs';

export class SideError extends Error {}

// ---------- pictures ----------

// 8-bit RGB or RGBA, not interlaced: what browsers write. Returns RGB, with
// anything see-through laid on white.
export function readPng(bytes, name = 'picture') {
  if (bytes.length < 33 || bytes.readUInt32BE(0) !== 0x89504e47) throw new SideError(`${name} is not a PNG`);
  const width = bytes.readUInt32BE(16); const height = bytes.readUInt32BE(20);
  if (!width || !height) throw new SideError(`${name} is an empty picture`);
  const [depth, kind, , , interlaced] = bytes.subarray(24, 29);
  if (depth !== 8 || (kind !== 2 && kind !== 6) || interlaced) throw new SideError(`${name}: only 8-bit RGB or RGBA pictures without interlacing are read`);
  const parts = [];
  for (let at = 8; at + 8 <= bytes.length;) {
    const length = bytes.readUInt32BE(at);
    if (bytes.toString('latin1', at + 4, at + 8) === 'IDAT') parts.push(bytes.subarray(at + 8, at + 8 + length));
    at += length + 12;
  }
  let raw;
  try { raw = zlib.inflateSync(Buffer.concat(parts)); } catch { throw new SideError(`${name} is cut short or damaged`); }
  const channels = kind === 6 ? 4 : 3; const stride = width * channels;
  if (raw.length !== (stride + 1) * height) throw new SideError(`${name} is cut short or damaged`);
  const rgb = Buffer.alloc(width * height * 3);
  let above = Buffer.alloc(stride);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    if (filter > 4) throw new SideError(`${name} is cut short or damaged`);
    const row = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let i = 0; i < stride; i++) {
      const a = i >= channels ? row[i - channels] : 0; const b = above[i]; const c = i >= channels ? above[i - channels] : 0;
      let add = 0;
      if (filter === 1) add = a;
      else if (filter === 2) add = b;
      else if (filter === 3) add = (a + b) >> 1;
      else if (filter === 4) { const p = a + b - c; const pa = Math.abs(p - a); const pb = Math.abs(p - b); const pc = Math.abs(p - c); add = pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
      row[i] = (row[i] + add) & 255;
    }
    for (let x = 0; x < width; x++) {
      const solid = channels === 4 ? row[x * 4 + 3] : 255;
      for (let k = 0; k < 3; k++) { const v = row[x * channels + k]; rgb[(y * width + x) * 3 + k] = solid === 255 ? v : Math.round((v * solid + 255 * (255 - solid)) / 255); }
    }
    above = row;
  }
  return { width, height, rgb };
}

// Changed rows closer than this are one place on the screen.
const GAP = 24;

// The share of pixels that differ at all and the places they are in, as fractions of
// the picture: [left, top, width, height]. null when the sizes differ.
export function comparePictures(a, b) {
  if (a.width !== b.width || a.height !== b.height) return null;
  const { width, height } = a;
  let changed = 0; const bands = [];
  for (let y = 0; y < height; y++) {
    let left = width; let right = -1;
    for (let x = 0, i = y * width * 3; x < width; x++, i += 3) {
      if (a.rgb[i] !== b.rgb[i] || a.rgb[i + 1] !== b.rgb[i + 1] || a.rgb[i + 2] !== b.rgb[i + 2]) {
        changed++; if (x < left) left = x; right = x;
      }
    }
    if (right < 0) continue;
    const last = bands.at(-1);
    if (last && y - last.bottom <= GAP) { last.bottom = y; last.left = Math.min(last.left, left); last.right = Math.max(last.right, right); } else bands.push({ top: y, bottom: y, left, right });
  }
  const part = (n, of) => Math.round((n / of) * 10000) / 10000;
  return { share: changed / (width * height), places: bands.map((p) => [part(p.left, width), part(p.top, height), part(p.right - p.left + 1, width), part(p.bottom - p.top + 1, height)]) };
}

// ---------- sides ----------

const plain = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const KEYS = ['id', 'shots', 'notes'];

export function readSide(folder) {
  const file = path.join(folder, 'side.json');
  let side;
  try { side = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { throw new SideError(`${file}: ${e.code === 'ENOENT' ? 'not found' : e.message}`); }
  if (!plain(side) || typeof side.name !== 'string' || !side.name || !Array.isArray(side.states)) throw new SideError(`${file}: needs a name and states`);
  if (![undefined, 'build', 'drawing'].includes(side.kind)) throw new SideError(`${file}: kind is build or drawing`);
  if (side.commit !== undefined && typeof side.commit !== 'string') throw new SideError(`${file}: commit is a word`);
  const seen = new Set();
  for (const state of side.states) {
    if (!plain(state) || typeof state.id !== 'string' || !state.id) throw new SideError(`${file}: a state has no id`);
    if (seen.has(state.id)) throw new SideError(`${file}: ${state.id} is there twice`);
    seen.add(state.id);
    const extra = Object.keys(state).find((key) => !KEYS.includes(key));
    if (extra) throw new SideError(`${file}: ${state.id} has ${extra}; a state holds ${KEYS.join(', ')}`);
    for (const part of [state.shots, state.notes]) {
      if (part === undefined) continue;
      if (!plain(part) || Object.entries(part).some(([size, v]) => !size || typeof v !== 'string')) throw new SideError(`${file}: ${state.id} needs one file name or sentence per size`);
    }
    for (const shot of Object.values(state.shots || {})) {
      const at = path.resolve(folder, shot);
      // a link is followed first, so it cannot lead out of the folder
      if (!fs.existsSync(at) || !fs.statSync(at).isFile() || path.dirname(fs.realpathSync(at)) !== fs.realpathSync(folder)) throw new SideError(`${file}: ${state.id} names ${shot}, which is not in the folder`);
    }
  }
  return { name: side.name, commit: side.commit || '', drawing: side.kind === 'drawing', folder, states: new Map(side.states.map((s) => [s.id, { shots: s.shots || {}, notes: s.notes || {} }])) };
}

// What became of one state between two sides at one size.
//   changed, same: both have a picture. Two different notes are a change too
//   appeared, gone: only the right, or only the left, has a picture
//   drawn: one of the two is a drawing, so pixels say nothing
//   missing: neither side has a picture. Never the same, whatever the notes say:
//     nobody saw it
// A change comes with its share and places, or `resized` when the two pictures
// differ in size and cannot be laid over each other.
export function verdict(a, b, size, picture) {
  const [left, right] = [a, b].map((side) => { const s = side.states.get(size.id); return { shot: s?.shots[size.name], note: s?.notes[size.name] || '' }; });
  if (!left.shot && !right.shot) return { is: a.drawing || b.drawing || left.note === right.note ? 'missing' : 'changed' };
  if (a.drawing || b.drawing) return { is: 'drawn' };
  if (!left.shot) return { is: 'appeared' };
  if (!right.shot) return { is: 'gone' };
  const found = comparePictures(picture(a, left.shot), picture(b, right.shot));
  if (!found) return { is: 'changed', resized: true };
  return found.share ? { is: 'changed', ...found } : { is: left.note === right.note ? 'same' : 'changed' };
}

// What became of a state over every size, so a change or a gap at one size is
// never called the same because another size is. A size neither side has at all
// (`unused`) says nothing about the two.
export function overall(verdicts) {
  const kinds = verdicts.filter((v) => !v.unused).map((v) => v.is);
  if (!kinds.length) return 'missing';
  if (kinds.some((k) => ['changed', 'appeared', 'gone'].includes(k))) return 'changed';
  return ['drawn', 'missing'].find((k) => kinds.includes(k)) || 'same';
}

// `names` holds the states of the chart: one that no side lists is missing, not
// left out.
export function compareSides(sides, { names = new Map() } = {}) {
  const ids = [...new Set([...names.keys(), ...sides.flatMap((side) => [...side.states.keys()])])];
  const sizes = [...new Set(sides.flatMap((side) => [...side.states.values()].flatMap((s) => [...Object.keys(s.shots), ...Object.keys(s.notes)])))];
  if (!sizes.length) throw new SideError('no side has a picture or a note');
  const uses = (side, name) => [...side.states.values()].some((s) => name in s.shots || name in s.notes);
  const read = new Map();
  const picture = (side, shot) => {
    const file = path.join(side.folder, shot);
    if (!read.has(file)) read.set(file, readPng(fs.readFileSync(file), file));
    return read.get(file);
  };
  const states = ids.map((id) => {
    const pairs = {};
    // also the ones no pair compares, so that every file on the page is a picture
    for (const side of sides) for (const shot of Object.values(side.states.get(id)?.shots || {})) picture(side, shot);
    sides.forEach((a, i) => sides.forEach((b, j) => {
      if (i === j) return;
      for (const name of sizes) (pairs[`${i}-${j}`] ||= {})[name] = uses(a, name) || uses(b, name) ? verdict(a, b, { id, name }, picture) : { is: 'missing', unused: true };
    }));
    read.clear();
    const is = Object.fromEntries(Object.entries(pairs).map(([pair, found]) => [pair, overall(Object.values(found))]));
    return { id, name: names.get(id) || '', is, pairs, sides: sides.map((side) => side.states.get(id) || { shots: {}, notes: {} }) };
  });
  return { sizes, states };
}

// State ids and their words, in the order of the proposal's chart. A state whose
// id cannot be read is refused: left out, nobody would know it was not looked at.
export function namesFrom(text, id) {
  const flow = parseFlowFile(text, id);
  if (!flow) throw new SideError(`${id}: no state chart in the flow file`);
  const chart = flow.charts.find((c) => c.role === 'after') || flow.charts[0];
  const nodes = [...chart.nodes.values()].filter((n) => !['terminal', 'decision'].includes(n.shape));
  const bad = nodes.filter((n) => !n.sid);
  if (bad.length) throw new SideError(`${id}: no <flow>.<state> id in ${bad.map((n) => `"${n.label}"`).join(', ')}; both parts are lower case letters and digits, the second also _`);
  const twice = nodes.filter((n, i) => nodes.findIndex((o) => o.sid === n.sid) < i);
  if (twice.length) throw new SideError(`${id}: ${[...new Set(twice.map((n) => n.sid))].join(', ')} is drawn twice in the chart; every state needs its own id`);
  return { title: flow.name, names: new Map(nodes.map((n) => [n.sid, n.text])) };
}

// ---------- the page ----------

const TEMPLATE = path.join(path.dirname(fileURLToPath(import.meta.url)), '../templates/compare.html');

// A page that stands on its own: the template with its title and its data inside.
export function fillTemplate(file, title, data) {
  const text = title.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  return fs.readFileSync(file, 'utf8')
    .replace('<title></title>', () => `<title>${text}</title>`)
    .replace('/*DATA*/null', () => JSON.stringify(data).replace(/</g, '\\u003c'));
}
// What a page was filled with, read back; null when it is no such page.
export function dataIn(html) {
  const line = html.split('\n').find((l) => l.startsWith('const DATA = ') && l.endsWith(';'));
  try { return line ? JSON.parse(line.slice('const DATA = '.length, -1)) : null; } catch { return null; }
}

export function writePage(out, sides, compared, title) {
  fs.mkdirSync(path.join(out, 'shots'), { recursive: true });
  const data = {
    title, sizes: compared.sizes,
    sides: sides.map(({ name, commit, drawing }) => ({ name, commit, drawing })),
    states: compared.states.map((state) => ({
      ...state,
      sides: state.sides.map(({ shots, notes }, i) => ({
        notes,
        shots: Object.fromEntries(Object.entries(shots).map(([size, shot]) => {
          const as = `shots/${i + 1}-${path.basename(shot)}`;
          fs.copyFileSync(path.join(sides[i].folder, shot), path.join(out, as));
          return [size, as];
        })),
      })),
    })),
  };
  fs.writeFileSync(path.join(out, 'compare.json'), JSON.stringify(data, null, 2) + '\n');
  fs.writeFileSync(path.join(out, 'index.html'), fillTemplate(TEMPLATE, title, data));
  return data;
}

// ---------- command line ----------

function main(argv) {
  const folders = []; const opts = {};
  for (let i = 0; i < argv.length; i++) {
    const known = argv[i].match(/^--(out|flow-file|title)$/);
    if (known) { opts[known[1]] = argv[++i]; if (opts[known[1]] === undefined) throw new SideError(`${argv[i - 1]} needs a value`); } else if (argv[i].startsWith('--')) throw new SideError(`unknown option ${argv[i]}`); else folders.push(argv[i]);
  }
  if (folders.length < 2 || !opts.out) throw new SideError('usage: compare.mjs <side folder> <side folder>... --out <folder> [--flow-file <file.md>] [--title <words>]');
  const sides = folders.map(readSide);
  const twice = folders.find((f, i) => folders.some((o, j) => j < i && path.resolve(o) === path.resolve(f)));
  if (twice) throw new SideError(`${twice} is given twice; it can only be the same as itself`);
  const file = opts['flow-file'];
  if (file && !fs.existsSync(file)) throw new SideError(`${file}: not found`);
  const flow = file ? namesFrom(fs.readFileSync(file, 'utf8'), path.basename(file, '.md')) : { title: '', names: new Map() };
  const compared = compareSides(sides, { names: flow.names });
  writePage(opts.out, sides, compared, opts.title || flow.title || 'Side by side');
  console.log(`${sides[0].name} beside ${sides[1].name}`);
  for (const state of compared.states) {
    console.log(`  ${state.id}: ${compared.sizes.filter((size) => !state.pairs['0-1'][size].unused).map((size) => { const v = state.pairs['0-1'][size]; return `${size} ${v.is}${v.share ? ` ${v.share < 0.001 ? 'under 0.1' : (v.share * 100).toFixed(1)}%` : ''}`; }).join(', ')}`);
  }
  console.log(`page: ${path.join(opts.out, 'index.html')}`);
}

if (isCommand(import.meta.url)) {
  try { main(process.argv.slice(2)); } catch (e) {
    if (!(e instanceof SideError || e instanceof MapError)) throw e;
    console.error(`compare: ${e.message}`); process.exit(2);
  }
}
