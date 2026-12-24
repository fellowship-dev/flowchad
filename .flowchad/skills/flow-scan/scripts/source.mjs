// source.mjs — the files of a repository: which are read, what they parse to,
// and which file an import means. Nothing in the repository is run.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const { parse } = createRequire(import.meta.url)('./vendor/babel-parser.cjs');

const CODE = /\.(?:[cm]?[jt]s|[jt]sx)$/;
const PAGE = /\.html?$/;
const OTHER = { '.vue': 'Vue', '.mdx': 'MDX', '.svelte': 'Svelte', '.astro': 'Astro', '.erb': 'Rails views', '.blade.php': 'Blade', '.hbs': 'Handlebars', '.ejs': 'EJS', '.swift': 'Swift', '.kt': 'Kotlin', '.dart': 'Dart' };
const BIG = 1_500_000;
const PAGE_SCRIPTS = 200;
export const DEPTH = 1000; // how deep code may be nested; no file a person wrote comes near it

// What is left out, and the words the report uses for it. Nothing is left out without being counted there,
// except node_modules and .git.
const TESTS = 'tests, stories and mocks'; const BUILT = 'built or minified'; const BORROWED = "other people's code"; const GENERATED = 'generated'; const HIDDEN = 'in folders whose name starts with a dot';
const LEFT_FILES = [
  [/\.d\.[cm]?ts$/, 'type declarations'], [/\.min\.[cm]?js$/, BUILT], [/\.(?:\w*tests?|\w*spec|stories|story|fixture|mock|bench)\.[cm]?[jt]sx?$/, TESTS],
  [/\.config\.[cm]?[jt]s$/, 'configuration'],
];
const TEST_DIR = new Set(['__tests__', '__mocks__', '__fixtures__', 'test', 'tests', 'e2e', 'cypress', 'playwright', 'fixtures', 'mocks']);
// These are also ordinary names for a part of an app (src/vendors, app/build), so they are left out only
// where such a folder belongs: at the top of a project, or among the files a site serves as they are.
const TOP_DIR = { dist: BUILT, build: BUILT, out: BUILT, target: BUILT, coverage: BUILT, vendor: BORROWED, vendors: BORROWED };
const ANY_DIR = { 'storybook-static': BUILT, third_party: BORROWED };
const PROJECT = /^(?:package\.json|composer\.json|Gemfile|go\.mod|Cargo\.toml|pom\.xml|build\.gradle(?:\.kts)?|pyproject\.toml)$/;
const SERVED = /^(?:public|static|assets|www|wwwroot)$/;
// What says that code runs on a server or by hand: what it imports, or what its package depends on. Never a folder's
// name, but for `scripts` and `bin` at the top of a project: `workers` and `services` are parts of an app too.
const SERVER = /^(?:express|fastify|koa|hono|@hono\/node-server|@hapi\/hapi|@nestjs\/core)$/;
const ON_SERVER = /^(?:node:|cloudflare:|server-only$|next\/server$|(?:fs|fs\/promises|child_process|worker_threads|cluster|net|tls|dns|http2)$)/; // the parts of Node no browser build stands in for
const DRAWS = /^(?:react|preact|vue|svelte|solid-js|lit|jquery|@angular\/core|vite|webpack|parcel|esbuild)$/;
function leftFolder(name, dir, top) {
  if (name.startsWith('.')) return HIDDEN;
  if (TEST_DIR.has(name)) return TESTS;
  if (Object.hasOwn(ANY_DIR, name)) return ANY_DIR[name];
  return Object.hasOwn(TOP_DIR, name) && (top || SERVED.test(path.basename(dir))) ? TOP_DIR[name] : null;
}
// The texts of an app in one language: `locales/en.json`, or `locales/en/common.json` with a name of its own.
const TEXTS = /(?:^|\/)(?:locales?|messages|translations?|i18n|lang(?:uage)?s?)\/(?:.*?\/)?((?!(?:ui|db|qa)[/.])[a-z]{2}(?:[-_][A-Za-z]{2,4})?)(?:\/(?:.*\/)?([\w-]+))?\.json$/;
// One text among those of a file, whose names may hold dots themselves.
function dig(o, key) {
  if (!o || typeof o !== 'object') return null; if (Object.hasOwn(o, key)) return typeof o[key] === 'string' && o[key].trim() && !/\{\s*\w+\s*,/.test(o[key]) ? o[key] : null; // an empty one falls back to its name, and one with rules inside (`{n, plural, …}`) says what nobody here works out
  for (let i = key.indexOf('.'); i > 0; i = key.indexOf('.', i + 1)) if (Object.hasOwn(o, key.slice(0, i))) { const s = dig(o[key.slice(0, i)], key.slice(i + 1)); if (s !== null) return s; }
  return null;
}
// How many files of code a folder holds that is not opened.
function holds(dir, shut, late) {
  let n = 0; const todo = [dir];
  while (todo.length && !late()) {
    const d = todo.pop(); let entries; try { entries = fs.readdirSync(d, { withFileTypes: true }); } catch { shut(d); continue; }
    for (const e of entries) { if (e.isDirectory()) { if (e.name !== 'node_modules' && e.name !== '.git') todo.push(path.join(d, e.name)); } else if (e.isFile() && (CODE.test(e.name) || PAGE.test(e.name))) n++; }
  }
  return n;
}

function walk(dir, out, root) {
  const rel = (p) => path.relative(root, p).split(path.sep).join('/');
  if (out.late()) { out.unreached++; return; }
  let entries;
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { out.unread.push({ file: rel(dir), why: 'could not be opened' }); return; }
  const top = dir === root || entries.some((e) => PROJECT.test(e.name));
  for (const e of entries.sort((a, b) => (a.name < b.name ? -1 : 1))) {
    const p = path.join(dir, e.name);
    if (e.name === 'node_modules' || e.name === '.git') continue;
    if (e.isDirectory()) {
      const why = leftFolder(e.name, dir, top);
      if (!why) walk(p, out, root); else { const n = holds(p, (d) => out.unread.push({ file: rel(d), why: 'could not be opened' }), out.late); if (n) out.leave(why, `${rel(p)}/`, n); }
    } else if (e.isSymbolicLink()) {
      let folder = false; try { folder = fs.statSync(p).isDirectory(); } catch { /* it leads nowhere */ }
      if (folder || CODE.test(e.name) || PAGE.test(e.name)) out.unfollowed.push(rel(p));
    } else if (e.isFile()) {
      const other = Object.keys(OTHER).find((x) => e.name.endsWith(x));
      if (other) out.other[OTHER[other]] = (out.other[OTHER[other]] || 0) + 1;
      else if (e.name === 'package.json') out.packages.push(p);
      else if (/^(?:ts|js)config(?:\.[\w-]+)?\.json$/.test(e.name)) out.configs.push(p);
      else if (TEXTS.test(rel(p))) out.texts.push(p);
      else if (PAGE.test(e.name)) out.html.push(p);
      else if (CODE.test(e.name)) { const why = LEFT_FILES.find(([re]) => re.test(e.name))?.[1]; if (why) out.leave(why, rel(p)); else out.code.push(p); }
    }
  }
}

// JSON with comments and trailing commas, as tsconfig.json allows. One pass, so no file can make it slow.
export function looseJson(text) {
  const out = []; let comma = -1;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '/' && text[i + 1] === '/') { const end = text.indexOf('\n', i); i = end < 0 ? text.length : end; } else if (c === '/' && text[i + 1] === '*') { const end = text.indexOf('*/', i + 2); i = end < 0 ? text.length : end + 1; } else if (c === '"') {
      const from = i++; while (i < text.length && text[i] !== '"') i += text[i] === '\\' ? 2 : 1;
      out.push(text.slice(from, i + 1)); comma = -1;
    } else if (c === ',') { comma = out.length; out.push(c); } else if (/[\s\ufeff]/.test(c)) out.push(' '); else { if (/[}\]]/.test(c) && comma >= 0) out[comma] = ''; comma = -1; out.push(c); }
  }
  try { return JSON.parse(out.join('')); } catch { return null; }
}

// Text of the repository for a terminal, a page or a file: one line, with what would move the cursor, colour
// the screen or turn the writing around shown as a mark.
export const plain = (s) => String(s ?? '').replace(/\t/g, '  ').replace(/[\u0000-\u001f\u007f-\u009f\u061c\u200e\u200f\u2028-\u202e\u2066-\u2069]/g, '\ufffd');

const reason = (e) => `does not parse: ${e instanceof RangeError ? 'nested too deep' : String(e.message).slice(0, 120)}`;
const generated = (text, name = '') => (/\.(?:gen|generated)\.[jt]sx?$/.test(name) || /@generated|do not (?:manually )?edit|auto-?generated by|eslint-disable \*\/\s*\/\/ @ts-nocheck/i.test(text.slice(0, 600)) ? GENERATED : text.length > 5000 && text.length / (text.split('\n').length) > 400 ? BUILT : null);
// A generated file that asks a server is an app's client, and is read once something imports it. The rest is types and tables.
export const CLIENT = /\b(?:fetch|axios\w*|ky|request|\w*[mM]utator)\s*(?:<[^;]{0,200}>)?\(|\buse(?:Query|Mutation)\b|\burl\s*:\s*[`'"]|\.(?:get|post|put|patch|delete)\s*(?:<[^;]{0,200}>)?\(/;

function parseCode(text, ext, from = {}, decorators = 'decorators') {
  const ts = /ts/.test(ext);
  const jsx = !/^\.[cm]?ts$/.test(ext);
  const plugins = [...(jsx ? ['jsx'] : []), ...(ts ? ['typescript'] : ['flow']), decorators, 'explicitResourceManagement'];
  try { return parse(text, { sourceType: 'unambiguous', allowReturnOutsideFunction: true, allowAwaitOutsideFunction: true, ...from, plugins }); } catch (e) {
    if (decorators !== 'decorators' || !/decorator/i.test(e.message)) throw e;
    return parseCode(text, ext, from, 'decorators-legacy'); // the older kind, as Nest and Angular write it: they may stand before a parameter
  }
}

export class Repo {
  constructor(root, until = Infinity) {
    this.root = fs.realpathSync(root);
    this.left = new Map(); // why -> [{ file, count }]
    this.loaded = new Set(); // names of the files that pages load
    const late = () => Date.now() > until; const found = { code: [], html: [], texts: [], packages: [], configs: [], other: {}, unread: [], unfollowed: [], unreached: 0, late, leave: (...a) => this.leave(...a) };
    walk(this.root, found, this.root);
    this.other = found.other; this.unread = found.unread; this.unfollowed = found.unfollowed;
    this.modules = new Map(); // path -> { file, text, ast, exports }
    this.clients = new Map(); // path of a generated client -> its text, until it is imported
    this.unreached = found.unreached; this.late = late;
    for (const [list, read] of [[found.code, (p) => this.read(p)], [found.html, (p) => this.readPage(p)]]) for (const p of list) { if (late()) this.unreached++; else read(p); }
    this.deps = new Set(); this.parts = []; /* each package of the repository, the innermost first: is it a server? */ this.packages = new Map(); // workspace package name -> { dir, json }
    for (const p of found.packages) {
      const json = this.json(p);
      if (!json) continue;
      for (const k of ['dependencies', 'devDependencies', 'peerDependencies']) if (json[k] && typeof json[k] === 'object') for (const d of Object.keys(json[k])) this.deps.add(d);
      const dir = path.dirname(p) + path.sep; const has = (k, re) => Object.keys(json[k] || {}).some((d) => re.test(d));
      this.parts.push({ dir, server: has('dependencies', SERVER) && !['dependencies', 'devDependencies', 'peerDependencies'].some((k) => has(k, DRAWS)) && !found.html.some((h) => h.startsWith(dir)) });
      if (json.name && typeof json.name === 'string') this.packages.set(json.name, { dir: path.dirname(p), json });
    }
    this.parts.sort((a, b) => b.dir.length - a.dir.length);
    this.aliases = found.configs.flatMap((p) => this.readAliases(p)).sort((a, b) => b.scope.length - a.scope.length || b.from.length - a.from.length);
    this.cache = new Map(); this.textFiles = found.texts;
  }

  // What the app says under this name: in English when it can, else in the first language it has. The files nearest to
  // the code that asks come first, and only those of the parts (`pages:`) it names. When it names none, it is the default
  // part, or what all the others agree on. Null when nothing is found, or when it could be one text or another.
  words(key, parts, mod) {
    if (!this.dictionary) {
      const all = this.textFiles.map((p) => { const [, language, name] = TEXTS.exec(this.rel(p)); return { p, language, name }; }); const own = all.some((x) => /^en/.test(x.language)) ? /^en/ : new RegExp(`^${all[0]?.language}$`);
      this.dictionary = all.filter((x) => own.test(x.language)).map((x) => ({ ...x, texts: this.json(x.p) })).filter((x) => x.texts);
    }
    const cut = key.indexOf(':'); if (cut > 0 && !/\s/.test(key.slice(0, cut))) { parts = [key.slice(0, cut)]; key = key.slice(cut + 1); }
    const near = (x) => { let i = 0; while (i < x.p.length && x.p[i] === mod?.path[i]) i++; return i; }; const files = [...this.dictionary].sort((a, b) => near(b) - near(a));
    const first = (list, name) => { for (const x of list) { const s = dig(x.texts, name); if (s !== null) return s; } return null; };
    const look = (name) => {
      for (const part of parts) { const s = first(files.filter((x) => x.name === part), name) ?? first(files.filter((x) => !x.name), `${part}.${name}`); if (s !== null) return s; }
      if (parts.length) return null; const main = files.filter((x) => !x.name || x.name === 'translation'); if (main.length) { const best = near(main[0]); return first(main.filter((x) => near(x) === best), name); }
      const said = new Set(files.map((x) => dig(x.texts, name)).filter((s) => s !== null)); return said.size === 1 ? [...said][0] : null;
    };
    return look(key) ?? look(`${key}_other`);
  }

  // Code that plainly runs on a server or by hand. In doubt it is taken for the browser's, so that nothing goes unsaid.
  offScreen(mod) {
    if (mod.page || this.loaded.has(path.basename(mod.path))) return false;
    const { interpreter, directives, body } = mod.ast.program; const part = this.parts.find((p) => mod.path.startsWith(p.dir));
    return !!interpreter || !!part?.server || directives.some((d) => d.value.value === 'use server') || /^(?:scripts|bin)[\\/]/.test(path.relative(part?.dir || this.root, mod.path))
      || body.some((s) => s.type === 'ImportDeclaration' && s.importKind !== 'type' && (ON_SERVER.test(s.source.value) || SERVER.test(s.source.value)) && !this.resolve(mod, s.source.value));
  }
  // Does something in the repository name this file: an import, a page, a folder that is imported by a name made on the
  // way? In doubt it does: a file a framework finds by its place or its name, one that starts something by itself, or
  // any file where the code imports what it cannot say, or where files that are not read (.mdx, .vue) may import it.
  used(mod) {
    if (!this.wanted) {
      this.wanted = new Set(); this.folders = []; this.guess = Object.keys(this.other).some((x) => /mdx|astro|vue|svelte/i.test(x));
      for (const m of this.modules.values()) visit(m.ast.program, (n) => {
        const own = /^(?:Import|ExportNamed|ExportAll)Declaration$/.test(n.type) ? n.source : null;
        const src = own || (n.type === 'ImportExpression' ? n.source : n.type === 'CallExpression' && (n.callee.type === 'Import' || n.callee.name === 'require') ? n.arguments[0] : null);
        if (n.type === 'MemberExpression' && /^(?:glob|globEager|context)$/.test(n.property.name) && /^(?:MetaProperty|Identifier)$/.test(n.object.type) && (n.object.type === 'MetaProperty' || n.object.name === 'require')) this.guess = true;
        if (!src) return true;
        if (src.type === 'StringLiteral') { const to = this.resolve(m, src.value); if (to && to !== m) this.wanted.add(to.key); } else {
          const head = src.type === 'TemplateLiteral' ? src.quasis[0].value.cooked : ''; if (/^\.{1,2}\//.test(head)) this.folders.push(path.resolve(path.dirname(m.path), head.slice(0, head.lastIndexOf('/') + 1)) + path.sep); else this.guess = true;
        }
        return true;
      });
    }
    return this.guess || this.wanted.has(mod.key) || mod.page || this.loaded.has(path.basename(mod.path)) || this.folders.some((f) => mod.path.startsWith(f))
      || /(?:^|\/)(?:app|pages|routes)\//.test(mod.file) || /^(?:index|main|app|root|entry|client|server|_)/i.test(path.basename(mod.path)) || mod.ast.program.body.some((s) => s.type === 'ExpressionStatement');
  }
  leave(why, file, count = 1) { if (!this.left.has(why)) this.left.set(why, []); this.left.get(why).push({ file, count }); }
  // What a file says, or null with the reason noted.
  text(p) {
    try {
      if (fs.statSync(p).size > BIG) { this.leave('over 1.5 MB', this.rel(p)); return null; }
      return fs.readFileSync(p, 'utf8');
    } catch (e) { this.unread.push({ file: this.rel(p), why: e.code || 'could not be read' }); return null; }
  }
  json(p) {
    const text = this.text(p); if (text === null) return null;
    const json = looseJson(text); if (json && typeof json === 'object') return json;
    this.unread.push({ file: this.rel(p), why: 'is not JSON' }); return null;
  }

  rel(p) { return path.relative(this.root, p).split(path.sep).join('/'); }

  read(p) {
    const text = this.text(p); if (text === null) return;
    const why = generated(text, p); if (why) { this.leave(why, this.rel(p)); if (why === GENERATED && CLIENT.test(text)) this.clients.set(p, text); return; }
    try { this.add(p, text, parseCode(text, path.extname(p))); } catch (e) { this.unread.push({ file: this.rel(p), why: reason(e) }); }
  }

  // The scripts written in a page are code too, at the page's own line numbers. Read from front to back once: a
  // script that is never closed runs to the end of the page, as it does in a browser.
  readPage(p) {
    const text = this.text(p); if (text === null) return;
    const lines = text.split('\n'); const open = /<script(?=[\s/>])/gi; const close = /<\/script(?=[\s/>])/gi; let n = 0; let line = 1; let counted = 0;
    for (let m = open.exec(text); m; m = open.exec(text)) {
      const at = text.indexOf('>', m.index) + 1; if (!at) return;
      const about = text.slice(m.index + 7, at - 1); close.lastIndex = at; const end = close.exec(text)?.index ?? text.length; open.lastIndex = end;
      const src = about.match(/\bsrc\s*=\s*["']?([^"'\s>?#]*)/i); if (src) { this.loaded.add(path.posix.basename(src[1])); continue; }
      const type = about.match(/\btype\s*=\s*["']?([^"'\s>]+)/i);
      if (type && !/^(?:module|text\/javascript|application\/javascript)$/i.test(type[1])) { if (/babel|jsx|typescript/i.test(type[1])) this.unread.push({ file: this.rel(p), why: `a script of type ${type[1].slice(0, 40)} in it is not read` }); continue; }
      const code = text.slice(at, end); if (!code.trim()) continue;
      if (n === PAGE_SCRIPTS || this.late()) { this.unread.push({ file: this.rel(p), why: `only its first ${n} scripts were read` }); return; }
      for (let i = text.indexOf('\n', counted); i >= 0 && i < at; i = text.indexOf('\n', i + 1)) line++;
      counted = at;
      const key = n++ ? `${p}#${n}` : p;
      try { this.add(key, text, parseCode(code, '.js', { startLine: line, startIndex: at, startColumn: at - text.lastIndexOf('\n', at - 1) - 1 }), p, lines); } catch (e) { this.unread.push({ file: this.rel(p), why: `a script in it ${reason(e)}` }); }
    }
  }

  add(key, text, ast, p = key, lines = text.split('\n')) {
    const mod = { key, path: p, file: this.rel(p), text, lines, ast, page: key !== p || /\.html?$/.test(p) };
    let row = [ast.program]; ast.program.mod = mod;
    for (let deep = 0; row.length; deep++) { if (deep > DEPTH) throw new Error(`nested more than ${DEPTH} deep`); const next = []; for (const node of row) for (const c of children(node)) { c.mod = mod; next.push(c); } row = next; }
    this.modules.set(key, mod);
  }

  readAliases(p) {
    const o = this.json(p)?.compilerOptions;
    if (!o || typeof o !== 'object') return [];
    const dir = path.dirname(p); const from = typeof o.baseUrl === 'string' ? o.baseUrl : null; const base = path.resolve(dir, from || '.');
    const out = Object.entries(o.paths || {}).filter(([, to]) => Array.isArray(to)).map(([name, to]) => ({ scope: dir, from: name, parts: name.split('*'), to: to.filter((t) => typeof t === 'string').map((t) => path.resolve(base, t)) }));
    if (from) out.push({ scope: dir, from: '*', parts: ['', ''], to: [path.join(base, '*')] });
    return out;
  }

  file(p) {
    const tries = [p, ...['.ts', '.tsx', '.js', '.jsx', '.mjs', '.mts', '.cjs'].map((x) => p + x), ...['index.ts', 'index.tsx', 'index.js', 'index.jsx', 'index.mjs'].map((x) => path.join(p, x))];
    if (/\.[cm]?jsx?$/.test(p)) tries.push(p.replace(/\.([cm]?)js(x?)$/, '.$1ts$2'), p.replace(/\.js$/, '.tsx'));
    const hit = tries.find((t) => this.modules.has(t) || this.clients.has(t)); if (this.clients.has(hit)) this.open(hit);
    return this.modules.get(hit) || null;
  }
  // Read to follow what goes through it, never to be judged: nobody writes in it by hand.
  open(p) {
    const text = this.clients.get(p); this.clients.delete(p); if (this.late()) return;
    try { this.add(p, text, parseCode(text, path.extname(p))); } catch { return; }
    const list = this.left.get(GENERATED).filter((x) => x.file !== this.rel(p)); if (list.length) this.left.set(GENERATED, list); else this.left.delete(GENERATED);
    this.modules.get(p).made = true;
  }

  // The module an import means, or null when it is not in this repository.
  resolve(from, spec, names = []) {
    const id = `${from.key}\n${spec}`;
    if (this.cache.has(id)) return this.cache.get(id);
    const found = this.find(from, spec.replace(/[?#].*$/, ''), names);
    this.cache.set(id, found);
    return found;
  }

  find(from, spec, names) {
    if (spec.startsWith('.')) return this.file(path.resolve(path.dirname(from.path), spec));
    for (const a of this.aliases) {
      const [head, tail] = a.parts;
      if ((tail === undefined ? spec !== a.from : !(spec.startsWith(head) && spec.endsWith(tail))) || !from.path.startsWith(a.scope + path.sep)) continue;
      const star = spec.slice(head.length, tail ? spec.length - tail.length : undefined);
      for (const t of a.to) { const m = this.file(t.replace('*', star)); if (m) return m; }
    }
    const name = [...this.packages.keys()].filter((n) => spec === n || spec.startsWith(`${n}/`)).sort((a, b) => b.length - a.length)[0];
    if (name) { const m = this.inPackage(this.packages.get(name), spec.slice(name.length + 1)); if (m) return m; }
    if (/^[@~]\//.test(spec)) { // the usual aliases, set in a bundler's own file
      for (let d = path.dirname(from.path); d.startsWith(this.root); d = path.dirname(d)) {
        const m = this.file(path.join(d, 'src', spec.slice(2))) || this.file(path.join(d, spec.slice(2)));
        if (m) return m;
      }
    }
    // A built file a page loads by its address: the one source that exports all of these names.
    if (spec.startsWith('/') && names.length > 2) {
      const all = [...this.modules.values()].filter((m) => names.every((n) => exportedNames(m).has(n)));
      if (all.length === 1) return all[0];
    }
    return null;
  }

  inPackage({ dir, json }, sub) {
    const pick = (x) => { while (x && typeof x === 'object') x = x.source ?? x.types ?? x.import ?? x.default ?? Object.values(x)[0]; return typeof x === 'string' ? x : null; };
    const key = sub ? `./${sub}` : '.';
    const entries = json.exports && typeof json.exports === 'object' ? json.exports : json.exports ? { '.': json.exports } : {};
    let to = pick(entries[key] ?? (sub || '.' in entries ? null : entries));
    if (!to) for (const [k, v] of Object.entries(entries)) {
      const [head, tail] = k.split('*');
      if (tail !== undefined && key.startsWith(head) && key.endsWith(tail)) to = pick(v)?.replace('*', key.slice(head.length, key.length - tail.length || undefined));
    }
    const tries = [to, ...(sub ? [sub, `src/${sub}`] : [json.source, json.module, json.main, 'src/index', 'index'])].filter((t) => t && typeof t === 'string');
    for (const t of tries) { const m = this.file(path.join(dir, t)) || this.file(path.join(dir, t.replace(/(^|\/)dist\//, '$1src/'))); if (m) return m; }
    return null;
  }
}

const DULL = new Set(['loc', 'start', 'end', 'mod', 'leadingComments', 'trailingComments', 'innerComments', 'extra', 'range', 'errors', 'comments', 'tokens', 'typeAnnotation', 'typeParameters', 'returnType']);
export function* children(node) {
  for (const k in node) {
    if (DULL.has(k)) continue;
    const v = node[k];
    if (Array.isArray(v)) { for (const c of v) if (c && typeof c.type === 'string') yield c; } else if (v && typeof v.type === 'string') yield v;
  }
}
export function visit(node, fn, up = null) {
  if (fn(node, up) === false) return;
  for (const c of children(node)) visit(c, fn, node);
}

function exportedNames(mod) {
  if (mod.names) return mod.names;
  const out = new Set();
  for (const s of mod.ast.program.body) {
    if (s.type !== 'ExportNamedDeclaration') continue;
    for (const x of s.specifiers) out.add(x.exported.name ?? x.exported.value);
    if (s.declaration?.id) out.add(s.declaration.id.name);
    for (const d of s.declaration?.declarations || []) if (d.id.type === 'Identifier') out.add(d.id.name);
  }
  return (mod.names = out);
}

export const at = (node) => `${node.mod.file}:${node.loc.start.line}`;
export const spot = (node) => `${node.mod.file}:${node.start}`;
