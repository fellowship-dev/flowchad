// machine.mjs — reads a program by working through it with unknown values, so a
// screen can be asked "what do you show when this request fails?" without
// running any of the repository's code.
//
// A value is known (a literal, an object, a function) or a symbol with a name.
// A condition on a symbol takes both sides and keeps both answers. One request
// at a time can be told to fail, to answer "none", or to stay unanswered; the
// path that reaches it is the one followed.
import { spot, visit } from './source.mjs';
import { Lent } from './lent.mjs';
import { LOCAL, OUTSIDE, READS, REMOTE, callUnknown, external, globalValue, last, madeSo, member, settleClient, tableCells } from './library.mjs';

export const lit = (v) => ({ k: 'lit', v });
export const UNDEF = lit(undefined); export const NULL = lit(null); export const TRUE = lit(true); export const FALSE = lit(false);
export const bool = (b) => (b ? TRUE : FALSE);
export const sym = (id, more) => ({ k: 'sym', id: brief(id, 400), ...more });
export const native = (name, call) => ({ k: 'native', name, call });
export const arr = (items, open = false) => ({ k: 'arr', items, open });
export const obj = (props = {}, more = {}) => ({ k: 'obj', props: new Map(Object.entries(props).map(([n, v]) => [n, { v }])), ...more });
export const ok = (v, f = false) => (v?.k === 'promise' ? { ...v, f: v.f || f } : { k: 'promise', s: 'ok', v, f });
export const fail = (v) => ({ k: 'promise', s: 'fail', v, f: true });
export const PENDING = { k: 'promise', s: 'pending', v: UNDEF, f: false };
export const ERROR = sym('the error', { t: true, err: true, whole: true });
// Whatever is made of a failure keeps these words in its name, so a condition on it can be told from any other.
const CLIENTS = /(?:^|\.|[a-z])(?:[cC]lient|[aA]pi|API|[sS]dk|SDK|[sS]ervice|[rR]epository|[bB]ackend|[gG]ateway)\b(?<!query[cC]lient)/; // what a thing is called that asks a server
export const HINGE = /the error|error@/;
export const REFUSED = /\brefused\./; // what came with a refusal and says nothing of it, as `answers` names it

export class Thrown { constructor(value, crash = null) { this.value = value; this.crash = crash; } }
export class Paused {}
export class TooMuch {}

function hash(s) { let h = 5381; for (let i = 0; i < s.length; i++) h = (h * 33 + s.charCodeAt(i)) >>> 0; return h.toString(36); }
// A long name cut short: it still says whether it is made of the failure.
export function brief(s, max) { return s.length > max ? `${s.slice(0, max / 2)}~${hash(s)}${HINGE.test(s) ? ' of the error' : ''}` : s; }
export const isFn = (v) => v?.k === 'fn' || v?.k === 'native';
const LISTS = /^(?:columns|columnDefs|items|menu|actions|buttons|tabs)$/; // what a package is given to draw entry by entry
export const isLit = (v, x) => v.k === 'lit' && v.v === x;
// The two sides of a conditional are compared, and named, by their text. A value changed under one condition after
// another doubles each time, so the text is kept in full only up to LONG characters. Longer than that, a conditional
// that holds an element or a function of the repository is carried under a short name, so both sides can still be
// drawn and pressed, as long as the two come to no more than HEAVY characters (what is under a short name counts in
// full). Data alone, and anything heavier, becomes one unknown value.
const LONG = 6000; const HEAVY = 300_000;
function holds(v, seen = new Set(), deep = 0) { // each value is looked at once, and no more than a few thousand of them
  if (!v || typeof v !== 'object' || deep > 8 || seen.size > 4000 || seen.has(v)) return false; seen.add(v);
  if (v.k === 'jsx' || v.k === 'fn') return true;
  const of = v.k === 'cond' ? [v.a, v.b] : v.k === 'arr' ? v.items : v.k === 'spread' || v.k === 'promise' ? [v.v] : v.k === 'obj' ? [...v.props.values()].map((s) => s.v) : [];
  return of.some((x) => holds(x, seen, deep + 1));
}
const SAYS = (id) => ['error', 'success', 'loading', 'promise', 'dismiss', ...(/^react-hot-toast/.test(id) ? ['custom'] : /^react-toastify/.test(id) ? ['warning', 'warn', 'info'] : ['warning', 'info', 'message', 'custom'])]; // what the toast of a package can do, for an app that builds its own on it
const rejects = (v) => (v.k === 'promise' ? v.s === 'fail' : v.k === 'cond' && (rejects(v.a) || rejects(v.b))); // on one side at least
const nullish = (v) => v.k === 'lit' && v.v == null;
export const called = (node) => {
  const c = node?.callee ?? node;
  if (!c) return '';
  if (c.type === 'Identifier') return c.name;
  if (c.type === 'ThisExpression') return 'this';
  if (/MemberExpression$/.test(c.type)) return `${called(c.object)}.${c.computed ? '[]' : c.property.name ?? c.property.id?.name}`;
  if (/CallExpression$/.test(c.type)) return `${called(c.callee)}()`;
  if (/^TS|^Parenthesized/.test(c.type)) return called(c.expression);
  return '';
};
// The failure the scan asks about is an ordinary one: the connection is lost, or the server breaks (500), and nobody
// called the request off. What follows from that is worked out; any other condition on a failure is left open, and
// what hangs on it is a doubt (see `told` in rules.mjs).
export const CALLED_OFF = /abort|cancel/i;
export const BROKEN = { k: 'lit', v: 500, err: true };
export const MISSING = { k: 'lit', v: undefined, err: true }; // what this failure does not have, such as the status of a lost connection
const kin = (v, ...from) => (typeof v.v === 'number' && from.some((x) => x.err) ? { ...v, err: true } : v); // a number worked out from one of these is one of them
// Is this failure of the kind with this name? Undefined when that cannot be known.
export function kindOf(m, v, name, cls) {
  if (v.k === 'obj' && v.cls && cls) { for (let c = v.cls; c?.k === 'fn'; c = c.node.superClass && m.settle(m.eval(c.node.superClass, c.env))) if (c.node === cls.node) return true; return false; }
  if (!v.whole) return undefined;
  if (name === 'Error') return true;
  if (CALLED_OFF.test(name)) return false;
  return v.from ? name === ({ fetch: 'TypeError', axios: 'AxiosError' }[v.from] ?? v.from) : undefined;
}
export const way = (id) => { for (let was; was !== id;) { was = id; id = id.replace(/\([^()]*\)/g, ''); } return id; }; // what a value was reached through, without what was given on the way; a lone bracket in a text leaves some of that in
const SHORT = Symbol('optional chain stopped');
const TOAST = /^(?:show|add|push|open|display|enqueue|create|trigger)?_?(?:toast|snackbar|snack|notify|notification|flash|banner|errorMessage)(?:s|Error|Warning|Success|Info)?$|^(?:show|display|present)(?:Error|Alert|Message)/i;

// What a server action hands back when its work failed, and when it went well: `return { error }` from a `catch` around the
// work, or behind `if (error)` / `if (!result.ok)` on what the work gave back. Known only when all that is waited for fails
// that way (before a write that does, a look-up or a check of rights may throw) and every good answer is written out as an
// object, or there is none; otherwise null: the action is taken to throw.
const ASIDE_WORK = /^(?:create\w*Client|auth|cookies|headers|params|searchParams|json|text|formData|spa|revalidate\w*|\w*(?:parse|validate|limit)\w*|(?:get|require|check|verify|assert|ensure|current|has|is|can)\w*(?:session|user|auth|access|permission|role|translations|locale|org)\w*)$/i; // who asks and whether the form is right: not the work
const LEAD_WORK = /^(?:(?:require|assert|check|verify|can|has|is)[A-Z]|(?:find|get|count|load|fetch|select|read|list)(?:[A-Z]|$))/; // looked up or allowed on the way to a write
const WRITES = /\b(?:create|delete|remove|update|insert|upsert|save|set|send|issue|cancel|revoke|reset|mark|add|charge|pay|drop|replace|verify (?:email|phone|otp|code|token)|check (?:in|out))\b/i;
const kind = (name) => (/^create\w*Client$/.test(name) ? 'aside' : WRITES.test(name.replace(/([a-z])([A-Z])/g, '$1 $2')) ? 'write' : ASIDE_WORK.test(name) ? 'aside' : LEAD_WORK.test(name) ? 'lead' : 'write'); // what is waited for, by its name
const workName = (n) => called(bare(n)).replace(/\(\)$/, '').split('.').pop();
const renews = (n) => n.callee?.name === 'update' && n.arguments[0]?.type === 'ObjectExpression' && n.arguments[0].properties.some((p) => p.type === 'SpreadElement' && /session/i.test(p.argument.name || '')); // the login session, after the work
const bare = (n) => { while (n && /^TS(?:As|Satisfies|NonNull)|^Parenthesized/.test(n.type)) n = n.expression; return n; };
const written = (n) => { n = bare(n); return n?.type === 'ConditionalExpression' ? [...written(n.consequent), ...written(n.alternate)] : [n]; }; // what a `return` can give
const refuses = (o) => o.properties.some((p) => { const k = p.key?.name; const v = bare(p.value); if (!v) return false; if (/^(?:ok|success)$/.test(k || '')) return v.type === 'BooleanLiteral' && !v.value; return /^errors?$/.test(k || '') && !(v.type === 'NullLiteral' || v.name === 'undefined' || (/^(?:Boolean|String)Literal$/.test(v.type) && !v.value) || (v.type === 'ArrayExpression' && !v.elements.length)); });
// An `error` or `ok` that is worked out: this one return may be either answer.
const either = (o) => !o.properties.some((p) => /^(?:ok|success)$/.test(p.key?.name || '') && bare(p.value)?.value === false) && o.properties.some((p) => { const k = p.key?.name; const v = bare(p.value); return !!v && (/^(?:ok|success)$/.test(k || '') ? v.type !== 'BooleanLiteral' : /^errors?$/.test(k || '') && !/Literal$|^(?:Object|Array)Expression$/.test(v.type) && v.name !== 'undefined'); });
// A result handed on as it came: only its `ok` is known.
const result = (key, v) => ({ type: 'ObjectExpression', rest: true, properties: [{ type: 'ObjectProperty', key: { name: key }, value: { type: 'BooleanLiteral', value: v } }] });
// `return err(errors)`: the object a function of one `return` makes.
function made(m, n, env) {
  if (n?.type !== 'CallExpression' || n.callee.type !== 'Identifier' || !m.slot(n.callee.name, env)) return n;
  const f = m.settle(m.name(n.callee, env)); if (f.k !== 'fn' || f.cls || f.node.async) return n;
  const b = bare(f.node.body); const o = b.type === 'BlockStatement' ? b.body.length === 1 && b.body[0].type === 'ReturnStatement' && bare(b.body[0].argument) : b;
  return o?.type === 'ObjectExpression' ? o : n;
}
// `Promise<Result<T>>` where one kind of Result has `ok: false`: the word, or null.
function refusal(m, t, mod, deep = 0) {
  if (!t || deep > 12) return null; const on = (x, from = mod) => refusal(m, x, from, deep + 1);
  if (t.type === 'TSUnionType') return t.types.map((x) => on(x)).find(Boolean) ?? null;
  if (t.type === 'TSTypeLiteral' || t.type === 'TSInterfaceBody') return (t.members ?? t.body).find((x) => /^(?:ok|success)$/.test(x.key?.name || '') && x.typeAnnotation?.typeAnnotation.literal?.value === false)?.key.name ?? null;
  if (t.type !== 'TSTypeReference' || t.typeName.type !== 'Identifier') return null;
  const { name } = t.typeName; if (name === 'Promise') return on((t.typeParameters ?? t.typeArguments)?.params[0]);
  return named(m, name, mod, on);
}
function named(m, name, mod, on) {
  for (const s of mod.ast.program.body) {
    const d = s.type === 'ExportNamedDeclaration' && s.declaration ? s.declaration : s;
    if (d.id?.name === name && /^TS(?:TypeAlias|Interface)Declaration$/.test(d.type)) return on(d.typeAnnotation ?? d.body, mod);
    const x = s.source && s.specifiers?.find((i) => (s.type === 'ImportDeclaration' ? i.local : i.exported)?.name === name); const from = x && m.repo.resolve(mod, s.source.value);
    if (from) return on({ type: 'TSTypeReference', typeName: { type: 'Identifier', name: (s.type === 'ImportDeclaration' ? x.imported : x.local)?.name ?? name } }, from);
  }
  return null;
}
// What stands in this function itself, not in one written inside it.
const inside = (node, fn) => visit(node, (n) => (n !== node && /Function|Method/.test(n.type) ? false : fn(n)));
// The function of the repository that is called here, or null.
function callee(m, call, env) {
  const c = call.callee; const root = c?.type === 'MemberExpression' && !c.computed ? c.object : c; if (root?.type !== 'Identifier' || !m.slot(root.name, env)) return null;
  let f = m.settle(m.name(root, env)); if (root !== c) f = m.settle(m.get(f, c.property.name, c));
  return f.k === 'fn' && f.node.body ? f : null;
}
// Can this throw, after `from`, with no `catch` around it: by itself, or by calling a function that can?
function throwing(m, f, node = f.node.body, from = 0, deep = 0, outer = []) {
  const kept = new Set(); let yes = false; const own = new Map(outer); visit(f.node.body, (n) => { if (n.type === 'FunctionDeclaration') own.set(n.id.name, n); if (n.type === 'VariableDeclarator' && n.id.type === 'Identifier' && /Function/.test(n.init?.type)) own.set(n.id.name, n.init); return true; });
  const calls = (n) => { const mine = own.get(n.callee.name); const g = mine ? { node: mine, env: f.env } : callee(m, n, f.env); return !!g && g.node !== f.node && deep < 4 && throwing(m, g, g.node.body, 0, deep + 1, mine ? own : []); };
  inside(node, (n) => {
    if (n.type === 'TryStatement' && n.handler) kept.add(n.block); if (yes || kept.has(n)) return false; if (n.start < from) return true;
    if (n.type === 'ThrowStatement' || (n.type === 'CallExpression' && n.callee.type === 'Identifier' && calls(n))) yes = true;
    return !yes;
  });
  return yes;
}
// The word by which the function called here says that it was refused. A type may allow for what the code never does: it
// counts where the function does not throw, and gives back a refusal or something that is not known.
function declared(m, call, env, deep = 0) {
  const f = callee(m, call, env); if (!f?.node.returnType || deep > 4 || throwing(m, f)) return null;
  const refused = (n) => written(n).some((o) => {
    o = made(m, o?.type === 'AwaitExpression' ? bare(o.argument) : o, f.env); if (!o) return false; if (o.type === 'ObjectExpression') return refuses(o) || either(o);
    return o.type !== 'CallExpression' || !callee(m, o, f.env)?.node.returnType || !!declared(m, o, f.env, deep + 1);
  });
  let can = f.node.body.type !== 'BlockStatement' && refused(f.node.body); inside(f.node.body, (n) => { if (n.type === 'ReturnStatement' && refused(n.argument)) can = true; return !can; });
  return can ? refusal(m, f.node.returnType.typeAnnotation, f.env.mod ?? f.node.mod) : null;
}
// Each `return result` of a result that was waited for, and what it gives there: refused, gone well, or either.
function handedOn(m, f) {
  const gives = new Map(); const { body } = f.node; const looks = (x, r) => (/MemberExpression$/.test(x?.type) && x.object.name === r && /^(?:ok|success)$/.test(x.property.name || '') ? x.property.name : null);
  inside(body, (n) => {
    if (n.type !== 'VariableDeclaration' || n.kind !== 'const') return true;
    for (const { id, init } of n.declarations) {
      if (id.type !== 'Identifier' || init?.type !== 'AwaitExpression' || kind(workName(init.argument)) === 'aside') continue;
      const r = id.name; const backs = []; const side = new Map(); const after = []; let key = null;
      inside(body, (x) => { if (x.type === 'ReturnStatement' && bare(x.argument)?.name === r) backs.push(x); if (x.type === 'IfStatement') inside(x.test, (y) => { key ??= looks(y, r); return true; }); return true; });
      if (!backs.length || !(key ??= declared(m, bare(init.argument), f.env))) continue;
      if (throwing(m, f, body, n.end)) continue; // a refusal may never reach the caller
      const plain = (t) => { t = bare(t); return looks(t.type === 'UnaryExpression' && t.operator === '!' ? bare(t.argument) : t, r) === key; }; let odd = false; // asked in another way: which side is the refusal is not known
      inside(body, (x) => { if (x.type === 'IfStatement' && !plain(x.test)) inside(x.test, (y) => { if (y.type === 'Identifier' && y.name === r) odd = true; return !odd; }); return !odd; }); if (odd) continue;
      inside(body, (x) => {
        if (x.type !== 'IfStatement') return true; const no = x.test.type === 'UnaryExpression' && x.test.operator === '!'; if (looks(bare(no ? x.test.argument : x.test), r) !== key) return true;
        for (const [st, well] of [[x.consequent, !no], [x.alternate, no]]) if (st) inside(st, (y) => { side.set(y, well); return true; });
        const end = x.consequent.type === 'BlockStatement' ? x.consequent.body.at(-1) : x.consequent; if (/^(?:Return|Throw)Statement$/.test(end?.type) || /^(?:redirect|permanentRedirect|notFound)$/.test(called(end?.expression))) after.push([x.end, no]);
        return true;
      });
      const [bad, good] = [result(key, false), result(key, true)];
      for (const x of backs) { const well = side.get(x) ?? after.find(([at]) => x.start > at)?.[1]; gives.set(x, { r, all: well === undefined ? [bad, good] : [well ? good : bad] }); }
    }
    return true;
  });
  return gives;
}
function outcomes(f, m) {
  const body = f.node.body; if (body.type !== 'BlockStatement') return null;
  const handed = handedOn(m, f); const gives = (n) => handed.get(n)?.all ?? written(n.argument).map((o) => made(m, o, f.env)); const first = new Set(); // of the refusals one `return` can give
  const back = (st) => { const all = []; inside(st, (n) => { if (n.type === 'ReturnStatement') { const no = gives(n).filter((o) => o?.type === 'ObjectExpression' && refuses(o)); if (no.length) first.add(no[0]); all.push(...no); } return true; }); return all; };
  const caught = new Set(); const form = new Set(); const said = []; const checked = new Set(); const tells = new Set(); let leaves = false; let work = false; let wrote = false; let whole = true; let lead = false;
  const given = new Set(); inside(body, (n) => { if (n.type === 'VariableDeclarator' && n.init?.type === 'AwaitExpression' && kind(workName(n.init.argument)) !== 'aside') for (const x of bound(n.id)) given.add(x); return true; });
  inside(body, (n) => { if (n.type === 'VariableDeclarator' && n.init && n.init.type !== 'AwaitExpression') { let from = false; inside(n.init, (x) => { if (x.type === 'Identifier' && given.has(x.name)) from = true; return true; }); if (from) for (const x of bound(n.id)) given.add(x); } return true; }); // and what is taken out of it
  inside(body, (n) => {
    if (n.type === 'TryStatement' && n.handler) {
      const end = n.handler.body.body.find((x) => x.type === 'ReturnStatement'); let again = false; inside(n.handler.body, (x) => { if (x.type === 'ThrowStatement') again = true; return true; });
      if (end && !again && back(end).length) { caught.add(n.block); said.push(...back(end)); for (const x of bound(n.handler.param)) tells.add(x); }
    }
    if (n.type === 'IfStatement') {
      const names = []; inside(n.test, (x) => { if (x.type === 'Identifier' && /err/i.test(x.name)) names.push(x.name); if (/MemberExpression$/.test(x.type) && x.object.type === 'Identifier' && /^(?:errors?|ok|success|serverError)$/.test(x.property.name || '')) names.push(x.object.name); return true; });
      const all = names.length && !throwing(m, f, n.consequent) ? back(n.consequent) : []; const out = names.some((x) => given.has(x)) ? all : []; if (!out.length) for (const o of all) form.add(o); if (out.length) { said.push(...out); for (const x of names) { checked.add(x); if (/err/i.test(x)) tells.add(x); } }
    }
    if (n.type === 'CallExpression' && /^(?:redirect|permanentRedirect|notFound)$/.test(called(n))) leaves = true;
    return true;
  });
  for (const { r, all } of handed.values()) if (all.some(refuses)) { checked.add(r); const no = all.find(refuses); first.add(no); if (!said.includes(no)) said.push(no); }
  if (!said.length) return null;
  const good = [];
  const walk = (node, safe) => visit(node, (n, up) => {
    if (n !== node && /Function|Method/.test(n.type)) return false;
    if (n !== node && caught.has(n)) { walk(n, true); return false; }
    const what = n.type === 'AwaitExpression' && !renews(n.argument) ? kind(workName(n.argument)) : 'aside'; if (what !== 'aside') {
      const ids = up?.type === 'VariableDeclarator' ? bound(up.id) : [];
      if (safe || ids.some((x) => checked.has(x))) { work = true; if (what === 'write') wrote = true; } else if (what === 'lead') lead = true; else whole = false;
    }
    if (n.type === 'ReturnStatement') for (const o of gives(n)) { if (!o || o.name === 'undefined') continue; if (o.type !== 'ObjectExpression' || o.properties.some((p) => p.type !== 'ObjectProperty' || p.computed)) whole = false; else if (!said.includes(o) && !form.has(o) && either(o)) whole = false; else if (!refuses(o)) good.push(o); }
    return true;
  });
  walk(body, false); if (!work || !whole || (lead && !wrote) || (!good.length && leaves)) return null;
  // Does a field of a refusal speak of it: the action's own words, or made of the error itself? The same words in an answer that went well do not.
  const speaks = (v, k) => { let yes = false; if (/^(?:String|Template)Literal$/.test(v.type)) yes = !!(v.value ?? v.quasis.map((q) => q.value.cooked).join('')).trim() && !good.some((o) => o.properties.some((p) => (p.key.name ?? p.key.value) === k && bare(p.value).value === v.value && v.value !== undefined)); inside(v, (x) => { if (x.type === 'Identifier' && tells.has(x.name)) yes = true; return !yes; }); return yes; };
  return { bad: said.filter((o) => first.has(o)), good, speaks };
}

export class Machine {
  constructor(repo) {
    this.repo = repo;
    this.by = null; // where the app calls the generated hook whose mutation is running
    this.rpc = new Set(); // calls of a service client: nothing in their own text says that they ask a server
    this.journals = []; this.assume = new Map(); this.log = []; this.stack = []; this.contexts = []; this.active = new Map();
    this.failed = { v: false }; this.hit = { v: false };
    this.states = new Map(); this.heap = new Map(); this.boxes = new Map();
    this.effects = []; this.handlers = []; this.roots = [];
    this.queries = new Map(); this.mutations = new Map(); // what each is told to be, by place
    this.clients = []; this.telling = new Set(); /* what a package made with a function that may show a failure */ this.tellers = new Map(); /* function -> may it */ this.touched = null; this.frames = []; this.maker = null; /* the frame of the component whose code is running: what it makes is its own, whoever calls or draws it */
    this.cases = new Set(); // what a Redux slice reduces: action types, and matchers
    this.ran = new Set(); // every call that was worked through
    this.ended = new Set(); // functions the failure put an end to: they threw it, or gave back a promise it rejects
    this.dropped = []; // statements of a file given up as too large, and where a conditional that held code was
    this.top = null; // the statement of a file being read, while it is
    this.bulk = 0; // the size of the conditionals met under a short name, since either() last asked
    this.fuel = Infinity; this.mode = null; this.initial = false; this.depth = 0;
    this.fresh = null; // a screen opened anew: each state starts from what its first value is now
    this.spy = null; this.reads = null; // the calls made, and the slots read, while the scan listens
    this.until = Infinity;
    this.provided = false; // every provider has been drawn once, so what they give is settled
    this.lent = new Lent(this); // what is called after a failure and other code sets
    this.remote = new Set(); // where the app's own server functions (`use server`) are called
    this.outside = new Set(); this.inner = false; // calls into code that is not here, by place; not those of a query, whose failure is followed
  }

  // ---------- slots, and taking a side ----------

  write(slot, v) {
    const j = this.journals[this.journals.length - 1];
    if (j && !j.has(slot)) j.set(slot, slot.v);
    slot.v = v;
  }
  open() { this.journals.push(new Map()); }
  close() { // what was written, with everything put back
    const j = this.journals.pop(); const out = new Map();
    for (const [slot, old] of j) { out.set(slot, slot.v); slot.v = old; }
    return out;
  }
  apply(writes) { for (const [slot, v] of writes) this.write(slot, v); }

  side(c, yes, run) {
    const before = this.assume; const start = this.log.length; const r = { val: null };
    this.assume = this.given(c, yes);
    if (c.eq && yes !== !!c.neg) this.assume.set(`=${c.eq.id}`, c.eq.v);
    this.open();
    try { r.val = run(); } catch (e) { if (e instanceof Thrown) r.thrown = e; else if (e instanceof Paused) r.paused = e; else { this.close(); this.assume = before; throw e; } }
    r.hit = this.hit.v; r.failed = this.failed.v;
    r.writes = this.close(); r.events = this.log.splice(start); this.assume = before;
    return r;
  }
  take(r, c = null, yes = true) {
    this.apply(r.writes); this.log.push(...r.events);
    if (c) this.assume = this.given(c, yes);
    if (r.paused) throw r.paused;
    if (r.thrown) throw r.thrown;
    return r.val;
  }
  merge(c, a, b) {
    for (const slot of new Set([...a.writes.keys(), ...b.writes.keys()])) {
      let x = a.writes.has(slot) ? a.writes.get(slot) : slot.v; let y = b.writes.has(slot) ? b.writes.get(slot) : slot.v;
      if (typeof x === 'boolean' && typeof y === 'boolean') { this.write(slot, x || y); continue; }
      if (typeof x === 'string' || typeof y === 'string') { this.write(slot, y === 'idle' ? x : y); continue; }
      if (x === null && y === null) continue;
      x ??= this.unwritten(slot); y ??= this.unwritten(slot);
      this.write(slot, this.either(c, x, y));
    }
    const may = (e) => ({ ...e, may: true });
    this.log.push(...a.events.map(may), ...b.events.map(may));
  }
  // `initial` is 'own' where only what the component keeps itself is as it starts: a store has lived longer than the screen.
  starts(slot) { return this.initial && !(slot.shared && this.initial === 'own'); }
  unwritten(slot) { return slot.state && this.starts(slot) ? slot.init : slot.key ? sym(slot.key) : UNDEF; }

  // Both sides of a condition nobody can know, as one value.
  choose(c, yes, no) {
    const a = this.side(c, true, yes); const b = this.side(c, false, no);
    if (a.hit !== b.hit) return this.take(a.hit ? a : b, c, a.hit);
    if (a.paused || b.paused) return this.take(a.paused ? a : b);
    if (a.thrown || b.thrown) {
      if (a.thrown && b.thrown) return this.both(c, a, b);
      const bad = a.thrown ? a : b; const good = a.thrown ? b : a; if (this.failed.v) this.log.push(...good.events.map((e) => ({ ...e, may: true })));
      return this.failed.v ? this.take(bad, c, bad === a) : this.take(good, c, good === a);
    }
    this.merge(c, a, b);
    return this.either(c, a.val, b.val);
  }
  both(c, a, b) { this.merge(c, a, b); throw new Thrown(this.either(c, a.thrown.value, b.thrown.value), a.thrown.crash); } // each side throws: whoever catches it gets the one or the other
  either(c, a, b) {
    if (a === b) return a;
    this.bulk = 0; const x = this.ser(a); const y = this.ser(b);
    if (x === y && a.k !== 'native') return a; // the same method of two different things is not the same
    const v = c.neg ? { k: 'cond', c: { ...c, neg: false }, a: b, b: a } : { k: 'cond', c, a, b };
    const size = x.length + y.length + this.bulk; if (size <= LONG) return v;
    // Too long to carry as text: it goes by a short name. Both sides are kept only when one holds something to draw,
    // press or run, and only up to HEAVY; anything else becomes one unknown, and what held code is named as given up.
    // The name takes the sides in the order they are kept, so the same written the other way round has the same name and its opposite has not.
    const short = `either ${brief(c.key + (c.neg ? y + x : x + y), 20)}`; const code = this.bulk > 0 || holds(a) || holds(b);
    if (code && size <= HEAVY) return { ...v, short, size };
    if (code) this.giveUp();
    return sym(short);
  }
  // The component being drawn, or else the call being worked through, or else the statement of the file being read, is where a part was given up as too large.
  giveUp() { const n = this.frames[this.frames.length - 1]?.f.node ?? this.stack[this.stack.length - 1] ?? this.top; if (n?.mod && !this.dropped.includes(n)) this.dropped.push(n); }

  // ---------- what is known about a value ----------

  // true, false, or the condition it hangs on
  truth(v) {
    switch (v.k) {
      case 'lit': return !!v.v;
      case 'empty': return v.sub ? this.known({ key: v.id }) : true;
      case 'sym': {
        if (v.t !== undefined) return v.t;
        if (this.assume.has(`=${v.id}`)) return !!this.assume.get(`=${v.id}`);
        if (v.not) { const t = this.truth(v.not); return typeof t === 'boolean' ? !t : { ...t, neg: !t.neg }; }
        if (this.assume.get(`${v.id}==null`) === true) return false;
        return this.known({ key: v.id, ...(v.eq ? { eq: v.eq } : {}) });
      }
      case 'cond': {
        const side = this.assume.get(v.c.key);
        if (side !== undefined) return this.truth(side ? v.a : v.b);
        const on = (t, yes) => (t.key === v.c.key ? yes !== !!t.neg : t); // each side knows which one it is
        const a = on(this.truth(v.a), true); const b = on(this.truth(v.b), false);
        if (a === b && typeof a === 'boolean') return a;
        if (typeof a === 'boolean' && typeof b === 'boolean') return a ? v.c : { ...v.c, neg: !v.c.neg };
        // `a && b` holds only where both do, and `a || b` fails only where both do: either side of it, each half is known too.
        const end = typeof a === 'boolean' ? a : b; const rest = typeof a === 'boolean' ? b : a;
        return this.known({ key: `(${this.ser(v)})`, ...(typeof end === 'boolean' ? { halves: { side: !end, of: [[v.c, rest === a], [rest, !end]] } } : {}) });
      }
      case 'signal': return true;
      default: return true;
    }
  }
  known(c) { const a = this.assume.get(c.key); return a === undefined ? c : a !== !!c.neg; }
  settle(v) { // a value under what is assumed on this side
    if (!v) return UNDEF;
    while (v.k === 'cond' && this.assume.has(v.c.key)) v = this.assume.get(v.c.key) ? v.a : v.b;
    if (v.k === 'sym' && this.assume.has(`=${v.id}`)) return lit(this.assume.get(`=${v.id}`));
    return v;
  }
  not(v) {
    const t = this.truth(v);
    if (typeof t === 'boolean') return bool(!t);
    if (v.k === 'sym' && v.not) return sym(v.not.id ?? this.ser(v.not), { eq: v.not.eq, bool: true });
    return sym(`!${this.ser(v)}`, { not: v, bool: true });
  }
  isNull(v) { // true, false or a condition
    v = this.settle(v);
    if (v.k === 'lit') return v.v == null;
    if (v.k === 'cond') { const a = this.isNull(v.a); const b = this.isNull(v.b); if (a === b && typeof a === 'boolean') return a; if (typeof a === 'boolean' && typeof b === 'boolean') return a ? v.c : { ...v.c, neg: !v.c.neg }; return this.known({ key: `${this.ser(v)}==null` }); }
    if (v.k === 'sym') { if (v.t || v.bool || this.assume.get(v.id) === true || this.assume.has(`=${v.id}`)) return false; return this.known({ key: `${v.id}==null` }); }
    if (v.k === 'empty' && v.sub) return this.known({ key: `${v.id}==null` });
    return false;
  }
  equal(a, b, loose) {
    a = this.settle(a); b = this.settle(b);
    if (a.k === 'lit' && b.k === 'lit') return bool(loose ? a.v == b.v : a.v === b.v); // eslint-disable-line eqeqeq
    if (b.k === 'cond' && a.k !== 'cond') [a, b] = [b, a];
    if (a.k === 'cond') {
      const x = this.equal(a.a, b, loose); const y = this.equal(a.b, b, loose);
      return this.either(a.c, x, y);
    }
    if (a.k === 'lit') [a, b] = [b, a];
    if (b.k === 'lit') {
      if (b.v == null) {
        const n = this.isNull(a);
        if (typeof n === 'boolean') return loose || !n ? bool(n) : sym(`${this.ser(a)}===${String(b.v)}`, { bool: true });
        return loose ? sym(n.key, { bool: true }) : sym(`${this.ser(a)}===${String(b.v)}`, { bool: true });
      }
      if (a.k === 'empty') return a.sub && typeof b.v !== 'object' ? bool(b.v === 0 || b.v === '') : FALSE;
      if (a.k !== 'sym') return FALSE;
      if (a.pos && typeof b.v === 'number' && b.v <= 0) return FALSE;
      if (HINGE.test(a.id) && CALLED_OFF.test(String(b.v))) return FALSE;
      const id = `${a.id}===${this.ser(b)}`;
      if (this.assume.has(id)) return bool(this.assume.get(id));
      return sym(id, { bool: true, eq: { id: a.id, v: b.v } });
    }
    if (a === b || (a.k === 'sym' && b.k === 'sym' && a.id === b.id)) return TRUE;
    return sym(`${this.ser(a)}===${this.ser(b)}`, { bool: true });
  }

  ser(v, deep = 0) {
    if (v == null) return String(v);
    if (Array.isArray(v)) return v.map((x) => this.ser(x, deep)).join(',');
    switch (v.k) {
      case 'lit': return v.err ? `the error ${v.v}` : v.v instanceof RegExp ? String(v.v) : typeof v.v === 'bigint' ? `${v.v}n` : JSON.stringify(v.v) ?? 'undefined';
      case 'sym': return v.id;
      case 'empty': return `none:${v.id}`;
      case 'cond': if (v.short) { this.bulk += v.size; return v.short; } return deep > 6 ? `?${v.c.key}` : `(${v.c.key}?${this.ser(v.a, deep + 1)}:${this.ser(v.b, deep + 1)})`;
      case 'arr': return deep > 4 ? '[…]' : `[${v.items.map((x) => this.ser(x, deep + 1)).join(',')}${v.open ? '…' : ''}]`;
      case 'obj': return deep > 3 || v.cls ? `{${v.id || v.cls?.name || '…'}}` : `{${[...v.props].map(([n, s]) => `${n}:${s.get && !s.v ? 'get' : this.ser(s.v ? this.readSlot(s) : s.v, deep + 1)}`).join(',')}${v.open ? `…${v.id || ''}` : ''}}`;
      case 'fn': return `fn@${spot(v.node)}`;
      case 'native': return `native ${v.name}`;
      case 'jsx': return `<${v.name} ${[...v.props].map(([n, p]) => `${n}=${this.ser(p, deep + 1)}`).join(' ')}>${deep > 5 ? '…' : this.ser(v.children, deep + 1)}</>`;
      case 'promise': return `promise ${v.s} ${this.ser(v.v, deep + 1)}`;
      case 'signal': return `signal ${v.slot?.key ?? spot(v.node)}`;
      default: return v.k;
    }
  }

  note(type, more) { this.log.push({ type, failed: this.failed.v, hit: this.hit.v, stack: this.stack.slice(), when: this.hinges(), unproven: this.unproven(), ...more }); }
  // Does this happen only if a field of a refusal, of which nothing is known, is one thing and not another?
  unproven() { return (this.assume.unproven ??= [...this.assume].some(([k, v]) => typeof v === 'boolean' && REFUSED.test(k) && !k.startsWith('='))); }
  // What is taken for granted here about the failure itself, as [condition, side].
  hinges() { return (this.assume.when ||= [...this.assume].filter(([k, v]) => typeof v === 'boolean' && HINGE.test(k) && !k.startsWith('='))); }
  given(c, yes) { // what is taken for granted, and this side of one more condition
    const side = yes !== !!c.neg; const when = this.hinges(); const out = new Map(this.assume).set(c.key, side);
    const halves = (x, is) => { if (x.halves?.side === is) for (const [half, holds] of x.halves.of) { const so = holds !== !!half.neg; if (out.has(half.key)) continue; out.set(half.key, so); if (half.eq && so) out.set(`=${half.eq.id}`, half.eq.v); halves(half, so); } };
    halves(c, side);
    out.when = HINGE.test(c.key) ? [...when.filter((w) => w[0] !== c.key), [c.key, side]] : when; return out;
  }

  // ---------- names ----------

  env(parent, more = {}) { return { vars: new Map(), parent, mod: parent?.mod, self: parent?.self, ...more }; }
  slot(name, env) { for (let e = env; e; e = e.parent) { const s = e.vars.get(name); if (s) return s; } return null; }
  read(slot, name) {
    if (slot.from) return this.exported(slot.from, slot.name, slot);
    if (slot.get) return slot.get();
    if (slot.state) return this.readState(slot);
    if (slot.top) this.reads?.add(slot);
    if (slot.top && slot.v && this.failed.v) return this.lent.value(slot.v, name.split(':').pop(), { slot });
    return slot.v === undefined ? sym(name) : slot.v;
  }
  answering() { return this.hooking && this.failed.v; } // an interceptor is at work on a failure
  readState(slot) { this.reads?.add(slot); return slot.v !== null ? slot.v : this.starts(slot) ? slot.init : slot.sym ?? (slot.sym = sym(slot.key)); }
  setState(slot, v, node) { this.write(slot, v); this.note('state', { slot, val: v, node }); }

  load(mod) {
    if (mod.env) return mod.env;
    const env = (mod.env = this.env(null, { mod, self: UNDEF, top: true }));
    mod.out = new Map(); mod.stars = [];
    for (const s of mod.ast.program.body) {
      if (s.type === 'ImportDeclaration' && s.importKind !== 'type') {
        const names = s.specifiers.filter((x) => x.type === 'ImportSpecifier').map((x) => x.imported.name ?? x.imported.value);
        const from = this.repo.resolve(mod, s.source.value, names);
        for (const x of s.specifiers) {
          const name = x.type === 'ImportDefaultSpecifier' ? 'default' : x.type === 'ImportNamespaceSpecifier' ? '*' : x.imported.name ?? x.imported.value;
          env.vars.set(x.local.name, from ? { from, name } : { v: external(this, s.source.value, name) });
        }
      } else if (s.type === 'ExportNamedDeclaration' && s.exportKind !== 'type') {
        const from = s.source && this.repo.resolve(mod, s.source.value);
        for (const x of s.specifiers) {
          const name = x.exported.name ?? x.exported.value; const local = x.type === 'ExportNamespaceSpecifier' ? '*' : x.local?.name ?? x.local?.value;
          mod.out.set(name, s.source ? (from ? { from, name: local } : { v: external(this, s.source.value, local) }) : { local });
        }
        if (s.declaration?.id) mod.out.set(s.declaration.id.name, { local: s.declaration.id.name });
        for (const d of s.declaration?.declarations || []) for (const n of bound(d.id)) mod.out.set(n, { local: n });
      } else if (s.type === 'ExportAllDeclaration') { const from = this.repo.resolve(mod, s.source.value); if (from) mod.stars.push(from); }
    }
    const keep = [this.mode, this.initial, this.fuel, this.assume, this.stack, this.frames, this.contexts, this.journals, this.log, this.failed.v, this.hit.v, this.depth, this.active, this.maker];
    Object.assign(this, { maker: null, mode: null, initial: true, fuel: 150_000, assume: new Map(), stack: [], frames: [], contexts: [], journals: [], log: [], depth: 0, active: new Map() });
    this.failed.v = false; this.hit.v = false;
    this.hoist(mod.ast.program.body, env);
    const above = this.top;
    for (const s of mod.ast.program.body) {
      const d = s.type === 'ExportNamedDeclaration' ? s.declaration : s;
      if (!d || s.type === 'ImportDeclaration') continue;
      this.top = s;
      try {
        if (s.type === 'ExportDefaultDeclaration') { const named = d.declaration.id?.name; const slot = env.vars.get(named) || { v: /Declaration$/.test(d.declaration.type) ? this.define(d.declaration, env) : this.eval(d.declaration, env) }; env.vars.set('*default*', slot); if (named && /Declaration$/.test(d.declaration.type)) env.vars.set(named, slot); } // the file calls it by its own name too
        else this.stmt(d, env);
      } catch (e) { if (e instanceof Thrown || e instanceof Paused) continue; if (!(e instanceof TooMuch || e instanceof RangeError)) throw e; this.dropped.push(s); if (e instanceof TooMuch) this.fuel = 20_000; }
    }
    [this.mode, this.initial, this.fuel, this.assume, this.stack, this.frames, this.contexts, this.journals, this.log, this.failed.v, this.hit.v, this.depth, this.active, this.maker] = keep; this.top = above;
    return env;
  }
  exported(mod, name, asker = null, seen = new Set()) {
    this.load(mod);
    if (name === '*') return { k: 'ns', mod };
    if (seen.has(mod)) return sym(`${mod.file}:${name}`);
    seen.add(mod);
    const e = mod.out.get(name);
    if (e?.from) return this.exported(e.from, e.name, asker, seen);
    if (e?.v) return e.v;
    const s = name === 'default' && !e ? mod.env.vars.get('*default*') : e && mod.env.vars.get(e.local);
    if (s) return this.read(s, `${mod.file}:${name}`);
    for (const m of mod.stars) { const v = this.exported(m, name, asker, seen); if (v.k !== 'sym' || v.id !== `${m.file}:${name}`) return v; }
    return sym(`${mod.file}:${name}`);
  }

  hoist(body, env) {
    for (const s of body) {
      const d = /^Export(Named|Default)Declaration$/.test(s.type) ? s.declaration : s;
      if (d?.type === 'FunctionDeclaration' && d.id) env.vars.set(d.id.name, { v: this.define(d, env), top: env.top });
    }
  }
  define(node, env) {
    if (/^Class/.test(node.type)) return { k: 'fn', node, env, by: this.maker, cls: true, name: node.id?.name, props: new Map() };
    return { k: 'fn', node, env, by: this.maker, name: node.id?.name, props: new Map(), remote: node.body?.directives?.some((d) => d.value.value === 'use server') || (env.top && env.mod.ast.program.directives.some((d) => d.value.value === 'use server')) };
  }

  bind(p, v, env, kind) {
    switch (p.type) {
      case 'Identifier': env.vars.set(p.name, { v, top: env.top }); if (v.k === 'fn' && !v.name) v.name = p.name; return;
      case 'AssignmentPattern': this.bind(p.left, this.settle(v).k === 'lit' && this.settle(v).v === undefined ? this.eval(p.right, env) : this.orDefault(v, p.right, env), env, kind); return;
      case 'ArrayPattern': p.elements.forEach((e, i) => { if (e) this.bind(e.type === 'RestElement' ? e.argument : e, e.type === 'RestElement' ? (v.k === 'arr' ? arr(v.items.slice(i), v.open) : sym(`${this.ser(v)}.rest${i}`)) : this.get(v, i, p), env, kind); }); return;
      case 'ObjectPattern': {
        const taken = [];
        for (const e of p.properties) {
          if (e.type === 'RestElement') {
            if (v.k === 'obj') { const rest = obj({}, { open: v.open, id: v.id && `${v.id}.rest` }); for (const [n, s] of v.props) if (!taken.includes(n)) rest.props.set(n, s); this.bind(e.argument, rest, env, kind); } else this.bind(e.argument, sym(`${this.ser(v)}.rest`), env, kind);
          } else { const name = e.computed ? this.ser(this.eval(e.key, env)) : e.key.name ?? String(e.key.value); taken.push(name); this.bind(e.value, this.get(v, name, p), env, kind); }
        }
        return;
      }
      case 'TSParameterProperty': this.bind(p.parameter, v, env, kind); return;
      default: this.assign(p, v, env);
    }
  }
  // `{ data = [] }` when only one side of a condition has no data
  orDefault(v, right, env) { v = this.settle(v); return v.k === 'cond' && [v.a, v.b].some((x) => isLit(x, undefined)) ? this.either(v.c, isLit(v.a, undefined) ? this.eval(right, env) : v.a, isLit(v.b, undefined) ? this.eval(right, env) : v.b) : v; }

  // ---------- statements ----------
  // null: fell through. { t: 'return' | 'break' | 'continue', v }: left.
  // { t: 'maybe', as, c, v, writes }: left when c holds; what is in the slots is the other side.

  block(body, env, from = 0) {
    for (let i = from; i < body.length; i++) {
      const c = this.stmt(body[i], env);
      if (!c) continue;
      return c.t === 'maybe' ? this.after(c, () => this.block(body, env, i + 1)) : c;
    }
    return null;
  }
  after(m, rest) {
    const r = this.side(m.c, false, rest);
    if (r.hit && !this.hit.v) return this.take(r, m.c, false);
    if (r.paused) return this.take(r);
    if (r.thrown) { if (this.failed.v) return this.take(r, m.c, false); this.apply(m.writes); return { t: m.as, v: m.v }; }
    const c = r.val; r.events = r.events.map((e) => ({ ...e, may: true }));
    if (!c) { this.take(r); return m; }
    if (m.as !== 'return' || (c.t !== 'return' && c.t !== 'maybe')) { this.take(r); return c.t === 'return' ? { t: 'maybe', as: 'return', c: { ...m.c, neg: !m.c.neg }, v: c.v, writes: new Map() } : c; }
    if (c.t === 'maybe') { this.take(r); return { ...m, c: { key: `${m.c.key}|${c.c.key}` }, v: this.either(m.c, m.v, c.v) }; }
    this.merge(m.c, { writes: m.writes, events: [] }, r);
    return { t: 'return', v: this.either(m.c, m.v, c.v) };
  }
  fork(c, yes, no) {
    const a = this.side(c, true, yes); const b = this.side(c, false, no);
    if (a.hit !== b.hit) return this.take(a.hit ? a : b, c, a.hit);
    if (a.paused || b.paused) return this.take(a.paused ? a : b);
    if (a.thrown || b.thrown) {
      if (a.thrown && b.thrown) return this.both(c, a, b);
      const pick = a.thrown ? (this.failed.v ? a : b) : (this.failed.v ? b : a);
      if (this.failed.v) this.log.push(...(pick === a ? b : a).events.map((e) => ({ ...e, may: true })));
      return this.take(pick, c, pick === a);
    }
    const [x, y] = [a.val, b.val];
    if (!x && !y) { this.merge(c, a, b); return null; }
    if (x && y) {
      this.merge(c, a, b);
      if (x.t === 'return' && y.t === 'return') return { t: 'return', v: this.either(c, x.v, y.v) };
      if (x.t === 'maybe' || y.t === 'maybe') { const m = x.t === 'maybe' ? x : y; const d = x.t === 'maybe' ? y : x; return { t: 'maybe', as: 'return', c: { key: `${c.key}&${m.c.key}` }, v: this.either(c, x.v ?? UNDEF, y.v ?? UNDEF), writes: new Map(), d }; }
      return x;
    }
    const [gone, stay] = x ? [a, b] : [b, a];
    this.take(stay); this.log.push(...gone.events.map((e) => ({ ...e, may: true })));
    const left = gone.val;
    const here = x ? c : { ...c, neg: !c.neg };
    return left.t === 'maybe' ? { ...left, c: { key: `${c.key}&${left.c.key}` } } : { t: 'maybe', as: left.t, c: here, v: left.v ?? UNDEF, writes: gone.writes };
  }

  stmt(node, env) {
    if (--this.fuel < 0) throw new TooMuch();
    switch (node.type) {
      case 'ExpressionStatement': this.eval(node.expression, env); return null;
      case 'VariableDeclaration':
        for (const d of node.declarations) {
          const before = this.naming;
          this.naming = d.id.type === 'ArrayPattern' ? d.id.elements[0]?.name : d.id.name;
          const v = d.init ? this.eval(d.init, env) : UNDEF;
          this.naming = before;
          this.bind(d.id, v, node.kind === 'var' ? env.fn || env : env, node.kind);
        }
        return null;
      case 'FunctionDeclaration': if (!env.vars.has(node.id.name)) env.vars.set(node.id.name, { v: this.define(node, env) }); return null;
      case 'ClassDeclaration': env.vars.set(node.id.name, { v: this.define(node, env) }); return null;
      case 'ReturnStatement': return { t: 'return', v: node.argument ? this.eval(node.argument, env) : UNDEF };
      case 'BlockStatement': { const e = this.env(env); this.hoist(node.body, e); return this.block(node.body, e); }
      case 'IfStatement': {
        if (this.fillsUnset(node, env)) return this.stmt(node.consequent, env);
        const t = this.truth(this.eval(node.test, env));
        if (t === true) return this.stmt(node.consequent, env);
        if (t === false) return node.alternate ? this.stmt(node.alternate, env) : null;
        return this.fork(t, () => this.stmt(node.consequent, env), () => (node.alternate ? this.stmt(node.alternate, env) : null));
      }
      case 'ThrowStatement': throw new Thrown(this.eval(node.argument, env));
      case 'TryStatement': return this.attempt(node, env);
      case 'SwitchStatement': return this.pick(node, env);
      case 'ForStatement': { const e = this.env(env); if (node.init) (node.init.type === 'VariableDeclaration' ? this.stmt(node.init, e) : this.eval(node.init, e)); const t = node.test ? this.truth(this.eval(node.test, e)) : true; return t === false ? null : this.loop({ key: `loop@${spot(node)}` }, () => { const c = this.stmt(node.body, e); if (node.update) this.eval(node.update, e); return c; }); }
      case 'WhileStatement': { const t = this.truth(this.eval(node.test, env)); return t === false ? null : t === true ? this.once(() => this.stmt(node.body, env)) : this.loop(t, () => this.stmt(node.body, env)); }
      case 'DoWhileStatement': return this.once(() => this.stmt(node.body, env));
      case 'ForInStatement': case 'ForOfStatement': {
        let over = this.settle(this.eval(node.right, env));
        if (node.type === 'ForInStatement') over = over.k === 'obj' && !over.open ? arr([...over.props.keys()].map(lit)) : over.k === 'empty' ? arr([]) : sym(`key of ${this.ser(over)}`);
        const each = (v) => () => { const e = this.env(env); const d = node.left; if (d.type === 'VariableDeclaration') this.bind(d.declarations[0].id, v, e, d.kind); else this.assign(d, v, e); return this.stmt(node.body, e); };
        if (over.k === 'empty') return null;
        if (over.k === 'arr') {
          for (const v of over.items.slice(0, 12)) { const c = this.once(each(v)); if (c) return c; }
          return over.open && !over.items.length ? this.loop({ key: `loop@${spot(node)}` }, each(sym(`one of ${this.ser(over)}`))) : null;
        }
        return this.loop({ key: `any ${this.ser(over)}` }, each(sym(`one of ${this.ser(over)}`)));
      }
      case 'BreakStatement': return { t: 'break' };
      case 'ContinueStatement': return { t: 'continue' };
      case 'LabeledStatement': return this.stmt(node.body, env);
      case 'ExportNamedDeclaration': return node.declaration ? this.stmt(node.declaration, env) : null;
      case 'TSEnumDeclaration': env.vars.set(node.id.name, { v: this.enumOf(node, env) }); return null;
      default: return null;
    }
  }
  // `if (!ref.current) ref.current = make()`, or with `=== null`: the same as `ref.current ??= make()`, written out.
  fillsUnset(node, env) {
    const t = node.test; const asked = t.type === 'UnaryExpression' && t.operator === '!' ? t.argument : t.type === 'BinaryExpression' && /^===?$/.test(t.operator) && (t.right.type === 'NullLiteral' || t.right.name === 'undefined') ? t.left : null;
    const then = node.consequent.type === 'BlockStatement' && node.consequent.body.length === 1 ? node.consequent.body[0] : node.consequent;
    const set = then.type === 'ExpressionStatement' && then.expression.type === 'AssignmentExpression' && then.expression.operator === '=' ? then.expression.left : null;
    const text = (n) => n.mod.text.slice(n.start, n.end);
    return !!asked && !!set && !node.alternate && asked.type === 'MemberExpression' && text(asked) === text(set) && !!this.eval(asked, env).unset;
  }
  enumOf(node, env) { const o = obj(); let n = 0; for (const m of node.members || node.body?.members || []) { const v = m.initializer ? this.eval(m.initializer, env) : lit(n++); if (typeof v.v === 'number') n = v.v + 1; o.props.set(m.id.name ?? m.id.value, { v }); } return o; }
  once(run) { const c = run(); return c && (c.t === 'break' || c.t === 'continue' || (c.t === 'maybe' && c.as !== 'return')) ? null : c; }
  loop(c, run) { return this.fork(this.assume.has(c.key) ? { key: `${c.key}'` } : c, () => this.once(run), () => null); }

  attempt(node, env) {
    let c = null; let up = null;
    const guard = this.guard || 0; if (node.handler) this.guard = guard + 1;
    try { c = this.stmt(node.block, env); } catch (e) { if (!(e instanceof Thrown)) throw e; up = e; } finally { this.guard = guard; }
    if (up && node.handler) {
      const e = this.env(env); const h = node.handler; const was = up; up = null;
      if (h.param) this.bind(h.param, was.value, e);
      this.note('catch', { node: h });
      try { c = this.stmt(h.body, e); } catch (x) { if (!(x instanceof Thrown)) throw x; up = x; }
    }
    if (node.finalizer) { const f = this.stmt(node.finalizer, env); if (f && f.t !== 'maybe') return f; }
    if (up) throw up;
    return c;
  }
  pick(node, env) {
    const on = this.eval(node.discriminant, env); const e = this.env(env);
    const run = (i) => { const body = []; for (const k of node.cases.slice(i)) body.push(...k.consequent); return this.once(() => this.block(body, e)); };
    const from = (i) => {
      if (i >= node.cases.length) { const d = node.cases.findIndex((k) => !k.test); return d < 0 ? null : run(d); }
      if (!node.cases[i].test) return from(i + 1);
      const t = this.truth(this.equal(on, this.eval(node.cases[i].test, env)));
      return t === true ? run(i) : t === false ? from(i + 1) : this.fork(t, () => run(i), () => from(i + 1));
    };
    return from(0);
  }

  // ---------- expressions ----------

  eval(node, env) {
    if (--this.fuel < 0 || (this.fuel % 4096 === 0 && Date.now() > this.until)) throw new TooMuch();
    switch (node.type) {
      case 'Identifier': return this.name(node, env);
      case 'StringLiteral': case 'NumericLiteral': case 'BooleanLiteral': case 'DirectiveLiteral': return lit(node.value);
      case 'BigIntLiteral': return lit(BigInt(node.value));
      case 'NullLiteral': return NULL;
      case 'RegExpLiteral': return sym(`/${node.pattern}/`, { t: true, re: { pattern: node.pattern, flags: node.flags || '' } });
      case 'JSXText': return lit(node.value);
      case 'TemplateLiteral': {
        const parts = []; node.quasis.forEach((q, i) => { parts.push(lit(q.value.cooked)); if (node.expressions[i]) parts.push(this.settle(this.eval(node.expressions[i], env))); });
        return this.joinText(parts);
      }
      case 'TaggedTemplateExpression': this.eval(node.tag, env); return sym(`tagged@${spot(node)}`, { t: true });
      case 'ArrowFunctionExpression': case 'FunctionExpression': case 'ClassExpression': return this.define(node, env);
      case 'ThisExpression': return env.self || UNDEF;
      case 'ArrayExpression': {
        const out = arr([]);
        for (const e of node.elements) {
          if (!e) { out.items.push(UNDEF); continue; }
          if (e.type !== 'SpreadElement') { out.items.push(this.eval(e, env)); continue; }
          const v = this.settle(this.eval(e.argument, env));
          if (v.k === 'arr') { out.items.push(...v.items); out.open ||= v.open; } else if (v.k !== 'empty') { out.items.push({ k: 'spread', v }); out.open = true; }
        }
        return out;
      }
      case 'ObjectExpression': return this.object(node, env);
      case 'ConditionalExpression': {
        const t = this.truth(this.eval(node.test, env));
        if (typeof t === 'boolean') return this.eval(t ? node.consequent : node.alternate, env);
        return this.choose(t, () => this.eval(node.consequent, env), () => this.eval(node.alternate, env));
      }
      case 'LogicalExpression': return this.logic(node, env);
      case 'BinaryExpression': return this.binary(node.operator, node.left.type === 'PrivateName' ? UNDEF : this.eval(node.left, env), this.eval(node.right, env));
      case 'UnaryExpression': {
        if (node.operator === 'delete') { if (/Member/.test(node.argument.type)) this.assign(node.argument, UNDEF, env); return TRUE; }
        const v = this.eval(node.argument, env);
        if (node.operator === '!') return this.not(v);
        if (node.operator === 'void') return UNDEF;
        if (node.operator === 'typeof') return v.k === 'lit' ? lit(v.v === null ? 'object' : typeof v.v) : v.whole ? lit('object') : v.k === 'fn' || v.k === 'native' ? lit('function') : v.k === 'sym' ? sym(`typeof ${v.id}`, { t: true }) : lit('object');
        return v.k === 'lit' && /^[-+]$/.test(node.operator) ? kin(lit(node.operator === '-' ? -v.v : +v.v), v) : sym(`${node.operator}${this.ser(v)}`);
      }
      case 'UpdateExpression': { const v = this.eval(node.argument, env); const n = v.k === 'lit' && typeof v.v === 'number' ? lit(v.v + (node.operator === '++' ? 1 : -1)) : sym(`${this.ser(v)}${node.operator}`); this.assign(node.argument, n, env); return node.prefix ? n : v; }
      case 'AssignmentExpression': {
        if (node.operator === '=') { const v = this.eval(node.right, env); this.assign(node.left, v, env); return v; }
        const was = this.eval(node.left, env); const op = node.operator.slice(0, -1);
        // `ref.current ??= make()`: a ref that started at null and is filled where it is first used holds what was made.
        if (/^(?:\|\||&&|\?\?)$/.test(op)) { const v = this.logical(op, was.unset && op !== '&&' ? NULL : was, () => this.eval(node.right, env)); if (v !== was) this.assign(node.left, v, env); return v; }
        const v = this.binary(op, was, this.eval(node.right, env)); this.assign(node.left, v, env); return v;
      }
      case 'SequenceExpression': return node.expressions.reduce((_, e) => this.eval(e, env), UNDEF);
      case 'AwaitExpression': {
        const v = this.eval(node.argument, env);
        // Inside a write, a call to code not in the repository whose failure is caught right here is the request.
        if (v.k !== 'sym' || v.full || !this.guard || node.argument.type !== 'CallExpression') return this.wait(v);
        if (this.writing) return this.wait(this.request({ node: node.argument, what: 'call', write: true }));
        // A package this scan does not know, or a client that was handed over (`client.cancelTasks()`), waited for in a
        // `try` with a `catch`: the code itself says that this can fail. Whoever handed it over may tell of its failures: a doubt.
        const path = called(node.argument); const name = path.split('.').pop(); const from = v.id.replace(/^new /, '');
        const handed = !OUTSIDE.test(from) && !/Quer(?:y|ies)|QueryData/.test(name) && CLIENTS.test(path.slice(0, -name.length)) && !/^props of [^.]*\.[^.]*$/.test(v.id);
        if (this.initial || this.inner || !(handed || OUTSIDE.test(from)) || LOCAL.test(from) || !REMOTE.test(name)) return this.wait(v);
        this.rpc.add(spot(node.argument)); return this.wait(this.request({ node: node.argument, what: name, write: !READS.test(name), theirs: /[:.]use[A-Z]/.test(way(from)) || ((handed || madeSo(this, from)) && 'made') }));
      }
      case 'YieldExpression': return node.argument ? this.eval(node.argument, env) : UNDEF;
      case 'NewExpression': return this.make(node, env);
      case 'CallExpression': return this.call(node, env);
      case 'MemberExpression': return this.get(this.eval(node.object, env), this.key(node, env), node);
      case 'OptionalMemberExpression': case 'OptionalCallExpression': { const v = this.chain(node, env); return v === SHORT ? this.short : v; }
      case 'ImportExpression': return this.importing(node.source, env);
      case 'Import': return sym('import');
      case 'TSAsExpression': case 'TSNonNullExpression': case 'TSSatisfiesExpression': case 'TSTypeAssertion': case 'TSInstantiationExpression': case 'TypeCastExpression': case 'ParenthesizedExpression': return this.eval(node.expression, env);
      case 'JSXElement': return this.element(node, env);
      case 'JSXFragment': return { k: 'jsx', node, type: lit('<>'), name: '<>', props: new Map(), children: this.kids(node, env) };
      case 'JSXExpressionContainer': return node.expression.type === 'JSXEmptyExpression' ? UNDEF : this.eval(node.expression, env);
      case 'JSXSpreadChild': return this.eval(node.expression, env);
      case 'MetaProperty': return sym('import.meta', { t: true });
      case 'Super': return sym('super', { t: true });
      default: return sym(`${node.type}@${spot(node)}`);
    }
  }

  name(node, env) {
    if (node.name === 'undefined') return UNDEF;
    const s = this.slot(node.name, env);
    if (s) return this.read(s, `${node.mod.file}:${node.name}`);
    return globalValue(this, node.name);
  }
  key(node, env) { if (!node.computed) return node.property.name ?? `#${node.property.id?.name}`; const k = this.settle(this.eval(node.property, env)); return k.k === 'lit' ? k.v : k; }
  chain(node, env) {
    const inner = node.object ?? node.callee;
    const into = (n) => (/^Optional/.test(n.type) ? this.chain(n, env) : this.eval(n, env));
    if (node.object) {
      const o = into(inner); if (o === SHORT) return SHORT;
      return this.maybe(o, node.optional, (x) => this.get(x, this.key(node, env), node));
    }
    let self = null; let f;
    if (/MemberExpression$/.test(inner.type)) {
      self = into(inner.object); if (self === SHORT) return SHORT;
      f = this.maybe(self, inner.optional, (x) => this.get(x, this.key(inner, env), inner)); if (f === SHORT) return SHORT;
    } else { f = into(inner); if (f === SHORT) return SHORT; }
    return this.maybe(f, node.optional, (x) => this.callValue(x, this.args(node, env), node, self));
  }
  maybe(v, optional, run) {
    if (!optional) return run(v);
    v = this.settle(v); const n = this.isNull(v);
    if (n === true) { this.short = v.err ? MISSING : UNDEF; return SHORT; }
    if (n === false || v.k === 'sym') return run(v); // an unknown is taken to be there
    if (v.k === 'cond') { const got = (x) => { const r = this.isNull(x) === true ? UNDEF : this.maybe(x, true, run); return r === SHORT ? UNDEF : r; }; return this.choose(v.c, () => got(v.a), () => got(v.b)); }
    return run(v);
  }
  logic(node, env) { return this.logical(node.operator, this.eval(node.left, env), () => this.eval(node.right, env)); }
  logical(op, a, right) {
    a = this.settle(a);
    if (op === '??') {
      const n = this.isNull(a);
      if (n === true) return kin(right(), a); if (n === false) return a;
      if (a.k === 'cond') return this.choose(n, right, () => this.settle(a));
      return this.choose(n, right, () => a);
    }
    const t = this.truth(a);
    if (typeof t === 'boolean') return (op === '&&') === t ? kin(right(), a) : a;
    const keep = a.k === 'sym' && (a.bool || a.not || a.eq) ? bool(op === '||') : a;
    return op === '&&' ? this.choose(t, right, () => (keep === a ? this.falsy(a) : keep)) : this.choose(t, () => this.settle(keep), right);
  }
  falsy(a) { return a.k === 'sym' ? sym(a.id, { ...a, t: false }) : this.settle(a); }

  binary(op, a, b) {
    a = this.settle(a); b = this.settle(b);
    switch (op) {
      case '===': return this.equal(a, b); case '!==': return this.not(this.equal(a, b));
      case '==': return this.equal(a, b, true); case '!=': return this.not(this.equal(a, b, true));
      case '+': return a.k === 'lit' && b.k === 'lit' ? lit(a.v + b.v) : [a, b].some((x) => (x.k === 'lit' && typeof x.v === 'string') || x.parts) ? this.joinText([a, b]) : sym(`(${this.ser(a)}+${this.ser(b)})`);
      default:
    }
    if (a.k === 'cond') return this.either(a.c, this.binary(op, a.a, b), this.binary(op, a.b, b));
    if (b.k === 'cond') return this.either(b.c, this.binary(op, a, b.a), this.binary(op, a, b.b));
    const num = (x) => (x.k === 'lit' ? x.v : x.k === 'empty' ? 0 : undefined);
    const [x, y] = [num(a), num(b)];
    if ((a.k === 'lit' || a.k === 'empty') && (b.k === 'lit' || b.k === 'empty')) {
      switch (op) { case '<': return bool(x < y); case '>': return bool(x > y); case '<=': return bool(x <= y); case '>=': return bool(x >= y); case '-': return kin(lit(x - y), a, b); case '*': return kin(lit(x * y), a, b); case '/': return kin(lit(x / y), a, b); case '%': return kin(lit(x % y), a, b); default: }
    }
    if (op === 'instanceof') { const is = kindOf(this, a, b.name || last(b.id || ''), b.k === 'fn' && b.cls ? b : null); if (is !== undefined) return bool(is); }
    if (a.pos && typeof y === 'number') { if (op === '>' && y <= 0) return TRUE; if (op === '>=' && y <= 1) return TRUE; if (op === '<' && y <= 1) return FALSE; if (op === '<=' && y <= 0) return FALSE; }
    if (b.pos && typeof x === 'number') return this.binary({ '<': '>', '>': '<', '<=': '>=', '>=': '<=' }[op] || op, b, { ...a, again: true });
    return sym(`(${this.ser(a)}${op}${this.ser(b)})`, { bool: /^(?:<|>|<=|>=|in|instanceof)$/.test(op) });
  }
  joinText(parts) {
    const flat = parts.flatMap((p) => p.parts || [p]);
    if (flat.every((p) => p.k === 'lit')) return { ...lit(flat.map((p) => String(p.v)).join('')), ...(flat.some((p) => p.err) ? { err: true } : {}) };
    return sym(`\`${flat.map((p) => (p.k === 'lit' ? String(p.v) : `\${${this.ser(p)}}`)).join('')}\``, { parts: flat, ...(flat.some((p) => p.k === 'lit' && p.v) ? { t: true } : {}) });
  }

  object(node, env) {
    const out = obj({}, { node });
    for (const p of node.properties) {
      if (p.type === 'SpreadElement') {
        const v = this.settle(this.eval(p.argument, env));
        this.spread(out, v); continue;
      }
      const name = p.computed ? (() => { const k = this.settle(this.eval(p.key, env)); return k.k === 'lit' ? String(k.v) : k.action ?? null; })() : p.key.name ?? String(p.key.value); // an action creator is keyed by its type
      if (name === null) { out.open = true; out.id = `object@${spot(node)}`; if (p.value) this.eval(p.value, env); continue; }
      if (p.type === 'ObjectMethod') {
        const f = this.define(p, { ...env, vars: env.vars, self: out, parent: env.parent }); f.name = name; f.env = this.env(env, { self: out });
        out.props.set(name, p.kind === 'get' ? { get: () => this.callFn(f, [], p, out) } : p.kind === 'set' ? out.props.get(name) || { v: UNDEF } : { v: f });
      } else { const v = this.eval(p.value, env); if (v.k === 'fn' && !v.name) v.name = name; out.props.set(name, { v }); }
    }
    return out;
  }
  spread(out, v) {
    if (v.k === 'obj') { for (const [n, s] of v.props) out.props.set(n, s.get || s.state ? { v: this.readSlot(s) } : { v: s.v }); if (v.open) { out.open = true; out.id = v.id; } if (v.query) out.query = v.query; } else if (v.k === 'cond') {
      const a = obj({}); const b = obj({}); this.spread(a, this.settle(v.a)); this.spread(b, this.settle(v.b));
      for (const n of new Set([...a.props.keys(), ...b.props.keys()])) { const was = out.props.get(n)?.v ?? UNDEF; out.props.set(n, { v: this.either(v.c, a.props.get(n)?.v ?? was, b.props.get(n)?.v ?? was) }); }
      if (a.open || b.open) { out.open = true; out.id = a.id || b.id; }
    } else if (v.k === 'sym') { if (v.toast) for (const n of SAYS(v.id)) out.props.set(n, { v: { ...this.prop(v.id, n, v), theirs: true } }); else for (const [n, s] of out.props) if (s.v?.theirs) out.props.set(n, { v: this.prop(v.id, n, v) }); out.open = true; out.id = v.id; }
  }
  // Is this a call of a service client the file holds, whether or not anything led there?
  service(n) {
    if (n.type !== 'CallExpression') return false; let root = n.callee; while (root.type === 'MemberExpression') root = root.object;
    const at = root.type === 'Identifier' && n.mod.env && this.slot(root.name, n.mod.env); const from = at && (at.from ? this.read(at, root.name) : this.readSlot(at));
    if (from?.k === 'client' && from.kind === 'auth') return !/(?:^|\.)(?:use[A-Z]|\$)/.test(called(n)); // better-auth: `auth.signIn.email()`, or `signOut()` taken out of it
    const own = n.type === 'CallExpression' && n.callee.type === 'Identifier'; const o = own ? n.callee : n.type === 'CallExpression' && n.callee.type === 'MemberExpression' && n.callee.object; const s = o?.type === 'Identifier' && n.mod.env && this.slot(o.name, n.mod.env); const v = s && (s.from ? this.read(s, o.name) : this.readSlot(s)); return v?.k === 'client' && (own ? v.kind === 'axios' : v.kind === 'rpc');
  }
  // Remember that somebody asked for this part of what a query or a mutation gives back.
  watch(o, name, who) { const s = o.props.get(name); if (s) { const { v } = s; o.props.set(name, { v, get: () => { this.asked?.add(who); return v; } }); } }
  readSlot(s) { return s.get ? s.get() : s.state ? this.readState(s) : s.v; }

  // ---------- reaching into a value ----------

  get(v, name, node) {
    v = this.settle(v);
    if (typeof name === 'object' && name !== null) { // a key nobody knows
      if (v.k === 'lit' && v.v == null) return this.crash(v, name, node);
      if (v.k === 'arr') return v.items.length ? v.items[0] : UNDEF;
      return v.k === 'empty' ? UNDEF : sym(`${this.ser(v)}[${this.ser(name)}]`);
    }
    switch (v.k) {
      case 'lit': return v.v == null ? this.crash(v, name, node) : member(this, v, name, node);
      case 'cond': { const side = (x) => () => { x = this.settle(x); return nullish(x) ? UNDEF : this.get(x, name, node); }; return this.choose(v.c, side(v.a), side(v.b)); }
      case 'obj': {
        const s = v.props.get(String(name));
        if (s) { if (s.from) return this.read(s, name); const x = this.readSlot(s) ?? UNDEF; return this.failed.v ? this.lent.value(x, String(name), { of: v }) : x; }
        return v.open ? this.prop(v.id || 'object', name) : v.cls && member(this, v, name, node) || (this.failed.v ? this.lent.value(UNDEF, String(name), { of: v }) : UNDEF);
      }
      case 'ns': return this.exported(v.mod, String(name));
      case 'fn': { const x = v.props?.get(String(name))?.v ?? member(this, v, name, node) ?? UNDEF; return this.failed.v ? this.lent.value(x, String(name), { of: v }) : x; }
      case 'sym': return member(this, v, name, node) ?? this.prop(v.id, name, v);
      default: return member(this, v, name, node) ?? sym(`${this.ser(v)}.${String(name)}`);
    }
  }
  prop(id, name, of = {}) { const s = this.heap.get(`${id}.${String(name)}`); if (s) this.reads?.add(s); if (s && s.v !== null) return s.v;
    if (of.whole && of.from && of.from !== 'axios' && !/^(?:message|name|stack|cause)$/.test(String(name))) return MISSING; // a plain error, given nothing more
    if (of.err && /^the error\b/.test(id) && /^(?:status|statusCode|httpStatus)$/.test(String(name))) return BROKEN;
    return sym(`${id}.${String(name)}`, { ...(of.err ? { err: true } : {}), ...(of.whole && (/^(?:message|name|stack)$/.test(String(name)) || (of.from === 'axios' && name === 'config')) ? { t: true } : {}), ...(of.bad ? { bad: true } : {}), ...(of.lent ? { lent: true } : {}), ...(of.full && name === 'length' ? { t: true, pos: true } : {}) }); }
  crash(v, name, node) { throw new Thrown(ERROR, { node, name }); }

  assign(target, v, env) {
    switch (target.type) {
      case 'Identifier': { const s = this.slot(target.name, env); if (!s) return; if (s.state) return this.setState(s, v, target); if (!s.from) { this.write(s, v); if (s.top) this.note('var', { name: target.name, slot: s, val: v, node: target }); } return; }
      case 'MemberExpression': case 'OptionalMemberExpression': this.put(this.eval(target.object, env), this.key(target, env), v, target); return;
      case 'ArrayPattern': target.elements.forEach((e, i) => e && this.assign(e, this.get(v, i, target), env)); return;
      case 'ObjectPattern': for (const p of target.properties) if (p.type !== 'RestElement') this.assign(p.value, this.get(v, p.key.name ?? p.key.value, target), env); return;
      case 'AssignmentPattern': this.assign(target.left, v, env); return;
      case 'TSAsExpression': case 'TSNonNullExpression': case 'ParenthesizedExpression': this.assign(target.expression, v, env); return;
      default:
    }
  }
  // An object filled under names nobody knows is open from then on, until what the run did is put back.
  fill(o, node) {
    if (!o.filled) { o.filled = { v: FALSE }; o.id ||= `filled@${spot(node)}`; Object.defineProperty(o, 'open', { get: () => !isLit(o.filled.v, false), enumerable: true }); }
    this.write(o.filled, TRUE);
  }
  put(o, name, v, node) {
    o = this.settle(o);
    if (typeof name === 'object') { if (o.k === 'sym') this.note('dom', { key: `${o.id}[]`, val: v, node }); else if (o.k === 'obj') { if (!o.dom && !o.open) this.fill(o, node); this.note('var', { name: '[]', val: v, node }); } return; } // something is in it from here on, and nobody can say what
    if (o.k === 'signal') { if (name === 'value' && o.slot) this.setState(o.slot, v, node); return; }
    if (o.k === 'cond') { this.put(o.a, name, v, node); this.put(o.b, name, v, node); return; }
    if (o.k === 'fn') { if (!o.props) return; let p = o.props.get(String(name)); if (!p) { p = { v: member(this, o, name, node) ?? UNDEF }; o.props.set(String(name), p); } this.write(p, v); return; } // put back with the rest: an instance made on first use is made again by the next run
    if (o.k === 'obj' && !o.dom) { let s = o.props.get(String(name)); if (s?.state) return this.setState(s, v, node); if (!s) { s = { v: UNDEF }; o.props.set(String(name), s); } if (s.get || s.from) return; this.write(s, v); if (!o.ref) this.note('var', { name: String(name), slot: s, val: v, node }); return; }
    if (o.k !== 'sym' && o.k !== 'obj') return;
    const key = `${o.id}.${String(name)}`;
    let s = this.heap.get(key); if (!s) { s = { v: null, key }; this.heap.set(key, s); }
    this.write(s, v); if (o.err) return; // `err.status = 500`: what an error carries is on no screen
    if (/^on(?!message|open$|error|close$|load|progress|timeout|abort|readystate)[a-z]+$/.test(String(name)) && (v.k === 'fn' || v.k === 'native')) { this.listen({ fn: v, attr: String(name), el: o, node, host: true }); return; }
    if (/^location\b|^window\.location/.test(key)) this.note('go', { key, val: v, node }); else this.note('dom', { key, slot: s, val: v, node });
  }
  listen(h) { if (h.fn.k === 'fn' || h.fn.k === 'native') this.handlers.push({ assume: new Map(this.assume), contexts: this.contexts.slice(), frames: this.frames.slice(), ...h }); }

  // ---------- calls ----------

  args(node, env) {
    const out = [];
    for (const a of node.arguments) {
      if (a.type !== 'SpreadElement') { out.push(this.eval(a, env)); continue; }
      const v = this.settle(this.eval(a.argument, env)); if (v.k === 'arr') out.push(...v.items); else out.push(sym(`${this.ser(v)}.0`));
    }
    return out;
  }
  call(node, env) {
    const c = node.callee;
    if (c.type === 'Import') return this.importing(node.arguments[0], env);
    if (c.type === 'Super') { this.args(node, env); return UNDEF; }
    if (/^(?:Optional)?MemberExpression$/.test(c.type)) {
      const self = /^Optional/.test(c.object.type) ? this.eval(c.object, env) : this.eval(c.object, env);
      const f = this.get(self, this.key(c, env), c);
      return this.callValue(f, this.args(node, env), node, self);
    }
    return this.callValue(this.eval(c, env), this.args(node, env), node, null);
  }
  importing(source, env) { const spec = source?.type === 'StringLiteral' && this.repo.resolve(env.mod, source.value); return ok(spec ? { k: 'ns', mod: spec } : sym(`import ${source?.value ?? '?'}`)); }

  callValue(f, args, node, self) {
    if (node?.mod) this.ran.add(spot(node));
    this.spy?.push({ node, args });
    f = this.settle(f);
    if (f.k === 'cond') { const side = (x) => () => { x = this.settle(x); return nullish(x) ? UNDEF : this.callValue(x, args, node, self); }; return this.choose(f.c, side(f.a), side(f.b)); }
    if (f.k === 'native') { this.stack.push(node); try { return f.call(args, node, self); } finally { this.stack.pop(); } }
    if (f.k === 'fn') return this.callFn(f, args, node, self);
    if (f.k === 'lit' && f.v == null) return this.crash(f, 'call', node);
    this.stack.push(node);
    try { return callUnknown(this, f, args, node, self); } finally { this.stack.pop(); }
  }

  callFn(f, args, node, self) {
    if (f.bound) { self = f.bound; }
    const name = f.name || '';
    if (TOAST.test(name) || TOAST.test(called(node).split('.').pop())) { this.note('tell', { name, args, node }); return sym(`toast@${spot(node)}`, { t: true }); }
    if (f.remote) { if (node?.mod) this.remote.add(spot(node)); this.stack.push(node); try { return this.request({ node, what: name, data: arr(args), write: !/^(?:get|list|fetch|load|find|read|search)/i.test(name), err: true, ...this.answers(f, node) }); } finally { this.stack.pop(); } }
    if (f.cls) return this.instance(f, args, node);
    const n = f.node; const busy = this.active.get(n) || 0;
    if (busy > 1 && this.failed.v) this.note('cut', { node });
    if (busy > 1 || this.depth > 40 || n.generator) return n.async ? ok(sym(`${name}()@${spot(n)}`)) : sym(`${name}()@${spot(n)}`);
    const env = this.env(f.env); env.fn = env;
    if (n.type !== 'ArrowFunctionExpression') env.self = self || f.env.self || UNDEF;
    const was = this.failed.v; const maker = this.maker; if (f.by) this.maker = f.by;
    this.active.set(n, busy + 1); this.stack.push(node); this.depth++;
    const run = () => {
      n.params.forEach((p, i) => { if (p.type === 'RestElement') this.bind(p.argument, arr(args.slice(i)), env); else this.bind(p, args[i] ?? UNDEF, env); });
      if (n.body.type !== 'BlockStatement') return this.eval(n.body, env);
      this.hoist(n.body.body, env);
      const c = this.block(n.body.body, env);
      return !c ? UNDEF : c.t === 'maybe' ? this.either(c.c, c.v, UNDEF) : c.v ?? UNDEF;
    };
    try {
      if (!n.async) { const v = run(); if (v.k === 'promise' && v.f && v.s === 'fail') this.ended.add(n); return v; }
      let p;
      try {
        // Run where something has failed before, it may well go right: what it might refuse is not taken for a throw, but where an interceptor is given that failure.
        const v = run(); p = was && v.k !== 'promise' && !(this.answering() && args.some((a) => this.ser(a).includes(ERROR.id))) ? ok(v) : this.promised(v); p = { ...p, f: p.f || (this.failed.v && !was) };
      } catch (e) {
        if (e instanceof Paused) p = PENDING; else if (e instanceof Thrown) p = { ...fail(e.value), f: this.failed.v || e.value.id === ERROR.id, crash: e.crash, at: e.at }; else throw e;
      }
      this.write(this.failed, was); if (p.f && p.s === 'fail') this.ended.add(n);
      return p;
    } catch (e) { if (e instanceof Thrown && this.failed.v) this.ended.add(n); throw e; } finally { this.active.set(n, busy); this.stack.pop(); this.depth--; this.maker = maker; }
  }
  flat(p) { while (p.k === 'promise' && p.v.k === 'promise') p = { ...p.v, f: p.f || p.v.f }; return p; }
  // What a function gives back, as one promise. Where a side of a condition gives a rejected one, it is as if it had thrown (see `choose`).
  promised(v) {
    if (v.k === 'promise') return this.flat(v);
    if (!rejects(v)) return ok(v);
    v = this.settle(v); if (v.k !== 'cond') return this.promised(v);
    const [a, b] = [this.promised(v.a), this.promised(v.b)]; const waits = [a, b].find((p) => p.s === 'pending'); if (waits) return waits;
    if (a.s !== b.s) return (a.s === 'fail') === !!this.failed.v ? a : b;
    return { ...a, v: this.either(v.c, a.v, b.v), f: a.f || b.f };
  }

  make(node, env) {
    const c = this.settle(this.eval(node.callee, env)); const args = this.args(node, env);
    this.ran.add(spot(node));
    if (c.k === 'fn') return c.cls ? this.instance(c, args, node) : this.callFn(c, args, node, obj({}, { id: `new@${spot(node)}` }));
    if (c.k === 'native') return c.call(args, node, null, true);
    return callUnknown(this, c, args, node, null, true);
  }
  instance(f, args, node) {
    const self = obj({}, { cls: f, id: `${f.name || 'object'}@${spot(node)}` });
    const env = this.env(f.env, { self });
    const build = (cls, e) => {
      if (cls.node.superClass) { const up = this.settle(this.eval(cls.node.superClass, cls.env)); if (up.k === 'fn' && up.cls && up !== cls) build(up, this.env(up.env, { self })); else { self.open = true; self.up = up; } }
      for (const m of cls.node.body.body) {
        const name = m.key ? m.key.name ?? m.key.value ?? `#${m.key.id?.name}` : null;
        if (m.static || name === null) continue;
        if (/Method$/.test(m.type) && m.kind !== 'constructor' && m.body) { const fn = { k: 'fn', node: m, env: e, name: String(name), bound: self, props: new Map() }; self.props.set(String(name), m.kind === 'get' ? { get: () => this.callFn(fn, [], m, self) } : m.kind === 'set' ? self.props.get(name) || { v: UNDEF } : { v: fn }); }
      }
      for (const m of cls.node.body.body) if (/^Class(?:Private)?Property$/.test(m.type) && !m.static) { const name = m.key.name ?? m.key.value ?? `#${m.key.id?.name}`; const v = m.value ? this.eval(m.value, e) : UNDEF; if (v.k === 'fn' && !v.name) v.name = String(name); self.props.set(String(name), { v }); }
      const make = cls.node.body.body.find((m) => m.kind === 'constructor' && m.body);
      if (make && cls === f) {
        const inner = this.env(e); inner.fn = inner;
        make.params.forEach((p, i) => { const q = p.type === 'TSParameterProperty' ? p.parameter : p; this.bind(q.type === 'RestElement' ? q.argument : q, args[i] ?? UNDEF, inner); if (p.type === 'TSParameterProperty') { const id = q.left ?? q; self.props.set(id.name, { v: inner.vars.get(id.name).v }); } });
        if ((this.active.get(make) || 0) < 2) { this.active.set(make, (this.active.get(make) || 0) + 1); try { this.block(make.body.body, inner); } finally { this.active.set(make, this.active.get(make) - 1); } }
      }
    };
    build(f, env);
    if (/Error$/.test(self.up?.name || last(self.up?.id || ''))) { Object.assign(self, { id: `error@${spot(node)}`, err: true, whole: true, open: false }); for (const n of ['message', 'name', 'stack']) if (!self.props.has(n)) self.props.set(n, { v: sym(`${self.id}.${n}`, { t: true, err: true }) }); }
    return self;
  }

  // ---------- promises and requests ----------

  wait(v) {
    v = this.settle(v);
    if (v.k === 'cond') { const bad = [v.a, v.b].find((x) => x.k === 'promise' && x.s !== 'ok'); return bad && this.hit.v ? this.wait(bad) : this.either(v.c, v.a.k === 'promise' ? v.a.v : v.a, v.b.k === 'promise' ? v.b.v : v.b); }
    if (v.k === 'client') v = settleClient(this, v, this.stack[this.stack.length - 1] || v.node);
    if (v.k !== 'promise') return v;
    v = this.flat(v);
    if (v.s === 'pending') throw new Paused();
    if (v.f) this.write(this.failed, true);
    if (v.s === 'fail') throw new Thrown(v.v, v.crash);
    return v.v;
  }
  later(failed, run) { // what a .then or .catch is given, at its own time
    const was = this.failed.v; this.write(this.failed, failed || was);
    let p;
    try {
      // As in `callFn`: run where something has failed before, and giving back nothing of that failure, it may well go right.
      const v = run(); p = was && !failed && v.k !== 'promise' && !this.ser(v).includes(ERROR.id) ? ok(v) : this.promised(v); p = { ...p, f: p.f || failed };
    } catch (e) { if (e instanceof Paused) p = PENDING; else if (e instanceof Thrown) p = { ...fail(e.value), crash: e.crash }; else throw e; }
    this.write(this.failed, was);
    return p;
  }
  then(p, yes, no) {
    p = this.flat(p);
    if (p.s === 'pending') return p;
    const f = p.s === 'ok' ? yes : no;
    if (p.s === 'fail' && f?.node) this.note('catch', { node: f.node });
    return f && !nullish(f) ? this.later(p.s === 'fail' || p.f, () => this.callValue(f, [p.v], f.node || this.stack[this.stack.length - 1], null)) : p;
  }
  anyway(p, run) { p = this.flat(p); if (p.s !== 'pending' && run) this.later(p.s === 'fail' || p.f, () => this.callValue(run, [], run.node || this.stack[this.stack.length - 1], null)); return p; }

  // The name of an answer; the one the scan asks about can be told from every other that comes the same way.
  // The answers of a server action whose returns are written out: what its caller holds when the work failed, and when not.
  answers(f, node) {
    const all = (f.node.outcomes ??= { is: outcomes(f, this) }).is; if (!all) return {};
    const id = this.answerId(node); const plain = (v) => (v.type === 'NullLiteral' ? NULL : /^(?:Boolean|Numeric|String)Literal$/.test(v.type) ? lit(v.value) : v.type === 'ArrayExpression' && !v.elements.length ? arr([]) : v.name === 'undefined' ? UNDEF : null);
    const said = (o, k) => { const p = o.properties.find((x) => (x.key.name ?? x.key.value) === k); if (!p) return o.rest ? sym('not known') : UNDEF; const v = plain(bare(p.value)); return /^errors?$/.test(k) ? ERROR : v && v.k === 'lit' && typeof v.v !== 'string' ? v : /message|reason|detail/i.test(k) ? sym('the error.message', { t: true, err: true }) : all.speaks(bare(p.value), k) ? sym(`the error.${k}`, { t: true }) : sym(`refused.${k}`); };
    const rest = all.bad.some((o) => o.rest); const bad = obj(rest ? { error: ERROR, errors: ERROR, data: MISSING } : {}, { open: rest, id: 'refused', refusal: true });
    for (const k of new Set(all.bad.flatMap((o) => o.properties.map((p) => p.key.name ?? p.key.value)))) { const vs = all.bad.map((o) => said(o, k)); bad.props.set(k, { v: vs.every((v) => this.ser(v) === this.ser(vs[0])) ? vs[0] : sym(`${vs.some((v) => HINGE.test(this.ser(v))) ? 'the error' : 'refused'}.${k}`) }); } // what only some of them have is not known
    if (!all.good.length) return { http: bad, value: UNDEF, none: UNDEF };
    const names = new Set(all.good.flatMap((o) => o.properties.map((p) => p.key.name ?? p.key.value))); const good = {}; for (const k of names) if (!bad.props.has(k)) bad.props.set(k, { v: MISSING });
    for (const k of names) { const vs = all.good.map((o) => { const p = o.properties.find((x) => (x.key.name ?? x.key.value) === k); return p ? plain(bare(p.value)) : o.rest ? null : UNDEF; }); good[k] = vs.every((v) => v && this.ser(v) === this.ser(vs[0])) ? vs[0] : sym(`${id}.${k}`, all.good.length === 1 ? { t: true } : {}); }
    return { http: bad, value: obj(good, { id, open: all.good.some((o) => o.rest) }) };
  }
  answerId(node) { return `answer@${spot(node)}${this.mode?.mark && this.mode.key === (this.stack.map((n) => spot(n)).join('>') || spot(node)) ? '*' : ''}`; }
  // One call that leaves this machine. `how` a chosen one ends is the scan's question.
  request({ node, what, url, path = null, data = null, write = false, value = null, http = null, none = null, err = null, bad = ERROR, verb = '', aside = false, theirs = false, of = null, chain = false }) {
    const key = this.stack.map((n) => spot(n)).join('>') || spot(node);
    const also = !!this.mode?.also?.has(key);
    this.note('request', { key, node, what, of, chain, also, url, path, data, write, verb, aside: aside || !!this.warm, http: !!http, refusal: !!http?.refusal, theirs, by: this.by, frames: this.frames.slice(), given: this.assume });
    const full = sym(this.answerId(node), { t: true, full: true });
    if (this.mode?.key !== key && !also) return this.mode?.rest && this.hit.v ? PENDING : ok(value ?? full); // sent beside the one that waits, it waits too
    if (this.hit.v && this.mode.how === 'pause') return ok(value ?? full);
    if (!this.hit.v) { this.write(this.hit, true); this.mode.seen?.(this); }
    switch (this.mode.how) {
      case 'pause': return PENDING;
      case 'full': return ok(value ?? full);
      case 'none': return ok(none ?? { k: 'empty', id: `answer@${spot(node)}` });
      case 'http': return http ? ok(http, true) : fail(bad);
      default: return err && err !== true ? { ...ok(err), f: true } : fail(bad);
    }
  }

  // ---------- what is drawn ----------

  kids(node, env) {
    const out = [];
    for (const c of node.children) {
      if (c.type === 'JSXText') { const s = c.value.replace(/\s*\n\s*/g, '\n').replace(/^\n+|\n+$/g, '').replace(/\n+/g, ' '); if (s) out.push(lit(s)); } else out.push(this.eval(c, env));
    }
    return out;
  }
  element(node, env) {
    const open = node.openingElement; const n = open.name; const name = jsxName(n);
    let type;
    if (n.type === 'JSXIdentifier') type = /^[a-z]/.test(n.name) && !this.slot(n.name, env) ? lit(n.name) : this.name({ name: n.name, mod: node.mod, type: 'Identifier' }, env);
    else if (n.type === 'JSXMemberExpression') { const into = (x) => (x.type === 'JSXIdentifier' ? (x.name === 'this' ? env.self : this.name({ name: x.name, mod: node.mod }, env)) : this.get(into(x.object), x.property.name, node)); type = into(n); } else type = lit(name);
    const props = new Map();
    for (const a of open.attributes) {
      if (a.type === 'JSXSpreadAttribute') {
        const v = this.settle(this.eval(a.argument, env));
        if (v.k === 'obj') { for (const [p, s] of v.props) props.set(p, this.readSlot(s)); if (v.open) props.set('...', sym(v.id || 'props')); } else if (v.k !== 'lit') props.set('...', v);
      } else props.set(a.name.type === 'JSXNamespacedName' ? `${a.name.namespace.name}:${a.name.name.name}` : a.name.name, a.value ? this.eval(a.value, env) : TRUE);
    }
    const kids = this.kids(node, env);
    return { k: 'jsx', node, by: this.maker, type, name, props, children: kids.length ? kids : props.has('children') ? [props.get('children')] : [] };
  }

  // Values to a tree of what a person gets: text, elements, and forks nobody can settle.
  draw(v) {
    if (--this.fuel < 0) throw new TooMuch();
    v = this.settle(v);
    switch (v.k) {
      case 'lit': return v.v === null || v.v === undefined || typeof v.v === 'boolean' || v.v === '' ? [] : [{ t: 'text', s: String(v.v) }];
      case 'cond': {
        const a = this.side(v.c, true, () => this.draw(v.a)); const b = this.side(v.c, false, () => this.draw(v.b));
        for (const r of [a, b]) { if (r.paused) throw r.paused; this.log.push(...r.events.map((e) => ({ ...e, may: true }))); }
        const [x, y] = [a, b].map((r) => (r.thrown ? (r.thrown.crash ? [{ t: 'crash', ...r.thrown.crash, may: true }] : []) : r.val));
        return sameTree(x, y) ? x : [{ t: 'if', c: v.c, a: x, b: y }];
      }
      case 'arr': return v.items.flatMap((x) => this.draw(x)).concat(v.open ? [{ t: 'more' }] : []);
      case 'spread': return this.draw(v.v);
      case 'jsx': return this.drawElement(v);
      case 'signal': return this.draw(this.get(v, 'value', v.node));
      case 'sym': return v.parts ? v.parts.flatMap((p) => this.draw(p)) : v.t === false ? [] : [{ t: 'val', id: v.id, err: v.err }];
      default: return [];
    }
  }
  drawElement(el) {
    const type = this.settle(el.type); const p = el.props;
    if (type.k === 'cond') return this.draw(this.either(type.c, { ...el, type: type.a }, { ...el, type: type.b }));
    if (type.k === 'provider') { this.contexts.push([type.ctx, p.get('value') ?? UNDEF]); if (!this.provided) (type.ctx.given ||= new Map()).set(el.node, p.get('value') ?? UNDEF); try { return [{ t: 'el', name: 'Provider', node: el.node, sig: this.ser(p.get('value')), kids: el.children.flatMap((c) => this.draw(c)) }]; } finally { this.contexts.pop(); } }
    if (type.k === 'fn') {
      const props = obj({}); for (const [n, v] of p) { if (n === '...') { props.open = true; props.id = this.ser(v); } else props.props.set(n, { v }); }
      if (el.children.length) props.props.set('children', { v: el.children.length === 1 ? el.children[0] : arr(el.children) });
      return this.drawComponent(type, props, el.node, el.by);
    }
    if (type.draws || (type.k === 'sym' && /\.FlexRender$/.test(type.id))) return this.draw(tableCells(this, obj(Object.fromEntries(p)), el.node));
    if (type.k === 'lit' && type.v === '<>') return el.children.flatMap((c) => this.draw(c));
    const host = type.k === 'lit'; const name = host ? type.v : el.name;
    if (!host && ['open', 'isOpen', 'visible', 'show', 'opened'].some((n) => isLit(this.settle(p.get(n) ?? UNDEF), false))) return []; // a package's dialog, closed
    const kids = el.children.flatMap((c) => (c.k === 'fn' && !host ? this.draw(this.callValue(c, [sym(`${name} gives`), sym(`${name} gives 2`)], el.node, null)) : this.draw(c)));
    const sig = []; const held = [];
    for (const [n, v] of p) {
      if (n === 'children' || n === 'key' || n === 'ref') continue;
      if (v.k === 'fn' || v.k === 'native') { if (/^on[A-Z]/.test(n) || n === 'action') held.push([n, v]); else if (!host && /^render|^cell|^header|^children/i.test(n)) kids.push(...this.draw(this.callValue(v, [sym(`${name} gives`)], el.node, null))); continue; }
      if (!host && v.k === 'jsx' && !/^(?:element|errorElement|Component|fallback)$/.test(n)) { kids.push(...this.draw(v)); continue; }
      if (v.k === 'jsx') continue;
      if (!host && LISTS.test(n)) kids.push(...this.entries(v, name, el.node));
      sig.push(`${n}=${this.ser(v)}`);
    }
    const tree = { t: 'el', name, host, node: el.node, props: p, sig: sig.join(' '), kids };
    for (const [attr, fn] of held) this.listen({ fn, attr, el: tree, node: el.node, host, native: host || /^on(?:Click|Submit|Press|Select|Change|CheckedChange|ValueChange|OpenChange|KeyDown|Blur|Action)$/.test(attr), disabled: ['disabled', 'loading', 'isLoading', 'pending', 'isPending', 'busy', 'aria-disabled', 'submitting', 'isDisabled'].map((d) => p.get(d)).filter(Boolean) });
    return [tree];
  }
  // What a package draws from a list it is given: the cells of a table's columns, the entries of a menu.
  entries(v, name, node, deep = 0) {
    v = this.settle(v);
    if (v.k === 'spread') return this.entries(v.v, name, node, deep);
    if (v.k === 'cond') return [...this.entries(v.a, name, node, deep), ...this.entries(v.b, name, node, deep)];
    if (v.k === 'arr') return v.items.flatMap((x) => this.entries(x, name, node, deep));
    if (v.k !== 'obj' || v.dom || deep > 3) return [];
    const has = new Map([...v.props.keys()].map((n) => [n, this.get(v, n, node)])); const out = []; const off = this.settle(has.get('disabled') ?? FALSE);
    const label = ['label', 'title', 'text', 'children'].map((n) => { const x = has.get(n); return x?.k === 'lit' ? String(x.v ?? '') : x?.k === 'jsx' ? anyText(this.draw(x)) : ''; }).find((x) => x.trim())?.trim() || '';
    for (const [n, x] of has) {
      if (isFn(x)) { if (/^render|^cell|^(?:header|footer)$/i.test(n)) out.push(...this.draw(this.cell(x, Array.from({ length: 6 }, (_, i) => sym(`${name} gives${i ? ` ${i + 1}` : ''}`)), node))); else if (/^on(?:Click|Press|Select)$/.test(n) && !isLit(off, true)) this.listen({ fn: x, attr: n, node: x.node || node, label, disabled: isLit(off, false) ? [] : [off] }); } else if (x?.k === 'jsx') out.push(...this.draw(x)); else if (LISTS.test(n) || n === 'children') out.push(...this.entries(x, name, node, deep + 1));
    }
    return out;
  }
  // One cell, given values nobody knows. One that cannot be drawn with those is left out, and the page stays.
  cell(f, args, node) { if (!isFn(f)) return f; try { return this.callValue(f, args, node, null); } catch (e) { if (!(e instanceof Thrown)) throw e; return NULL; } }
  drawComponent(f, props, node, by = null) { // `by`: the frame that made the element
    if (f.lazy) { const t = this.settle(f.type); return t.k === 'fn' && !t.lazy ? this.drawComponent(t, props, node, by) : [{ t: 'val', id: `lazy@${spot(f.node)}` }]; }
    // A tree draws itself for its children (a menu, a thread, a folder): one level more says what there is to say, and
    // nobody knows how deep it goes. It is known by who made the element: a row that makes the next row comes back to one
    // place in the code. A stack handed into a stack comes back there too, and was made outside; so was what a function makes
    // that was handed in.
    for (let x = by; x; x = x.by) if (x.f.node === f.node && x.node === node) return [{ t: 'val', id: `${f.name} again` }];
    if (this.depth > 34 || this.frames.length > 80) return [{ t: 'val', id: `${f.name} again` }];
    const frame = { f, node, by, from: this.stack.length }; this.frames.push(frame);
    try {
      let v;
      if (f.cls) {
        const self = this.instance(f, [props], node); self.props.set('props', { v: props });
        const st = self.props.get('state')?.v; const state = obj({}, { open: true, id: `state of ${f.name}` });
        if (st?.k === 'obj') for (const [n, s] of st.props) state.props.set(n, this.stateSlot(`${spot(f.node)}.${n}`, n, s.v));
        self.props.set('state', { v: state });
        self.props.set('setState', { v: native('setState', ([x], at) => { const v2 = x?.k === 'fn' ? this.callValue(x, [state, props], at, null) : x; if (v2?.k === 'obj') for (const [n, s] of v2.props) { if (!state.props.has(n)) state.props.set(n, this.stateSlot(`${spot(f.node)}.${n}`, n, UNDEF)); this.setState(state.props.get(n), this.readSlot(s), at); } return UNDEF; }) });
        const mount = self.props.get('componentDidMount')?.v; if (mount?.k === 'fn') this.effects.push({ fn: mount, node: mount.node, deps: arr([]), frames: this.frames.slice(), contexts: this.contexts.slice(), assume: new Map(this.assume) });
        const render = self.props.get('render')?.v; v = render ? this.callFn({ ...render, by: frame }, [], node, self) : UNDEF;
      } else v = this.callFn({ ...f, name: '', by: frame }, [props, UNDEF], node, null);
      return this.draw(v.k === 'promise' ? v.v : v);
    } catch (e) {
      if (e instanceof Thrown && e.crash) return [{ t: 'crash', ...e.crash, by: f.name }];
      if (e instanceof Thrown) return [{ t: 'el', name: 'ErrorBoundary', sig: 'thrown', kids: [] }];
      throw e;
    } finally { this.frames.pop(); }
  }
  mount(v, node) { if (!this.initial) (this.drawn ||= []).push(...this.draw(v)); else this.mounted = true; return node; }
  // Which state this is: the call that makes it, and the hooks of the app it was reached through, from the component
  // down. Two components with one hook have a state each.
  hooks(node) { return this.stack.slice(this.frames[this.frames.length - 1]?.from ?? 0).filter((n) => n !== node && /^use[A-Z]/.test(called(n).split('.').pop())); }
  place(node) { return [...this.hooks(node), node].map((n) => spot(n)).join('>'); }
  stateSlot(key, name, init) {
    let s = this.states.get(key);
    if (!s) { s = { state: true, key: `state ${key}`, name, init, v: null }; this.states.set(key, s); }
    return s;
  }
}

const jsxName = (n) => (n.type === 'JSXMemberExpression' ? `${jsxName(n.object)}.${n.property.name}` : n.type === 'JSXNamespacedName' ? `${n.namespace.name}:${n.name.name}` : n.name);

export function bound(p) {
  switch (p?.type) {
    case 'Identifier': return [p.name];
    case 'ObjectPattern': return p.properties.flatMap((x) => bound(x.type === 'RestElement' ? x.argument : x.value));
    case 'ArrayPattern': return p.elements.flatMap((x) => bound(x));
    case 'AssignmentPattern': return bound(p.left);
    case 'RestElement': return bound(p.argument);
    default: return [];
  }
}

// A tree as one string: two states of a screen that give the same string look the same.
// Under `given`, what hangs on a condition in it is settled.
const anyText = (tree) => { for (const n of tree) { const s = n.t === 'text' ? n.s : n.kids ? anyText(n.kids) : ''; if (s.trim()) return s; } return ''; };
export function treeText(tree, given = null) {
  return tree.map((n) => {
    switch (n.t) {
      case 'text': return JSON.stringify(n.s);
      case 'val': return `{${n.id}}`;
      case 'if': return given?.has(n.c.key) ? treeText(given.get(n.c.key) !== !!n.c.neg ? n.a : n.b, given) : `[${n.c.key}${n.c.neg ? '!' : ''}?${treeText(n.a, given)}:${treeText(n.b, given)}]`;
      case 'el': return `<${n.name} ${n.sig}>${treeText(n.kids, given)}</>`;
      case 'crash': return '!crash';
      default: return n.t;
    }
  }).join('');
}
// Do two trees give the same string? Asked at every fork of a screen, so it stops at the first difference.
const sameTree = (a, b) => a.length === b.length && a.every((n, i) => {
  const o = b[i]; if (n === o) return true; if (n.t !== o.t) return false;
  switch (n.t) {
    case 'text': return n.s === o.s;
    case 'val': return n.id === o.id;
    case 'if': return n.c.key === o.c.key && !n.c.neg === !o.c.neg && sameTree(n.a, o.a) && sameTree(n.b, o.b);
    case 'el': return n.name === o.name && n.sig === o.sig && sameTree(n.kids, o.kids);
    default: return true;
  }
});
export const anyNode = (tree, test) => tree.some((n) => test(n) || (n.kids && anyNode(n.kids, test)) || (n.a && (anyNode(n.a, test) || anyNode(n.b, test))));
