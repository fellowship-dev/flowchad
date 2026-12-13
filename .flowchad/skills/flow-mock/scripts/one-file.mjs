#!/usr/bin/env node
// one-file.mjs — the page of two builds as one HTML file that needs no frames, for a host
// that shows one file and allows no frames. It shows one build at a time, with the list of
// states and a switch Today / The fix.
//
//   node one-file.mjs --page <folder> --out <file.html>
//
// The folder is what page.mjs --before --after wrote: index.html, before/ and after/. What
// cannot be packed stops it. What the two builds would share in one page is named as a
// warning, here and in the page's own list: apart.mjs keeps the rest apart. Whether the file
// shows what the builds show is for photograph-one-file.mjs to see.
// Exit: 0 written, 2 cannot be packed. Node built-ins only.

import fs from 'node:fs';
import path from 'node:path';
import { Script } from 'node:vm';
import { isCommand } from '../../flow-walk/scripts/flowmap.mjs';
import { dataIn } from '../../flow-diff/scripts/compare.mjs';
import { buildId } from './page.mjs';
import { apart } from './apart.mjs';

export class PackError extends Error {}
const SIDES = { before: 'today’s page', after: 'the fix' };
const VERDICTS = ['same', 'differs', 'moving', 'unknown'];

const TYPES = { svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', ico: 'image/x-icon', woff: 'font/woff', woff2: 'font/woff2', ttf: 'font/ttf', otf: 'font/otf', mp4: 'video/mp4', webm: 'video/webm', mp3: 'audio/mpeg', json: 'application/json' };
const inline = (file) => `data:${TYPES[path.extname(file).slice(1).toLowerCase()] || 'application/octet-stream'};base64,${fs.readFileSync(file).toString('base64')}`;
const quoted = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// What an app may use that one page cannot give to each build anew. Found by its name in the
// script, so a library that only has it counts too.
const SHARED = [
  [/\bcustomElements\.define\b/, 'customElements.define', 'an element keeps the class of the build that ran first'],
  [/\bregisterProperty\(/, 'CSS.registerProperty', 'a registered property stays'],
  [/\bindexedDB\b/, 'indexedDB', 'where the host allows it, what one build keeps there the other finds'],
  [/\bcaches\.(open|match)\b/, 'caches', 'where the host allows it, what one build keeps there the other finds'],
  [/\bserviceWorker\.register\b/, 'navigator.serviceWorker.register', 'a service worker stays'],
  [/\bnew SharedWorker\b/, 'SharedWorker', 'it is not stopped'],
  [/\.(showModal|showPopover|requestFullscreen)\(/, 'showModal, showPopover or requestFullscreen', 'what it opens may lie over the bar with the switch'],
  [/\.attachShadow\(/, 'attachShadow', 'a height in vh inside a shadow tree counts the bar too'],
  [/\bdocument\.write(ln)?\(/, 'document.write', 'it would wipe the page, the bar with it'],
  [/(^|[;{}])\s*location\s*=[^=]/m, 'location = …', 'by its bare name that does not count as leaving the page'],
];
const SHORT = /@media[^{]*\b(min-|max-)?height\s*[:<>=]|@media[^{]*[<>=]\s*height\b/;

// The sentences were written for a page that says Proposed. What stands in quotation marks
// is the app's own and stays as it is.
export const asTheFix = (text) => text.split(/(“[^”]*”)/).map((part, i) => (i % 2 ? part : part.replace(/\b(t)he proposal\b/gi, (_, t) => `${t}he fix`))).join('');

const attribute = (tag, name) => { const m = tag.match(new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i')); return m ? m[1] ?? m[2] ?? m[3] : null; };

// One build: { html, app, files: { name: text }, warnings }. `files` holds a style sheet as
// its text and anything else as a data: address.
export function packBuild(dir, key) {
  const where = `${key}/app.html`; const no = (text) => { throw new PackError(`${key}/${text}`); };
  if (!fs.existsSync(path.join(dir, 'app.html'))) no('app.html is not there: this is not a page of two builds');
  const all = fs.readdirSync(dir, { recursive: true }).map(String).filter((f) => fs.statSync(path.join(dir, f)).isFile()).map((f) => f.split(path.sep).join('/'));
  const used = new Set(['app.html', 'NOTICES.txt']); const files = {}; const warnings = [];
  const local = (address, from, by) => {
    if (/^([a-z][a-z0-9+.-]*:|\/)/i.test(address)) no(`${by} asks for ${address}: this file holds only what lies in the folder`);
    const name = path.posix.normalize(path.posix.join(path.posix.dirname(from), decodeURIComponent(address.split(/[?#]/)[0])));
    if (!all.includes(name)) no(`${by} asks for ${address}, which is not in the folder`);
    used.add(name); return name;
  };
  const embedded = (address) => /^(data:|blob:|#|about:)/i.test(address) || !address.trim();
  const styled = (text, from, by = from) => {
    if (/@import\b/i.test(text.replace(/\/\*[\s\S]*?\*\//g, ''))) no(`${by} has an @import: put that style sheet in`);
    return text.replace(/\/\*[\s\S]*?\*\/|url\(\s*(?:"([^"]*)"|'([^']*)'|([^"')\s]+))\s*\)/gi, (whole, a, b, c) => { const address = a ?? b ?? c; return address === undefined || embedded(address) ? whole : `url("${inline(path.join(dir, local(address, from, by)))}")`; });
  };
  const sheet = (name) => { files[name] ??= styled(fs.readFileSync(path.join(dir, name), 'utf8'), name); return name; };

  let html = fs.readFileSync(path.join(dir, 'app.html'), 'utf8').replace(/<!--(?!\[)[\s\S]*?-->/g, '');
  const scripts = [...html.matchAll(/(<script\b[^>]*>)([\s\S]*?)<\/script\s*>/gi)];
  if (scripts.length !== 1) no(`app.html has ${scripts.length} scripts: one can be packed`);
  const [[whole, tag, inside]] = scripts; const src = attribute(tag, 'src');
  if (attribute(tag, 'type') && !/^(text|application)\/javascript$/i.test(attribute(tag, 'type'))) no(`app.html has a script of the type ${attribute(tag, 'type')}: only a classic one can be packed, such as a build in the form "iife"`);
  if (!src || inside.trim()) no('app.html has its script written in it: put it in a file of its own');
  const script = local(src, 'app.html', 'app.html');
  for (const [bad, text] of [[/<base\b/i, 'a <base>'], [/<(iframe|object|embed|frame)\b/i, 'a frame'], [/http-equiv\s*=\s*["']?refresh/i, 'a refresh'], [/\ssrcset\s*=/i, 'a srcset']]) if (bad.test(html)) no(`app.html has ${text}, which cannot be packed`);
  if (/<[a-z][^>]*\son[a-z]+\s*=/i.test(html)) warnings.push('app.html has handlers written into its tags: they do not see what the script declares');
  html = styled(html.replace(whole, () => ''), 'app.html').replace(/<meta\b[^>]*http-equiv\s*=\s*["']?content-security-policy[^>]*>/gi, '')
    .replace(/<link\b[^>]*>/gi, (link) => (/\bstylesheet\b/i.test(attribute(link, 'rel') || '') ? (embedded(attribute(link, 'href') || '') ? no('app.html has a style sheet without a file') : link.replace(/(\shref\s*=\s*)("[^"]*"|'[^']*'|[^\s>]+)/i, (_, name) => `${name}"flow-file:${sheet(local(attribute(link, 'href'), 'app.html', 'app.html'))}"`)) : ''))
    .replace(/<(?:img|source|video|audio|input|image|use|track)\b[^>]*>/gi, (el) => el.replace(/(\s(?:src|poster|href|xlink:href)\s*=\s*)("[^"]*"|'[^']*'|[^\s>]+)/gi, (both, name, value) => { const address = value.replace(/^["']|["']$/g, ''); return embedded(address) ? both : `${name}"${inline(path.join(dir, local(address, 'app.html', 'app.html')))}"`; }));

  let js = fs.readFileSync(path.join(dir, script), 'utf8');
  // The files that a build tool leaves beside the script, by the one form that can be told.
  for (const name of all.filter((f) => ![script, 'app.html', 'NOTICES.txt'].includes(f))) {
    const call = `new __flow.File(${JSON.stringify(name)},`; const form = new RegExp(`\\bnew URL\\(\\s*(["'\`])(?:\\./)?${quoted(name)}\\1\\s*,`, 'g');
    js = js.replace(form, () => { if (/\.css$/i.test(name)) sheet(name); else files[name] ??= inline(path.join(dir, name)); used.add(name); return call; });
    const rest = js.replaceAll(call, ''); if (rest.includes(name) || (!used.has(name) && rest.includes(path.posix.basename(name)))) no(`${script} names ${name} in a way that cannot be packed: only new URL('${name}', …) can`);
  }
  for (const name of all) if (!used.has(name)) warnings.push(`${name} is left out: nothing in app.html, its style sheets or its script names it`);
  if (/\bimport\s*\(/.test(js)) warnings.push('its script may load another one while it runs, which a closed page refuses');

  // The app's way out of its own page. A function's own names stand in for the bare ones.
  const turned = {};
  for (const name of ['parent', 'top', 'location']) js = js.replace(new RegExp(`(?<![\\w$.])(?:window|globalThis|self|document)\\s*\\??\\.\\s*${name}(?![\\w$])`, 'g'), () => { turned[name] = (turned[name] || 0) + 1; return `__flow.${name}`; });
  if (!turned.parent) warnings.push('its script never says window.parent: it may not tell which state it is in');
  for (const [seen, name, why] of SHARED) if (seen.test(js)) warnings.push(`its script has ${name}: ${why}`);
  if (SHORT.test([js, html, ...Object.entries(files).filter(([f]) => /\.css$/i.test(f)).map(([, text]) => text)].join('\n'))) warnings.push('a media query asks for the height of the window, and that counts the bar too');
  // Inside a script element these two would end it, or hide its end.
  js = js.replace(/<!--/g, '<\\!--').replace(/<\/(script)/gi, '<\\/$1');
  const app = `function (__flow, location, parent, top) { return (function () {\n${js}\n}).call(this); }`;
  try { new Script(`(${app})`); } catch (e) { no(`${script} cannot be packed as a classic script: ${e.message}`); }
  return { html, app, files, warnings };
}

export function packPage(dir) {
  const index = path.join(dir, 'index.html'); const data = fs.existsSync(index) ? dataIn(fs.readFileSync(index, 'utf8')) : null;
  if (!data?.groups || !data.compared || !Array.isArray(data.notices)) throw new PackError(`${index} is not a page of two builds: write one with page.mjs --before --after`);
  const warnings = []; const builds = {};
  for (const s of data.groups.flatMap((g) => g.states)) if (!VERDICTS.includes(s.verdict) || !s.says) throw new PackError(`${index} says “${s.verdict}” of ${s.id}, which is not known here: write it again with this page.mjs`);
  if (!data.builds) throw new PackError(`${index} does not say which builds it speaks of, so its findings may be of others: write it again with this page.mjs`);
  for (const key of Object.keys(SIDES)) {
    builds[key] = packBuild(path.join(dir, key), key); warnings.push(...builds[key].warnings.map((text) => `${key}: ${text}`));
    if (data.builds[key] !== buildId(path.join(dir, key))) throw new PackError(`${key}/ is not the build that ${index} speaks of: run sides.mjs and page.mjs again`);
  }
  const both = []; const viewport = (html) => html.match(/<meta\b[^>]*name\s*=\s*["']?viewport\b[^>]*>/i)?.[0] ?? '<meta name="viewport" content="width=device-width, initial-scale=1">';
  if (viewport(builds.before.html) !== viewport(builds.after.html)) both.push('the two builds have another viewport tag each, and the one of today’s page holds for both');
  warnings.push(...both);

  const contents = []; const files = {};
  for (const [key, build] of Object.entries(builds)) files[key] = Object.fromEntries(Object.entries(build.files).map(([name, text]) => { if (!contents.includes(text)) contents.push(text); return [name, contents.indexOf(text)]; }));
  const shared = [...new Set(builds.before.warnings.concat(builds.after.warnings, both))];
  const shown = {
    ...data, groups: data.groups.map((g) => ({ ...g, states: g.states.map((s) => ({ ...s, says: asTheFix(s.says) })) })),
    notices: data.notices.map(([text, href]) => [asTheFix(text), fs.readFileSync(path.join(dir, href), 'utf8')]),
    notes: ['Here the two builds take turns in one page. A switch starts the other one afresh and brings it to the state you picked, so what you did before it is gone. What is said of each state was found with each build on a page of its own.', ...(shared.length ? [`Not looked after in this file: ${shared.join('; ')}.`] : [])],
  };
  const json = (x) => JSON.stringify(x).replace(/</g, '\\u003c'); const text = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
${viewport(builds.before.html)}
<meta http-equiv="Content-Security-Policy" content="connect-src 'none'; frame-src 'none'; form-action 'none'">
<title>${text(data.title)}</title>
</head>
<body>
<script>
const FLOW = ${json({ data: shown, html: { before: builds.before.html, after: builds.after.html }, files, contents, app: {} })};
</script>
${Object.entries(builds).map(([key, { app }]) => `<script>\nFLOW.app.${key} = ${app};\n</script>`).join('\n')}
<script>
(${apart})(FLOW);
</script>
</body>
</html>
`;
  return { html, warnings, states: data.groups.flatMap((g) => g.states).length };
}

function main(argv) {
  const given = (name) => { const i = argv.indexOf(`--${name}`); return i < 0 ? null : argv[i + 1]; };
  if (!given('page') || !given('out')) throw new PackError('usage: one-file.mjs --page <folder> --out <file.html>');
  const { html, warnings, states } = packPage(given('page'));
  fs.mkdirSync(path.dirname(path.resolve(given('out'))), { recursive: true }); fs.writeFileSync(given('out'), html);
  for (const text of warnings) process.stdout.write(`  ! ${text}\n`);
  process.stdout.write(`${given('out')}: two builds and ${states} states in one file of ${(Buffer.byteLength(html) / 1e6).toFixed(1)} MB, ${warnings.length} warnings. photograph-one-file.mjs sees whether it shows what they show.\n`);
}

if (isCommand(import.meta.url)) try { main(process.argv.slice(2)); } catch (e) { process.stderr.write(`one-file: ${e instanceof PackError ? e.message : e.stack}\n`); process.exitCode = 2; }
