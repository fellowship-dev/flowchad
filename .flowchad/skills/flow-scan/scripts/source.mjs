// source.mjs — the files of a repository: which are read, what they parse to,
// and which file an import means. Nothing in the repository is run.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const { parse } = createRequire(import.meta.url)('./vendor/babel-parser.cjs');

const SKIP_DIR = new Set(['node_modules', 'vendor', 'vendors', 'third_party', 'dist', 'build', 'out', 'coverage', 'target', 'storybook-static', '__tests__', '__mocks__', '__fixtures__', 'test', 'tests', 'e2e', 'cypress', 'playwright', 'fixtures', 'mocks']);
const CODE = /\.(?:[cm]?[jt]s|[jt]sx)$/;
const NOT_OURS = /(?:\.d\.[cm]?ts|\.min\.[cm]?js|\.(?:\w*tests?|\w*spec|stories|story|fixture|mock|bench)\.[cm]?[jt]sx?|\.(?:gen|generated)\.[jt]sx?|\.config\.[cm]?[jt]s)$/;
const OTHER = { '.vue': 'Vue', '.svelte': 'Svelte', '.astro': 'Astro', '.erb': 'Rails views', '.blade.php': 'Blade', '.hbs': 'Handlebars', '.ejs': 'EJS', '.swift': 'Swift', '.kt': 'Kotlin', '.dart': 'Dart' };
const BIG = 1_500_000;

function walk(dir, out, root) {
  let entries;
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { out.unread.push({ file: path.relative(root, dir), why: 'could not be opened' }); return; }
  for (const e of entries.sort((a, b) => (a.name < b.name ? -1 : 1))) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (e.name.startsWith('.') || SKIP_DIR.has(e.name)) continue;
      walk(p, out, root);
    } else if (e.isFile()) {
      const other = Object.keys(OTHER).find((x) => e.name.endsWith(x));
      if (other) out.other[OTHER[other]] = (out.other[OTHER[other]] || 0) + 1;
      else if (e.name === 'package.json') out.packages.push(p);
      else if (/^(?:ts|js)config(?:\.[\w-]+)?\.json$/.test(e.name)) out.configs.push(p);
      else if (/\.html?$/.test(e.name)) out.html.push(p);
      else if (CODE.test(e.name)) { if (NOT_OURS.test(e.name)) out.skipped++; else out.code.push(p); }
    }
  }
}

// JSON with comments and trailing commas, as tsconfig.json allows. Strings are
// stepped over, so a path alias like "@/*" does not open a comment.
export function looseJson(text) {
  const bare = text.replace(/"(?:\\.|[^"\\])*"|\/\/[^\n]*|\/\*[\s\S]*?\*\//g, (m) => (m[0] === '"' ? m : ' '));
  try { return JSON.parse(bare.replace(/"(?:\\.|[^"\\])*"|,(?=\s*[}\]])/g, (m) => (m[0] === '"' ? m : ''))); } catch { return null; }
}

const generated = (text) => /@generated|DO NOT EDIT|eslint-disable \*\/\s*\/\/ @ts-nocheck/i.test(text.slice(0, 600)) || (text.length > 5000 && text.length / (text.split('\n').length) > 400);

function parseCode(text, ext, startLine = 1) {
  const ts = /ts/.test(ext);
  const jsx = !/^\.[cm]?ts$/.test(ext);
  const plugins = [...(jsx ? ['jsx'] : []), ...(ts ? ['typescript'] : ['flow']), 'decorators', 'explicitResourceManagement'];
  return parse(text, { sourceType: 'unambiguous', allowReturnOutsideFunction: true, allowAwaitOutsideFunction: true, startLine, plugins });
}

export class Repo {
  constructor(root, until = Infinity) {
    this.root = fs.realpathSync(root);
    const found = { code: [], html: [], packages: [], configs: [], other: {}, unread: [], skipped: 0 };
    walk(this.root, found, this.root);
    this.other = found.other; this.unread = found.unread; this.skipped = found.skipped;
    this.modules = new Map(); // path -> { file, text, ast, exports }
    this.unreached = 0; for (const p of found.code) { if (Date.now() > until) this.unreached++; else this.read(p); }
    for (const p of found.html) this.readPage(p);
    this.deps = new Set(); this.packages = new Map(); // workspace package name -> { dir, json }
    for (const p of found.packages) {
      const json = looseJson(fs.readFileSync(p, 'utf8'));
      if (!json) continue;
      for (const k of ['dependencies', 'devDependencies', 'peerDependencies']) for (const d of Object.keys(json[k] || {})) this.deps.add(d);
      if (json.name) this.packages.set(json.name, { dir: path.dirname(p), json });
    }
    this.aliases = found.configs.flatMap((p) => this.readAliases(p));
    this.cache = new Map();
  }

  rel(p) { return path.relative(this.root, p).split(path.sep).join('/'); }

  read(p) {
    let text;
    try { text = fs.readFileSync(p, 'utf8'); } catch (e) { this.unread.push({ file: this.rel(p), why: e.code || 'could not be read' }); return; }
    if (text.length > BIG || generated(text)) { this.skipped++; return; }
    try { this.add(p, text, parseCode(text, path.extname(p))); } catch (e) { this.unread.push({ file: this.rel(p), why: `does not parse: ${String(e.message).slice(0, 120)}` }); }
  }

  // The scripts written in a page are code too, at the page's own line numbers.
  readPage(p) {
    const text = fs.readFileSync(p, 'utf8');
    if (text.length > BIG) { this.skipped++; return; }
    let n = 0;
    for (const m of text.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)) {
      if (/\bsrc\s*=/.test(m[1]) || !m[2].trim()) continue;
      const type = m[1].match(/\btype\s*=\s*["']?([^"'\s>]+)/i);
      if (type && !/^(?:module|text\/javascript|application\/javascript)$/i.test(type[1])) continue;
      const at = m.index + m[0].indexOf('>') + 1;
      const line = text.slice(0, at).split('\n').length;
      const key = n++ ? `${p}#${n}` : p;
      try { this.add(key, text, parseCode(m[2], '.js', line), p); } catch (e) { this.unread.push({ file: this.rel(p), why: `a script in it does not parse: ${String(e.message).slice(0, 120)}` }); }
    }
  }

  add(key, text, ast, p = key) {
    const mod = { key, path: p, file: this.rel(p), text, lines: text.split('\n'), ast, page: key !== p || /\.html?$/.test(p) };
    const tag = (node) => { for (const c of children(node)) { c.mod = mod; tag(c); } };
    tag(ast.program); ast.program.mod = mod;
    this.modules.set(key, mod);
  }

  readAliases(p) {
    const json = looseJson(fs.readFileSync(p, 'utf8'));
    const o = json?.compilerOptions;
    if (!o) return [];
    const dir = path.dirname(p); const base = path.resolve(dir, o.baseUrl || '.');
    const out = Object.entries(o.paths || {}).filter(([, to]) => Array.isArray(to)).map(([from, to]) => ({ scope: dir, from, to: to.map((t) => path.resolve(base, t)) }));
    if (o.baseUrl) out.push({ scope: dir, from: '*', to: [path.join(base, '*')] });
    return out;
  }

  file(p) {
    const tries = [p, ...['.ts', '.tsx', '.js', '.jsx', '.mjs', '.mts', '.cjs'].map((x) => p + x), ...['index.ts', 'index.tsx', 'index.js', 'index.jsx', 'index.mjs'].map((x) => path.join(p, x))];
    if (/\.[cm]?jsx?$/.test(p)) tries.push(p.replace(/\.([cm]?)js(x?)$/, '.$1ts$2'), p.replace(/\.js$/, '.tsx'));
    return this.modules.get(tries.find((t) => this.modules.has(t))) || null;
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
    const near = this.aliases.filter((a) => from.path.startsWith(a.scope + path.sep)).sort((a, b) => b.scope.length - a.scope.length || b.from.length - a.from.length);
    for (const a of near) {
      const [head, tail] = a.from.split('*');
      if (tail === undefined ? spec !== a.from : !(spec.startsWith(head) && spec.endsWith(tail))) continue;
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
    const pick = (x) => (typeof x === 'string' ? x : x && typeof x === 'object' ? pick(x.source ?? x.types ?? x.import ?? x.default ?? Object.values(x)[0]) : null);
    const key = sub ? `./${sub}` : '.';
    const entries = json.exports && typeof json.exports === 'object' ? json.exports : json.exports ? { '.': json.exports } : {};
    let to = pick(entries[key] ?? (sub || '.' in entries ? null : entries));
    if (!to) for (const [k, v] of Object.entries(entries)) {
      const [head, tail] = k.split('*');
      if (tail !== undefined && key.startsWith(head) && key.endsWith(tail)) to = pick(v)?.replace('*', key.slice(head.length, key.length - tail.length || undefined));
    }
    const tries = [to, ...(sub ? [sub, `src/${sub}`] : [json.source, json.module, json.main, 'src/index', 'index'])].filter(Boolean);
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
