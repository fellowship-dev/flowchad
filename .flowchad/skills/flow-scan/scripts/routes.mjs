// routes.mjs — the screens of an app, which of them reach a piece of code, and
// which links name a screen that is not there.
import fs from 'node:fs';
import path from 'node:path';
import { at, visit } from './source.mjs';

const tidy = (p) => `/${p.split('/').filter(Boolean).join('/')}`;
const keyName = (p) => p.key?.name ?? p.key?.value;
const prop = (o, name) => o?.type === 'ObjectExpression' ? o.properties.find((p) => p.type !== 'SpreadElement' && keyName(p) === name) : null;
const text = (n) => (n?.type === 'StringLiteral' ? n.value : n?.type === 'TemplateLiteral' && !n.expressions.length ? n.quasis[0].value.cooked : n?.type === 'JSXExpressionContainer' ? text(n.expression) : null);
const attr = (el, name) => el.openingElement.attributes.find((a) => a.type === 'JSXAttribute' && a.name.name === name);

// Files whose place is their address: Next's app and pages folders.
function fileRoute(mod, next) {
  if (!next) return null;
  let m = mod.file.match(/^(?:.*\/)?app\/(.*?)(?:^|\/|(?<=app\/))(page|layout|template|not-found|error|loading)\.[jt]sx?$/) || mod.file.match(/^(?:.*\/)?app\/()(page|layout|template|not-found|error|loading)\.[jt]sx?$/);
  if (m) return { path: tidy(m[1].split('/').filter((s) => !/^(?:\(.*\)|@.*)$/.test(s)).join('/')), dir: path.posix.dirname(mod.file), layout: m[2] !== 'page' };
  m = mod.file.match(/^(?:.*\/)?pages\/(.*)\.[jt]sx?$/);
  if (m && !/^(?:api\/|_document)/.test(m[1])) return m[1] === '_app' ? { path: '/', dir: '', layout: true, all: true } : { path: tidy(m[1].replace(/(?:^|\/)index$/, '')) };
  return null;
}

// TanStack's file ids: _pathless parts and trailing underscores are not in the address.
const idPath = (id) => tidy(id.split('/').filter((s) => s && !s.startsWith('_') && !/^\(.*\)$/.test(s)).map((s) => s.replace(/_$/, '')).join('/').replace(/\/index$/, ''));

export function findRoutes(repo, late = () => false) {
  const routes = []; // { path, node, mod, refs: [AST nodes], layout, under }
  const next = repo.deps.has('next');
  const add = (r) => { routes.push(r); return r; };
  for (const mod of repo.modules.values()) {
    if (late()) break; const here0 = mod;
    if (mod.page) { add({ path: `/${mod.file.split('/').pop()}`, page: true, mod, node: mod.ast.program, refs: [mod.ast.program] }); continue; }
    const f = fileRoute(mod, next);
    if (f) add({ ...f, mod, node: mod.ast.program, refs: [mod.ast.program] });
    const nested = (el, base, up) => { // <Route> inside <Route>
      const p = text(attr(el, 'path')?.value); const index = attr(el, 'index');
      const here = p === null ? base || '/' : p.startsWith('/') ? tidy(p) : tidy(`${base}/${p}`);
      const refs = ['element', 'Component', 'component', 'render', 'children', 'lazy'].map((n) => attr(el, n)?.value).filter(Boolean);
      const kids = el.children.filter((c) => c.type === 'JSXElement'); const inner = kids.some((c) => isRoute(c) || c.openingElement.name.name === 'JSXFragment');
      const r = p !== null || index || inner ? add({ path: here, mod, node: el, refs: [...refs, ...(inner ? [] : kids)], layout: inner && p === null && !index, parents: up, inner }) : null;
      for (const c of el.children) if (c.type === 'JSXElement' || c.type === 'JSXFragment') walkRoutes(c, here, r ? [...up, r] : up);
    };
    const isRoute = (el) => el.type === 'JSXElement' && /(?:^|\.)\w*Route$/.test(tag(el));
    const walkRoutes = (el, base, up) => { if (isRoute(el)) nested(el, base, up); else for (const c of el.children || []) if (/^JSX(?:Element|Fragment)$/.test(c.type)) walkRoutes(c, base, up); };
    const table = (arr, base, up, mod = here0) => {
      for (const e of arr.elements || []) {
        const named = e?.type === 'SpreadElement' ? e.argument : e; const o = named?.type === 'Identifier' ? elsewhere(repo, mod, named.name) : named;
        if (o?.type === 'ArrayExpression') { table(o, base, up, o.mod); continue; }
        if (o?.type !== 'ObjectExpression') continue;
        const p = text(prop(o, 'path')?.value); const kids = prop(o, 'children')?.value; const index = prop(o, 'index');
        if (p === null && !kids && !index) continue;
        const here = p === null ? base || '/' : p.startsWith('/') ? tidy(p) : tidy(`${base}/${p}`);
        const refs = ['element', 'Component', 'component', 'lazy', 'errorElement'].map((n) => prop(o, n)?.value ?? prop(o, n)?.body).filter(Boolean);
        const r = refs.length || kids ? add({ path: here, mod: o.mod, node: o, refs, layout: !!kids && p === null, parents: up, inner: !!kids }) : null;
        if (kids?.type === 'ArrayExpression') table(kids, here, r ? [...up, r] : up, o.mod);
      }
    };
    visit(mod.ast.program, (n) => {
      if (isRoute(n)) { nested(n, '', []); return false; }
      if (n.type !== 'CallExpression') return true;
      const name = n.callee.name ?? n.callee.property?.name ?? n.callee.callee?.name;
      if (n.callee.type === 'CallExpression' && /^create(?:Lazy)?FileRoute$/.test(n.callee.callee.name) && text(n.callee.arguments[0]) !== null) {
        const id = text(n.callee.arguments[0]); const o = n.arguments[0];
        add({ path: idPath(id), id, mod, node: n, refs: ['component', 'errorComponent', 'notFoundComponent', 'pendingComponent'].map((k) => prop(o, k)?.value).filter(Boolean), server: !!prop(o, 'server') && !prop(o, 'component') });
        return true;
      }
      if (n.callee.type === 'CallExpression' && /^createRootRoute/.test(n.callee.callee.name || '') || /^createRootRoute/.test(name || '')) add({ path: '/', id: '', root: true, mod, node: n, refs: n.arguments, layout: true, all: true });
      else if (/^(?:create(?:Browser|Hash|Memory)Router|useRoutes|createRoutesFromElements)$/.test(name || '')) { const a = n.arguments[0]; const list = a?.type === 'Identifier' ? constant(mod, a.name) : a; if (list?.type === 'ArrayExpression') { table(list, '', []); } } else if (name === 'createRoute' && n.arguments[0]?.type === 'ObjectExpression') {
        const o = n.arguments[0]; let up = prop(o, 'getParentRoute'); up = up?.value ?? up; while (up?.body || up?.expression || up?.argument) up = up.type === 'BlockStatement' ? up.body.find((x) => x.type === 'ReturnStatement') : up.body ?? up.expression ?? up.argument;
        add({ own: text(prop(o, 'path')?.value) ?? '', up: up?.type === 'Identifier' ? up.name : null, code: true, path: '/', mod, node: n, refs: ['component', 'errorComponent', 'notFoundComponent', 'pendingComponent'].map((x) => prop(o, x)?.value).filter(Boolean) });
      }
      return true;
    });
  }
  // Routes made one by one, each naming the one around it.
  const coded = routes.filter((r) => r.code); const holds = (r, name) => r.mod.ast.program.body.some((x) => (x.declaration || x).declarations?.some((v) => v.id.name === name && v.start <= r.node.start && v.end >= r.node.end));
  for (const r of coded) r.over = r.up && coded.find((x) => x !== r && holds(x, r.up) && (x.mod === r.mod || !coded.some((y) => y.mod === r.mod && holds(y, r.up)))) || null;
  for (const r of coded) { r.parents = []; for (let x = r.over; x && !r.parents.includes(x); x = x.over) r.parents.unshift(x); r.path = tidy([...r.parents, r].map((x) => x.own).join('/')); }
  for (const r of coded) r.inner = coded.some((x) => x.over === r);
  // A file route whose id starts another's is drawn around it.
  for (const r of routes) {
    if (r.id !== undefined && !r.root && routes.some((x) => x !== r && x.id?.startsWith(`${r.id.replace(/\/$/, '')}/`) && x.id !== r.id) && r.id !== '/') r.layout = /(?:^|\/)_[^/]*$/.test(r.id) || !r.id.endsWith('/');
    if (r.server) r.refs = [];
  }
  const leaves = routes.filter((r) => !r.layout && !r.root && !r.server && !(r.inner && r.parents && r.refs.length === 0));
  for (const r of routes) {
    r.screens = !r.layout && !r.inner ? [r.path] : leaves.filter((x) => x !== r && (r.all || (r.id !== undefined ? x.id?.startsWith(`${r.id}/`) : r.dir !== undefined ? x.dir === r.dir || x.dir?.startsWith(`${r.dir}/`) : x.parents?.includes(r)))).map((x) => x.path);
    if (!r.screens.length) r.screens = [r.path];
  }
  return { routes, leaves };
}
const tag = (el) => { const n = el.openingElement?.name; return n ? (n.type === 'JSXMemberExpression' ? n.property.name : n.name) || '' : ''; };
// A list of routes, or one of them, kept under a name here or in another file.
function elsewhere(repo, mod, name) {
  const own = constant(mod, name); if (own) return own;
  for (const s of mod.ast.program.body) for (const x of s.type === 'ImportDeclaration' ? s.specifiers : []) if (x.local.name === name) {
    const to = repo.resolve(mod, s.source.value); if (!to) return null;
    const out = x.type === 'ImportDefaultSpecifier' ? to.ast.program.body.find((y) => y.type === 'ExportDefaultDeclaration')?.declaration : { type: 'Identifier', name: x.imported?.name };
    return out?.type === 'Identifier' ? constant(to, out.name) : out;
  }
  return null;
}
function constant(mod, name) {
  for (const s of mod.ast.program.body) { const d = s.declaration || s; for (const v of d.declarations || []) if (v.id.name === name) { let i = v.init; while (i?.expression) i = i.expression; return i; } }
  return null;
}

// ---------- which screens reach a declaration ----------

export class Reach {
  constructor(repo, machine, found, late = () => false) {
    this.late = late; this.repo = repo; this.m = machine; this.edges = new Map(); this.to = new Map();
    this.instead = new Map(); // a piece shown in place of the page, and by whom
    this.tables = new Set(found.routes.filter((r) => r.code || r.id !== undefined).flatMap((r) => this.named(r.node))); // a screen that names a route does not draw it
    for (const r of found.routes) {
      if (late()) break; const seen = new Set(); const next = r.refs.flatMap((n) => this.refs(n, r.mod));
      if (r.id !== undefined || r.dir !== undefined) next.push(...[...r.mod.env?.vars.keys() || []].filter((k) => r.refs.length && /^[A-Z]/.test(k) && !r.mod.env.vars.get(k).from).filter(() => r.dir !== undefined).map((k) => `${r.mod.key}#${k}`));
      if (r.page) next.push(`${r.mod.key}#*run*`);
      this.follow(next, r.screens, seen);
    }
    // A sign-in wall stands before every page, but a person meets it as one screen.
    for (const [id, by] of this.instead) this.follow([id], [`in place of the page (${by})`], new Set());
    this.any = found.routes.length > 0;
  }
  follow(next, screens, seen) {
    while (next.length) {
      if (seen.size % 64 === 63 && this.late()) return;
      const id = next.pop(); if (seen.has(id) || this.tables.has(id)) continue; seen.add(id);
      if (!this.to.has(id)) this.to.set(id, new Set());
      for (const s of screens) this.to.get(id).add(s);
      next.push(...this.out(id));
    }
  }
  // The declarations a piece of code names.
  refs(node, mod) {
    this.m.load(mod); const out = new Set();
    visit(node, (n, up) => {
      if (n.type === 'ImportExpression' || (n.type === 'CallExpression' && n.callee.type === 'Import')) { const src = (n.source ?? n.arguments[0]); const to = src?.type === 'StringLiteral' && this.repo.resolve(mod, src.value); if (to) { this.m.load(to); const named = new Set(); visit(node, (x) => { if (x.type === 'MemberExpression' && x.property.name) named.add(x.property.name); return true; }); const all = [...to.out.keys(), ...(to.env.vars.has('*default*') ? ['default'] : [])]; const some = all.filter((x) => named.has(x)); for (const x of some.length ? some : all) out.add(this.target(to, x)); } }
      const name = n.type === 'Identifier' || n.type === 'JSXIdentifier' ? n.name : null;
      if (!name || (up?.type === 'MemberExpression' && up.property === n && !up.computed) || (up?.type === 'ObjectProperty' && up.key === n && !up.shorthand)) return true;
      const s = mod.env.vars.get(name); if (!s) return true;
      out.add(s.from ? this.target(s.from, s.name) : `${mod.key}#${name}`);
      return true;
    });
    return [...out].filter(Boolean);
  }
  // What a component returns early, in place of the page it otherwise draws.
  walls(mod, name) {
    const page = (n) => { let yes = false; visit(n, (x) => { if (yes) return false; if ((x.type === 'Identifier' && x.name === 'children') || (x.type === 'JSXIdentifier' && /^(?:Outlet|Routes|RouterProvider)$/.test(x.name))) yes = true; return !yes; }); return yes; };
    let f = null; for (const s of mod.ast.program.body) { const d = s.declaration || s; if (d.id?.name === name || (name === '*default*' && s.type === 'ExportDefaultDeclaration')) f = d; else for (const v of d.declarations || []) if (v.id.name === name) f = v.init; }
    if (!f || !/Function/.test(f.type) || f.body.type !== 'BlockStatement') return [];
    const out = []; const keep = new Set(); let drawsPage = false;
    visit(f.body, (n) => { if (/Function/.test(n.type)) return false; if (n.type === 'ReturnStatement' && n.argument) { if (page(n.argument)) { drawsPage = true; for (const x of this.refs(n.argument, mod)) keep.add(x); } else out.push(...this.refs(n.argument, mod)); return false; } return true; });
    return drawsPage ? out.filter((x) => !keep.has(x)) : [];
  }
  target(mod, name, seen = new Set()) {
    this.m.load(mod); if (seen.has(mod)) return null; seen.add(mod);
    const e = mod.out.get(name);
    if (e?.from) return this.target(e.from, e.name, seen);
    if (e) { const s = mod.env.vars.get(e.local); return s?.from ? this.target(s.from, s.name, seen) : `${mod.key}#${e.local}`; }
    if (name === 'default') return `${mod.key}#*default*`;
    for (const x of mod.stars) { const t = this.target(x, name, seen); if (t) return t; }
    return null;
  }
  out(id) {
    if (this.edges.has(id)) return this.edges.get(id);
    this.edges.set(id, []);
    const [key, name] = id.split(/#(?=[^#]*$)/); const mod = this.repo.modules.get(key); let got = [];
    if (name === '*run*') { // what a page starts when it opens, in its own files
      this.m.load(mod); const run = [];
      for (const s of mod.ast.program.body) if (s.type === 'ImportDeclaration') { const to = this.repo.resolve(mod, s.source.value, s.specifiers.map((x) => x.imported?.name ?? 'default')); if (to) run.push(`${to.key}#*run*`); } else if (s.type !== 'ExportNamedDeclaration' && !/Declaration$/.test(s.type)) run.push(...this.refs(s, mod)); else for (const d of (s.declaration || s).declarations || []) if (d.init && /^(?:New|Call|Await)Expression$/.test(d.init.type)) run.push(...this.refs(d, mod));
      this.edges.set(id, run); return run;
    }
    for (const s of mod.ast.program.body) {
      const d = s.declaration || s;
      if (name === '*default*' && s.type === 'ExportDefaultDeclaration') got = this.refs(s.declaration, mod);
      else if (d.id?.name === name) got = this.refs(d, mod);
      else for (const v of d.declarations || []) if (v.id.name === name || (v.id.type !== 'Identifier' && mod.env?.vars.has(name) && JSON.stringify(v.id, (k, x) => (k === 'mod' || k === 'loc' ? undefined : x)).includes(`"name":"${name}"`))) got = this.refs(v, mod);
    }
    got = got.filter((x) => x !== id);
    for (const x of this.walls(mod, name)) if (got.includes(x)) { got = got.filter((y) => y !== x); this.instead.set(x, name); }
    this.edges.set(id, got);
    return got;
  }
  named(node) { // the top-level declarations a node sits in
    const out = []; const mod = node.mod;
    for (const s of mod.ast.program.body) {
      if (s.start > node.start || s.end < node.end) continue;
      const d = s.declaration || s; out.push(...(d.id ? [d.id.name] : (d.declarations || []).map((v) => v.id.name)));
      if (s.type === 'ExportDefaultDeclaration') out.push('*default*');
    }
    return out.map((n) => `${mod.key}#${n}`);
  }
  leads(from, to) {
    const goal = new Set(this.named(to)); const next = this.named(from).filter((x) => !goal.has(x)); const seen = new Set();
    while (next.length) { const id = next.pop(); if (goal.has(id)) return true; if (seen.has(id)) continue; seen.add(id); next.push(...this.out(id)); }
    return false;
  }
  // The screens that reach the declaration a node sits in.
  screens(node) {
    const mod = node.mod; const all = new Set();
    for (const id of this.named(node)) for (const x of this.to.get(id) || []) all.add(x);
    if (mod.page) all.add(`/${mod.file.split('/').pop()}`);
    return [...all];
  }
}

// ---------- where an app's settings send an address ----------

const UNREAD = '\0'; // a part of an address that is worked out as the app runs
const bare = (n) => { while (n && /^(?:TS\w+|Parenthesized|Await)Expression$/.test(n.type)) n = n.expression ?? n.argument; return n; };
const isFn = (n) => /Function|ObjectMethod/.test(n?.type || '');
// An address as Next writes it (`/a/:id`, `/a/:path*`, `/a/(\\d+)`), as a regular expression.
function pattern(s, inner = false) {
  let out = ''; let i = 0; const names = new Set(); const next = (re) => { re.lastIndex = i; const m = re.exec(s); if (m) i = re.lastIndex; return m; };
  const plain = (c) => (c === UNREAD ? '.*' : c.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&'));
  while (i < s.length) {
    if (s[i] === '\\') { out += plain(s[i + 1] || ''); i += 2; continue; }
    if (s[i] === '{') { const end = s.indexOf('}', i); if (end < 0) throw new Error('open'); const inside = pattern(s.slice(i + 1, end), true); i = end + 1; out += `(?:${inside})${next(/[*+?]/y)?.[0] || ''}`; continue; }
    const m = next(/([/.]?)(?::(\w+)|(?=\())/y); if (!m) { out += plain(s[i++]); continue; }
    let one = '[^/]+?';
    if (s[i] === '(') { const from = i; let deep = 0; do { if (s[i] === '\\') i++; else if (s[i] === '(') deep++; else if (s[i] === ')') deep--; i++; } while (deep && i < s.length); one = s.slice(from + 1, i - 1); if (deep || /[*+}][^()]*\)[*+{]/.test(one)) throw new Error('open'); }
    const many = next(/[*+?]/y)?.[0]; const step = `${plain(m[1])}(?:${one})`;
    const name = m[2] && !names.has(m[2]) && !inner ? m[2] : null; names.add(m[2]); const kept = (x) => (name ? `(?<g_${name}>${x})` : x);
    out += !many ? `${plain(m[1])}${kept(`(?:${one})`)}` : many === '?' ? kept(`(?:${step})?`) : kept(`(?:${step})${many}`);
  }
  return out;
}
// What `redirects` and `rewrites` hold in the settings of the app in this folder. What cannot be read there may be any address.
function settingsOf(repo, dir) {
  const s = { rules: [], base: '', locales: [] }; const seen = new Set();
  const open = (mod, spec) => repo.resolve(mod, spec) || (spec.startsWith('.') ? ['', '.ts', '.js', '.mjs', '.cjs', '.json'].reduce((got, x) => got || repo.settings(path.resolve(path.dirname(mod.path), spec + x)), null) : null);
  const main = (mod) => { let out = null; for (const x of mod?.ast.program.body || []) if (x.type === 'ExportDefaultDeclaration') out = x.declaration; else if (x.expression?.type === 'AssignmentExpression' && x.expression.left.object?.name === 'module') out = x.expression.right; return out; };
  const required = (n) => (n?.type === 'CallExpression' && n.callee.name === 'require' && text(n.arguments[0]) ? open(n.mod, text(n.arguments[0])) : null);
  // The one value a name is given, here or in another file of the repository.
  const named = (name, mod, deep = 0) => {
    const all = []; if (deep > 9) return null;
    visit(mod.ast.program, (n) => {
      if (isFn(n)) for (const p of n.params) visit(p, (x) => { if (x.type === 'Identifier' && x.name === name) all.push(null); return true; });
      if (n.type === 'FunctionDeclaration' && n.id?.name === name) all.push(n);
      if (n.type === 'VariableDeclarator' && n.id.name === name) all.push(n.init);
      if (n.type === 'VariableDeclarator' && n.id.type === 'ObjectPattern' && n.id.properties.some((x) => x.value?.name === name)) { const to = required(n.init); const key = keyName(n.id.properties.find((x) => x.value?.name === name)); all.push(to ? prop(bare(main(to)), key)?.value ?? named(key, to, deep + 1) : null); }
      if (n.type === 'ImportDeclaration') for (const x of n.specifiers) if (x.local.name === name) { const to = open(mod, n.source.value); all.push(!to ? null : x.type === 'ImportDefaultSpecifier' ? main(to) : x.imported ? named(x.imported.name, to, deep + 1) : null); }
      return true;
    });
    return all.length === 1 ? bare(all[0]) : null;
  };
  const value = (n) => { n = bare(n); for (let i = 0; n?.type === 'Identifier' && i < 9; i++) n = named(n.name, n.mod); return n; };
  const string = (n, deep = 0) => { n = value(n); return !n || deep > 9 ? UNREAD : n.type === 'StringLiteral' ? n.value : n.type === 'TemplateLiteral' ? n.quasis.map((q, i) => q.value.cooked + (i < n.expressions.length ? string(n.expressions[i], deep + 1) : '')).join('') : n.type === 'BinaryExpression' && n.operator === '+' ? string(n.left, deep + 1) + string(n.right, deep + 1) : UNREAD; };
  const add = (kind, o, maybe, vercel) => {
    const source = o ? string(prop(o, 'source').value) : UNREAD; const to = o && prop(o, 'destination') ? string(prop(o, 'destination').value) : UNREAD; const off = (k) => prop(o, k)?.value?.value === false; const when = !!(prop(o, 'has') || prop(o, 'missing'));
    const names = (x) => x.replace(/(:\w+)(?:\(.*\))?[*+?]?/g, '$1'); if (when && names(to.replace(/^https?:\/\/[^/]+/, '')) === names(source)) return; // the same address on another host
    if (vercel && kind === 'rewrites' && /^\/(?:.*\/)?(?:index\.html)?$/.test(to)) return; // the one page of an app that finds its own way from there
    let re = /^/; let sure = !maybe && !when && !source.includes(UNREAD); if (source !== UNREAD) try { re = new RegExp(`^${pattern(source)}/?$`, 'i'); } catch { sure = false; }
    s.rules.push({ kind, source, to, re, sure, vercel, whole: vercel || off('basePath'), spoken: off('locale') });
  };
  const take = (kind, n, maybe = false, vercel = false, deep = 0) => {
    n = bare(n); const more = (x, m = maybe) => take(kind, x, m, vercel, deep + 1); const lost = () => add(kind, null, true, vercel);
    if (!n || /^(?:Null|Boolean)Literal$/.test(n.type) || n.name === 'undefined') return;
    if (deep > 40) lost();
    else if (n.type === 'ArrayExpression') for (const e of n.elements) more(e?.type === 'SpreadElement' ? e.argument : e);
    else if (n.type === 'ObjectExpression') {
      if (prop(n, 'source')) { add(kind, n, maybe, vercel); return; }
      for (const p of n.properties) if (/^(?:beforeFiles|afterFiles|fallback)$/.test(p.type === 'SpreadElement' ? '' : keyName(p))) more(p.value); else lost();
    } else if (isFn(n)) {
      if (n.body.type !== 'BlockStatement') { more(n.body); return; }
      const back = []; visit(n.body, (x) => { if (x.type === 'ReturnStatement') back.push(x.argument); return !isFn(x); }); for (const x of back) more(x, maybe || back.length > 1);
    } else if (n.type === 'ConditionalExpression') { more(n.consequent, true); more(n.alternate, true); } else if (n.type === 'LogicalExpression') { if (n.operator !== '&&') more(n.left, true); more(n.right, true); } else if (n.type === 'Identifier') {
      const id = `${kind} ${n.mod.key}#${n.name}`; if (seen.has(id)) return; seen.add(id);
      const v = named(n.name, n.mod); if (v) more(v); else lost();
      visit(n.mod.ast.program, (x) => { if (x.type === 'CallExpression' && x.callee.object?.name === n.name && /^(?:push|unshift)$/.test(x.callee.property.name)) for (const a of x.arguments) more(a.type === 'SpreadElement' ? a.argument : a, true); else if (x.type === 'AssignmentExpression' && x.left.name === n.name) more(x.right, true); return true; });
    } else if (n.type === 'CallExpression') {
      const how = n.callee.property?.name; const f = n.callee.type === 'Identifier' && n.callee.name !== 'require' ? value(n.callee) : null; const to = required(n); const again = isFn(f) ? f : to && main(to); if (again) { if (seen.has(again)) return; seen.add(again); }
      if (/^(?:concat|filter|flat)$/.test(how)) { more(n.callee.object, maybe || how === 'filter' && n.arguments[0]?.name !== 'Boolean'); if (how === 'concat') n.arguments.forEach((a) => more(a.type === 'SpreadElement' ? a.argument : a)); } else if (/^(?:map|flatMap)$/.test(how) && isFn(n.arguments[0])) more(n.arguments[0]); else if (again) more(again); else lost();
    } else lost();
  };
  const look = (mod, vercel, deep = 0) => {
    if (!mod) return;
    visit(mod.ast.program, (n) => {
      const set = n.type === 'AssignmentExpression' && n.left.type === 'MemberExpression'; const key = set ? n.left.property.name : /^Object(?:Property|Method)$/.test(n.type) ? keyName(n) : null; const v = set ? n.right : n.value ?? n;
      if (key === 'redirects' || key === 'rewrites') { take(key, v, false, vercel); return false; }
      if (key === 'basePath' && !vercel) { const b = string(v); if (/^\/[^\0]+$/.test(b)) s.base = b; }
      if (key === 'i18n' && !vercel) s.locales = (value(prop(value(v), 'locales')?.value)?.elements || []).map((x) => string(x)).filter((x) => !x.includes(UNREAD));
      const from = n.type === 'ImportDeclaration' ? n.source.value : n.type === 'CallExpression' && n.callee.name === 'require' ? text(n.arguments[0]) : null;
      if (from?.startsWith('.') && !deep) look(open(mod, from), vercel, 1); // settings shared between apps
      return true;
    });
  };
  look(['js', 'mjs', 'ts', 'cjs'].reduce((got, x) => got || repo.settings(path.join(dir, `next.config.${x}`)), null), false); look(repo.settings(path.join(dir, 'vercel.json')), true);
  s.rules.sort((a, b) => (a.kind > b.kind) - (a.kind < b.kind)); return s; // redirects are tried first
}
// Does this rule take the address? 'yes', 'perhaps' or null.
function takes(s, r, p, how) {
  let q = how === 'link' ? s.base + p : p;
  if (!r.whole) { if (s.base && !`${q}/`.startsWith(`${s.base}/`)) return null; q = q.slice(s.base.length) || '/'; }
  const spoken = s.locales.includes(split(q)[0]); if (spoken && !r.spoken) q = `/${split(q).slice(1).join('/')}`;
  const fit = (x) => ['x', '1'].some((y) => r.re.test(x.replace(/\0/g, y))) || (x.includes(UNREAD) && fits(x, r.source) ? 'one' : false); const all = r.spoken && !spoken && s.locales.length ? s.locales.map((l) => fit(`/${l}${q}`)) : [fit(q)];
  if (all.every((x) => !x)) return null;
  const got = r.re.exec(q)?.groups; const to = got && r.source !== UNREAD ? r.to.replace(/(\/?):(\w+)(?:\([^()]*\))?[*+?]?/g, (x, bar, name) => (`g_${name}` in got ? `${bar}${(got[`g_${name}`] || '').replace(bar ? /^\// : /^$/, '')}` : x)) : r.to;
  return { by: r.sure && all.every((x) => x === true) ? 'yes' : 'perhaps', to };
}

// ---------- links to nowhere ----------

const split = (p) => p.split('/').filter(Boolean);
const open = (s) => /^(?::|\$|\*|\[)/.test(s) || s === '';
function fits(link, route) {
  const a = split(link); const b = split(route);
  for (let i = 0; i < b.length; i++) {
    if (b[i] === '*' || b[i] === '$' || /^\[{1,2}\.\.\./.test(b[i]) || /^:\w+[*+]$/.test(b[i])) return true;
    if (a[i] === undefined) return /^:\w+\?$|^\{-/.test(b[i]) && b.slice(i).every((x) => /\?$|^\{-/.test(x));
    if (a[i].includes('\0') || open(b[i]) || a[i] === b[i]) continue;
    return false;
  }
  return a.length === b.length;
}
export function deadLinks(repo, found, late = () => false) {
  const out = []; let checked = 0;
  // Pages under a language (`app/[locale]/cups`) are linked to without it where the app's link, or its server, puts it there.
  const placed = [...repo.deps].some((d) => /^(?:next-intl|next-i18next|next-i18n-router|next-international|nextra)$/.test(d)) || [...repo.modules.values()].some((x) => /(?:^|\/)(?:middleware|proxy)\.[cm]?[jt]s$/.test(x.file));
  const paths = found.routes.filter((r) => !r.page).flatMap((r) => [r.path, ...(placed && /^\/(?:\[{1,2}|:|\$)(?:locale|lang|lng|language)\b/.test(r.path) ? [tidy(r.path.split('/').slice(2).join('/'))] : [])]);
  const shape = (n) => (n?.type === 'StringLiteral' ? n.value : n?.type === 'TemplateLiteral' ? n.quasis.map((q, i) => q.value.cooked + (i < n.expressions.length ? '\0' : '')).join('') : n?.type === 'JSXExpressionContainer' ? shape(n.expression) : null);
  const links = []; const linkNodes = new Set(); const hashed = [...repo.modules.values()].some((m) => /\b(?:HashRouter|createHashRouter|createHashHistory|useHashLocation)\b/.test(m.text));
  for (const mod of repo.modules.values()) visit(mod.ast.program, (n, up) => {
    let v = null; let how = '';
    if (n.type === 'JSXAttribute' && (n.name.name === 'href' || n.name.name === 'to') && up.type === 'JSXOpeningElement') { v = n.value; how = up.name.name === 'a' ? 'a' : 'link'; } else if (n.type === 'CallExpression' && /^(?:navigate|redirect|push|replace)$/.test(n.callee.name ?? n.callee.property?.name ?? '') && (n.callee.type === 'Identifier' || /router|navigat|history/i.test(n.callee.object?.name || ''))) { v = n.arguments[0]; how = 'link'; if (v?.type === 'ObjectExpression') v = prop(v, 'to')?.value; }
    const s = shape(v); if (s === null) return true;
    visit(v, (x) => { linkNodes.add(x); return true; });
    if (s.startsWith('#') && !hashed) return true; // a place on this page, or one not made yet
    const p = s.replace(/^#(?=\/)/, '').split(/[?#]/)[0];
    if (!p.startsWith('/') || p.startsWith('//') || p === '/' || p.startsWith('/\0')) return true;
    links.push({ p, node: n, how }); return true;
  });
  if (paths.length < 3) return { out, checked }; // too few pages to say that one is missing
  const said = new Set(); // every other text that names an address: a server's routes, a rewrite
  for (const mod of repo.modules.values()) visit(mod.ast.program, (n) => { if (linkNodes.has(n)) return true; const s = n.type === 'StringLiteral' ? n.value : n.type === 'TemplateElement' ? n.value.cooked : n.type === 'RegExpLiteral' ? n.pattern.replace(/\\\//g, '/').replace(/^\^/, '') : null; if (s && s.includes('/')) for (const x of s.split(/[\s|()]+/)) if (x.startsWith('/')) said.add(tidy(x.replace(/[?#$].*$/, ''))); return true; });
  const onDisk = (p) => [...repo.modules.values()].length && ['public', 'static', 'web/public', 'docs'].some((d) => [p, `${p}.html`, `${p}/index.html`, `${p}.md`, `${p}.mdx`].some((x) => fs.existsSync(path.join(repo.root, d, x))));
  // The app a file belongs to, by its folder; a part shared between apps belongs to each of them.
  const has = (d, ...names) => names.some((x) => fs.existsSync(path.join(d, x))); const kept = new Map(); const settings = (d) => { if (!kept.has(d)) kept.set(d, settingsOf(repo, d)); return kept.get(d); };
  const isApp = (d) => has(d, 'next.config.js', 'next.config.mjs', 'next.config.ts', 'next.config.cjs') || (has(d, 'package.json') && has(d, 'app', 'pages', 'src/app', 'src/pages', 'index.html'));
  const appsOf = (mod) => { for (let d = path.dirname(mod.path); d.startsWith(repo.root); d = path.dirname(d)) { if (isApp(d)) return [settings(d)]; if (d === repo.root) break; } return [...new Set([repo.root, ...repo.parts.map((x) => path.resolve(x.dir))])].map(settings); };
  // Does something answer this address? 'yes', 'perhaps', or null.
  const answers = (p, how, apps, met = []) => {
    if (paths.some((r) => fits(p, r))) return 'yes';
    const start = p.replace(/\0.*$/, ''); const first = `/${split(start)[0] || ''}`;
    if (said.has(tidy(start)) || onDisk(start)) return 'yes';
    if (/\.\w{2,5}$/.test(p) || /^\/(?:api|auth|docs|blog|cdn|static|assets|_next|rss|feed|sitemap)\b/.test(p) || (how === 'a' && !paths.some((r) => `/${split(r)[0] || ''}` === first))) return 'yes'; // something else may answer
    let best = null;
    for (const s of apps()) for (const r of s.rules) {
      if (r.vercel && how === 'link' && !repo.deps.has('next')) continue; // a router in the browser never asks the server
      const got = takes(s, r, p, how); if (!got) continue; const { by } = got;
      let to = got.to.split(/[?#]/)[0]; if (s.locales.includes(split(to)[0])) to = `/${split(to).slice(1).join('/')}`; to = to.replace(/:\w+(?![\w(*+?])/g, '\0');
      if (met.includes(to) || tidy(to) === tidy(p) || (met.length && to.endsWith(p) && !paths.some((x) => fits(to, x)))) continue; // round in a ring, to no page
      if (met.length > 3) { best = 'perhaps'; continue; }
      const there = (r.whole && (s.base || r.kind === 'rewrites')) || r.to.includes('\0') || !/^\/(?![/\0]|$)[^:*+(){}$]*$/.test(to) ? 'yes' : answers(to, 'link', () => [s], [...met, p]); // only an address of the app's own can be looked up
      if (there === 'yes' && by === 'yes') return 'yes'; if (there) best = 'perhaps'; else if (by === 'yes' && r.kind === 'redirects') break;
    }
    return best;
  };
  for (const l of links) {
    if (late()) break; checked++;
    const got = answers(l.p, l.how, () => appsOf(l.node.mod)); if (got !== 'yes') out.push({ path: l.p.replace(/\0/g, '…'), node: l.node, at: at(l.node), perhaps: !!got });
  }
  return { out, checked };
}
