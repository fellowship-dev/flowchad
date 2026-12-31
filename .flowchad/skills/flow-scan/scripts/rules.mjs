// rules.mjs — the questions the scan asks of each screen, and what counts as a
// fault. One request at a time is left unanswered, refused or answered with
// nothing; the rest of the app is taken to work.
import { CLIENT, at, spot, visit } from './source.mjs';
import { ERROR, FALSE, HINGE, Machine, Paused, REFUSED, Thrown, TooMuch, UNDEF, anyNode, bool, bound, called, isLit, lit, obj, sym, treeText } from './machine.mjs';
import { REMOTE } from './library.mjs';
import { Reach, deadLinks, findRoutes } from './routes.mjs';

const FUEL = 400_000;
const SORRY = /couldn.?t|could not|can.?not|can.?t|cannot|unable|fail|error|wrong|try again|retry|problem|unavailable|not available|went down|offline|trouble|unexpected|oops|sorry|not found|does not exist|doesn.?t exist|no longer|unreachable|did not|didn.?t|no se pudo|fehler|erreur|reload/i;
const BUSY_NAME = /skeleton|spinner|loader|loading|progress|shimmer|placeholder|pending/i;
const NOTHING = /^(?:0|none|no|never|not(?! (?:loaded|fetched|known)))\b|\bnever$/i; // says there is none; a hint (“PNG up to 5 MB”), an offer or “Not loaded yet” does not
const BUSY_WORD = /^(?:loading|checking|looking|fetching|one moment|please wait|working|preparing|saving|starting|searching)\b|…$|\.\.\.$/i;
const DONE = /\b(?:saved|copied|sent|done|success\w*|added|removed|updated|created|deleted|invited|subscribed|published|thank)/i;
const MAKES = /\b(?:create|add|new|invite|send|pay|buy|order|checkout|post|upload|import|generate|duplicate|clone|subscribe|book|purchase|start|run|launch|request|issue|submit|publish)/i;
const claimsDone = (s) => DONE.test(s) && !SORRY.test(s);
const REPEATS = /\b(?:save|update|edit|toggle|set|delete|remove|revoke|login|log ?in|sign ?in|sign ?out|log ?out|mark|read|select|switch|choose|cancel|archive|close|search|verify|check|validate|preview|refresh|retry|reset|connect|disconnect|rename)\b/i;
// What cannot be taken back once it is pressed.
export const FINAL = /\b(?:delete|destroy|erase|wipe|purge|pay|buy|purchase|check ?out|place order|send|publish|transfer)\b/i;
const FINAL_CALL = /\b(?:delete|destroy|erase|wipe|purge|pay|purchase|buy|publish)\b/i; // the same, from a function's name alone
// A request sent to measure, to keep a connection alive or to fetch early, by the whole of its name or of a part of its
// address: “track” and “trackEvent”, not “addTrack” or “trackTime”.
// Never one that changes or removes a thing (PUT, PATCH, DELETE). What this sets aside is counted as a doubt.
const ASIDE = /^(?:(?:send|post|report|log) )?(?:track|analytics|telemetry|heartbeat|ping|beacon|web ?vitals)(?: (?:event|page|view|click)\w*)*$|^log (?:event|error)$|^(?:prefetch|preload|warm ?up)\b/i;
const measures = (q) => !/^(?:PUT|PATCH|DELETE)$/.test(q.verb || '') && [...(q.url || '').split(/[/?#]/), ...[q.what || '', ...q.stack.map((n) => called(n))].map((s) => s.replace(/\(\)$/, '').split('.').pop())].some((s) => ASIDE.test(split(s)));

const GRANTED = 'an answer the screen takes for granted, so something has to load it first';
const HINGES = 'a failure the screen tells of only on a condition, and the scan could not work out when that holds';
const HANDED = 'a failure passed on to code that is not in this repository, or that the scan could not find; the person may be told there';
const STORED = 'a failure kept in the store for screens to read; the scan does not follow the store to what they draw';
const SENT = 'a link to a page the app does not have, which its settings may send on to another; the scan could not work out whether they do';
const LOST = 'a request the scan met once and could not reach again to make it fail';
const UNTOLD = 'a failed write this app shows nowhere: either it tells of none, or it does so in one place the scan did not find';
const CENTRAL = "the app's own query client was not found, and it may report every failure";
const ALIKE = 'a failure that leaves the screen as an answer that is not the expected one does, and that screen has no word of failure the scan knows, and none of success';
const UNLED = 'a request the scan did not follow from a screen to its failure';
export const TOO_LARGE = /too large to work through/; // every doubt about size says this
// How much a look at a doubt is worth: first what was tried and could not be settled, last what was never tried.
export const worth = (why) => (why === UNLED ? 9 : [UNTOLD, HINGES, ALIKE, HANDED, STORED, LOST, CENTRAL].indexOf(why) + 1 || 8);

const GAP = '⋯'; // a value nobody can know, told apart from the dots an app writes itself
const words = (tree, may = false, out = []) => { // what can be read, one line for each element
  let line = ''; const flush = () => { const s = line.replace(/\s+/g, ' ').trim(); if (s.replace(/[⋯…\s.,:·()%/-]/g, '').length > 1) out.push({ s, may }); line = ''; };
  for (const n of tree) {
    if (n.t === 'text') line += n.s;
    else if (n.t === 'val') line += GAP;
    else if (n.t === 'if') { flush(); words(n.a, true, out); words(n.b, true, out); } else if (n.t === 'el') {
      if (/^(?:b|strong|em|i|span|code|a|small|time)$/.test(n.name) && n.kids.every((k) => k.t === 'text' || k.t === 'val')) { if (line && !/\s$/.test(line)) line += ' '; line += n.kids.map((k) => (k.t === 'text' ? k.s : GAP)).join(''); continue; }
      flush();
      if (!n.host) for (const p of ['title', 'heading', 'message', 'label', 'description', 'text', 'emptyMessage', 'value']) { const v = n.props?.get(p); if (v?.k === 'lit' && typeof v.v === 'string') out.push({ s: v.v, may }); }
      words(n.kids, may, out);
    }
  }
  flush();
  return out;
};
const nodes = (tree, test, out = []) => { for (const n of tree) { if (n.t === 'el' && test(n)) out.push(n); if (n.kids) nodes(n.kids, test, out); if (n.a) { nodes(n.a, test, out); nodes(n.b, test, out); } } return out; };
const sure = (tree, test) => tree.some((n) => test(n) || (n.kids && sure(n.kids, test)));
const WAITS = /\b(?:busy|loading|pending|saving|sending|submitting|processing|waiting|working|running|creating|adding|deleting|removing|updating|uploading|downloading|importing|exporting|publishing|connecting|disconnecting|refreshing|syncing|generating|fetching|searching|signing|logging|joining|leaving|inviting|copying|moving|renaming|archiving|restoring|cancell?ing|paying|checking|verifying|testing|starting|stopping|installing|posting|in (?:flight|progress))\b/i; // the name of a state that is on while something is under way
const busyNode = (n) => n.t === 'el' && (BUSY_NAME.test(n.name) || isLit(n.props?.get('aria-busy') ?? FALSE, true) || n.props?.get('aria-busy')?.v === 'true' || /animate-(?:spin|pulse)|skeleton|spinner|loading/i.test(classes(n)));
const classes = (n) => { const c = n.props?.get('className') ?? n.props?.get('class'); return c?.k === 'lit' ? String(c.v) : ''; };
const leaves = (v) => (v.k === 'cond' ? [...leaves(v.a), ...leaves(v.b)] : [v]);
// A screen without the values on it: its elements and its own words.
const bones = (tree) => tree.map((n) => (n.t === 'text' ? JSON.stringify(n.s) : n.t === 'el' ? `<${n.name}>${bones(n.kids)}</>` : n.t === 'if' ? `[${bones(n.a)}|${bones(n.b)}]` : n.t)).join('');
// What a value is made like, whatever it holds: an error's text put where the answer goes looks the same, and
// `{ kind: 'error', message }` beside `{ kind: 'done' }` does not.
const shape = (m, v) => (v.k === 'obj' ? [...v.props].map(([n, x]) => { const y = m.readSlot(x); return `${n}${y?.k === 'lit' ? `=${JSON.stringify(y.v)}` : ''}`; }).sort().join() : v.parts ? 'text' : 'value');
// A value that came with a refusal and says nothing of it.
const mute = (v) => v.k === 'sym' && !v.parts && REFUSED.test(v.id) && !HINGE.test(v.id);
// The words around such a value, when it is all a text holds: `Cup ${r.name}` reads the same whichever way it went.
const frame = (v) => (v.k === 'sym' && v.parts?.every((x) => x.k === 'lit' || mute(x)) ? wordsOf(v) : null);
const wordsOf = (v) => v.parts?.filter((x) => x.k === 'lit').map((x) => x.v).join('\u0000');
// The words and elements that are surely on a screen, or with `all` those that may be; and is the error itself on it?
const marks = (tree, all = false) => tree.flatMap((n) => (n.t === 'text' ? (/\p{L}/u.test(n.s) ? [n.s.trim()] : []) : n.t === 'el' ? [`<${n.name}>`, ...marks(n.kids, all)] : n.t === 'if' && all ? [...marks(n.a, all), ...marks(n.b, all)] : []));
const tellsError = (n) => (n.t === 'val' && (n.err || HINGE.test(n.id))) || (n.t === 'el' && [...(n.props?.values() ?? [])].some((v) => v?.k === 'sym' && (v.err || HINGE.test(v.id))));
// `role="alert"` with something in it interrupts the person to say so. One whose words are all looked up is taken to tell of the
// failure, unless their name says that it worked; words that stand in the source are read like any others on the screen.
const readable = (k) => k.t === 'text' && /\p{L}/u.test(k.s);
const alerts = (n) => n.t === 'el' && isLit(n.props?.get('role') ?? UNDEF, 'alert') && anyNode(n.kids, (k) => k.t === 'val' || readable(k));
const looksUp = (n) => alerts(n) && sure(n.kids, (k) => k.t === 'val') && !anyNode(n.kids, readable) && !claimsDone(split(treeText(n.kids)));
// The same, each with the conditions on the failure that lead to it.
const ways = (v, when = []) => { if (v.k !== 'cond') return [[v, when]]; const on = (side) => (HINGE.test(v.c.key) ? [...when, [v.c.key, side !== !!v.c.neg]] : when); return [...ways(v.a, on(true)), ...ways(v.b, on(false))]; };

// Told of every failure, of none, or of some (a condition on the failure decides, and nobody can say how)?
// `keys`: the conditions on the failure; `test`: is a person told, when they are settled this way?
function told(keys, test) {
  keys = [...new Set(keys)]; if (keys.length > 8) return 'some'; let yes = 0; const all = 2 ** keys.length;
  for (let i = 0; i < all; i++) if (test(new Map(keys.map((k, n) => [k, !!(i >> n & 1)])))) yes++;
  return yes === all ? 'all' : yes ? 'some' : 'none';
}
const fits = (when, given) => when.every(([k, side]) => given.get(k) === side);
const toldOf = (whens) => (whens.some((w) => !w.length) ? 'all' : told(whens.flat().map((w) => w[0]), (given) => whens.some((w) => fits(w, given))));
// Is what is drawn and said after a failure anything else than what it would be if nobody had looked at the failure?
function looked(a, b) {
  const keys = []; for (const e of a.said || []) keys.push(...e.when.map((w) => w[0]));
  anyNode(a.tree, (n) => { if (n.t === 'if' && HINGE.test(n.c.key)) keys.push(n.c.key); return false; });
  const text = (s, given) => treeText(s.tree, given) + (s.said || []).filter((e) => fits(e.when, given)).map((e) => e.text).join('\n');
  // In the other picture there is no failure, so what asks about it is false.
  return told(keys, (given) => text(a, given) !== text(b, new Map([...given].map(([k]) => [k.replaceAll('the error', 'null'), false]))));
}

export class Scan {
  // It stops at `end`. Half of the time is for what screens show, the rest for what happens when a person acts.
  constructor(repo, { start = Date.now(), end = Infinity, say = () => {} } = {}) {
    this.say = say; // how far it is, for a person who waits
    this.end = end; this.half = start + (end - start) / 2; this.went = { looked: 0, pressed: 0, over: false, cut: new Set() };
    this.tried = new Set(); // every place whose request was made to fail, or is named as a doubt
    this.into = new Map(); // calls into a generated client that a request went through, by place
    this.behind = new Set(); this.direct = new Set(); // what a request went through after such a client, and what one without it did
    this.met = new Map(); // where a request is judged -> the places it goes through; they count as followed unless that judgement is a doubt
    this.outside = []; // calls that seem to ask a server through code that is not here
    this.repo = repo; this.m = new Machine(repo); this.findings = new Map(); this.unsure = new Map(); this.seen = { requests: new Set(), handlers: 0, queries: 0, told: 0, toldWrites: 0 };
    this.left = []; this.hands = []; // what failed reads leave behind, and the handlers that read it
  }
  // The one clock. `what` is the work given up when it has run out.
  late(by = this.end, what = null) { if (Date.now() <= by) return false; this.went.over = true; if (what) this.went.cut.add(what); return true; }
  // A place a person can go and look at, and whether the request there changes something.
  doubt(why, node, writes = false) {
    if (TOO_LARGE.test(why) && this.late(this.m.until)) return;
    if (!this.unsure.has(why)) this.unsure.set(why, new Map()); const places = this.unsure.get(why); const id = node ? spot(node) : '?';
    places.set(id, { at: node ? at(node) : '?', writes: writes || !!places.get(id)?.writes });
  }
  unsureOf(why, q) { this.doubt(why, where(q), q.write); }
  mark(q, by = where(q), hand = q?.by) { // `hand`: where the app calls the generated hook that asked
    const id = spot(by); if (!this.met.has(id)) this.met.set(id, new Set());
    for (const n of q ? [...q.stack, q.node, hand] : [by]) if (n?.mod) { this.tried.add(spot(n)); this.met.get(id).add(spot(n)); }
    if (!q) return; const way = [...q.stack, q.node].filter((n) => n?.mod); const to = way.findIndex((n) => n.mod.made);
    if (to > 0 || (to === 0 && hand)) this.into.set(spot(hand || way[to - 1]), { mods: way.filter((n) => n.mod.made).map((n) => n.mod), writes: q.write });
    for (const n of to < 0 ? way : way.slice(to + 1)) if (!n.mod.made) (to < 0 ? this.direct : this.behind).add(spot(n));
  }

  run() {
    const m = this.m; m.until = this.end;
    for (const mod of this.repo.modules.values()) { if (this.late()) break; m.load(mod); }
    this.byHand = m.handlers;
    this.found = findRoutes(this.repo, () => this.late(this.end, 'which screens there are')); this.reach = new Reach(this.repo, m, this.found, () => this.late(this.end, 'which screens lead where'));
    this.global = this.whoTellsAll();
    const roots = (this.all = this.roots());
    this.components = roots.length;
    const drop = (r) => { r.tree = r.handlers = r.effects = r.touched = r.errors = r.drawn = r.turns = r.late = null; }; // a drawn screen is large: one at a time
    const far = new Map(roots.map((r) => [r, this.reach.screens(r.node).length])); roots.sort((a, b) => far.get(b) - far.get(a)); // the most used first, in case time runs out
    m.until = this.half; for (const r of roots) { if (this.late(this.half)) break; this.say(`Reading what is shown: ${this.went.looked} of ${roots.length} components`); this.look(r); this.queriesOf(r); drop(r); this.went.looked++; }
    this.settleQueries(); m.provided = !this.went.over;
    m.until = this.end; for (const r of roots) { if (this.late()) break; this.say(`Reading what buttons do: ${this.went.pressed} of ${roots.length} components`); this.look(r); this.loadsOf(r); this.handlersOf(r); drop(r); this.went.pressed++; }
    this.loose(); this.afterwards();
    this.links(); this.deadStates(); this.oneCause(); this.sites();
    for (const f of this.findings.values()) f.says = (typeof f.says === 'function' ? f.says(f) : f.says).replaceAll(GAP, '…');
    // A write that mostly follows another is housekeeping, not what the person asked for.
    for (const f of this.findings.values()) if (f.kind === 'quiet' && f.after && f.mains.size * 2 < f.acts.size) Object.assign(f, { harm: 2, final: false });
    for (const f of this.findings.values()) if (f.after) f.says += f.acts.size > 1 ? ` It runs after ${f.acts.size} different actions, ${f.after} among them.` : ` It runs after ${f.after}.`;
    return this;
  }
  // Places in the code that ask a server, and how many of them a screen or a handler led to. Those of a server or a
  // script are only counted, unless a screen led there.
  // A failure kept in the store counts as followed: the scan followed it there.
  sites() {
    // Counted once each: a call and what it is called on start at the same place, and a call into a generated client
    // stands for all that lies behind it, so hand-written files go first.
    const { rpc } = this.m; const counted = new Set(); const stoodFor = new Set();
    const mods = [...this.repo.modules.values()]; mods.sort((a, b) => !!a.made - !!b.made);
    this.asks = { all: 0, led: 0, off: 0 }; const open = new Set([...this.unsure].filter(([why]) => why !== STORED).flatMap(([, places]) => [...places.keys()])); const led = new Set(); for (const [by, ids] of this.met) if (!open.has(by)) for (const id of ids) led.add(id);
    for (const mod of mods) { if (mod.made && stoodFor.has(mod)) continue; const off = this.repo.offScreen(mod); visit(mod.ast.program, (n, up) => {
      const id = spot(n); if (counted.has(id) || (mod.made && !this.tried.has(id)) || (this.behind.has(id) && !this.direct.has(id))) return true;
      const into = this.into.get(id) || this.madeCall(n); if (into) for (const m of into.mods) stoodFor.add(m); const ask = into || asking(n) || (rpc.has(id) || this.m.service(n) ? { writes: true } : null);
      if (!ask) { if (/CallExpression$/.test(n.type) && this.m.outside.has(id) && !off && !this.tried.has(id) && REMOTE.test(called(n).split('.').pop()) && (up.type === 'AwaitExpression' || /^(?:then|catch|finally)$/.test(up.property?.name) || /\..*\.(?:delete|remove|update|save|upsert|insert|mutate|submit|invite|revoke|publish|archive)(?:[A-Z]\w*)?$/.test(called(n)))) this.outside.push({ call: called(n), at: at(n) }); return true; }
      counted.add(id);
      if (this.tried.has(id)) { this.asks.all++; if (led.has(id)) this.asks.led++; } else if (off) this.asks.off++; else { this.asks.all++; this.doubt(UNLED, n, ask.writes); }
      return true;
    }); }
    this.asks.own = [...this.m.remote].filter((id) => led.has(id) && !counted.has(id)).length; // followed from a screen, and in none of the numbers above
    for (const n of this.m.dropped) this.doubt('a part of a file too large to work through', n);
  }

  // A call into a generated client counts as one place that asks: the address stands there, and not in the caller.
  madeCall(n) {
    const c = n.type === 'CallExpression' && n.mod.env && !n.mod.made ? n.callee : null; const o = c?.type === 'MemberExpression' ? c.object : c;
    const slot = o?.type === 'Identifier' ? this.m.slot(o.name, n.mod.env) : null; if (!slot?.from) return null;
    let v = this.m.read(slot, o.name); const name = c === o ? null : c.property.name;
    if (name) v = v.k === 'ns' ? this.m.exported(v.mod, name) : v.k === 'obj' ? v.props.get(name)?.v : v.cls ? { node: v.node.body.body.find((x) => x.key?.name === name) } : null;
    if (!v?.node?.mod?.made) return null; const text = v.node.mod.text.slice(v.node.start, v.node.end);
    return CLIENT.test(text) ? { mods: [v.node.mod], writes: /\bmethod\s*:\s*['"`](?:post|put|patch|delete)|\.(?:post|put|patch|delete)\s*[<(]|useMutation/i.test(text) } : null;
  }

  // ---------- running something, and putting everything back ----------

  ask(fn, { mode = null, initial = false, assume = new Map(), contexts = [], fuel = FUEL } = {}) {
    const m = this.m; const r = { log: [], writes: new Map() };
    Object.assign(m, { maker: null, mode, initial, fuel, fresh: null, seeds: [], spy: null, reads: null, assume: new Map(assume), log: [], stack: [], frames: [], contexts: contexts.slice(), depth: 0, active: new Map(), handlers: [], effects: [], touched: [], drawn: [], journals: [], naming: undefined, ended: new Set() });
    m.failed.v = false; m.hit.v = false; m.open();
    try { r.value = fn(m); } catch (e) {
      if (e instanceof Thrown) r.thrown = e; else if (e instanceof Paused) r.paused = true; else if (e instanceof TooMuch || e instanceof RangeError) r.tooMuch = true; else { r.tooMuch = true; this.doubt(`the scan itself failed there (${String(e.message).slice(0, 80)})`, this.now); } // one odd file must not end the scan
    }
    while (m.journals.length > 1) m.journals.pop();
    r.log = m.log; r.handlers = m.handlers; r.effects = m.effects; r.touched = m.touched; r.reads = m.reads || new Set(); r.hit = m.hit.v; r.failed = m.failed.v; r.ended = m.ended;
    if (m.journals.length) r.writes = m.close();
    return r;
  }

  whoTellsAll() {
    const m = this.m; const out = { query: 'none', boundary: false, rejection: false };
    const slot = (o, n) => (o?.k === 'obj' ? o.props.get(n)?.v : undefined);
    for (const c of m.clients) {
      const on = slot(slot(c, 'queryCache'), 'onError');
      if (on?.k === 'fn') { const r = this.ask((x) => x.callValue(on, [ERROR, obj({ meta: UNDEF, options: obj(), state: obj({ data: UNDEF }, { open: true, id: 'state' }) }, { open: true, id: 'query' })], on.node, null)); const t = toldOf(r.log.filter((e) => /^(?:tell|state|go)$/.test(e.type)).map((e) => e.when)); if (t !== 'none' && out.query !== 'all') out.query = t; }
      const t = slot(slot(slot(c, 'defaultOptions'), 'queries'), 'throwOnError'); if (t && !isLit(t, false)) out.boundary = true;
    }
    for (const mod of this.repo.modules.values()) if (/unhandledrejection/.test(mod.text) && !/Sentry|posthog/i.test(mod.file)) out.rejection = true;
    return out;
  }

  // ---------- the pieces that draw ----------

  // The functions that every place of this app that draws a component writes out for it: drawn alone, it has them too, so
  // `if (onSend) { onSend(x); return; }` is no fork. None for a component that is used in any other way than as a tag:
  // who draws it then, and with what, is not to be seen.
  alwaysGiven() {
    const uses = new Map(); const loose = new Set(); const names = new Set(); const files = new Set(); const { modules } = this.repo;
    const mark = (v) => { if (v?.k === 'fn') loose.add(v.node); else if (v?.k === 'ns') whole(v.mod); };
    const whole = (mod) => { if (files.has(mod)) return; files.add(mod); this.m.load(mod); for (const n of ['default', ...mod.out.keys()]) mark(this.m.exported(mod, n)); mod.stars.forEach(whole); }; // all a file exports, its own or another's
    const tops = (mod) => mod.env?.vars || new Map(); const means = (mod, name) => { const s = tops(mod).get(name); return s && (s.from ? this.m.read(s, name) : s.v); };
    for (const x of this.found.routes) if (x.node === x.mod?.ast.program || x.refs.includes(x.mod?.ast.program)) whole(x.mod); // a page that is one by where its file stands
    for (const mod of modules.values()) visit(mod.ast.program, (n, up) => {
      if (n.type === 'JSXOpeningElement') {
        if (n.name.type === 'JSXMemberExpression') { names.add(n.name.property.name); return true; }
        const { k, node: f } = (/^[A-Z]/.test(n.name.name || '') && means(mod, n.name.name)) || {}; if (k !== 'fn') return true;
        const here = new Set(n.attributes.filter((a) => a.type === 'JSXAttribute' && /^on[A-Z]/.test(a.name.name) && /^(?:ArrowFunction|Function)Expression$/.test(a.value?.expression?.type)).map((a) => a.name.name)); const was = uses.get(f);
        uses.set(f, was ? new Set([...was].filter((x) => here.has(x))) : here);
      } else if (n.type === 'ImportExpression' || (n.type === 'CallExpression' && n.callee.type === 'Import')) { const from = this.repo.resolve(mod, (n.source || n.arguments[0])?.value || ''); if (from) whole(from); } else if (/^(?:Import|Export)\w*Specifier$/.test(n.type)) {
        return false; // under another name it is still the same function
      } else if (n.type === 'MemberExpression' && !n.computed && /^[A-Z]/.test(n.property.name || '')) names.add(n.property.name); else if (n.type === 'Identifier' && /^[A-Z]/.test(n.name) && !(up?.id === n || up?.type === 'ExportDefaultDeclaration' || /^TS(?:TypeQuery|TypeReference|QualifiedName)$/.test(up?.type) || (/MemberExpression$/.test(up?.type) && !up.computed) || (up?.type === 'ObjectProperty' && up.key === n && !up.shorthand && !up.computed))) mark(means(mod, n.name));
      return true;
    });
    return (f, label) => Object.fromEntries(loose.has(f.node) || names.has(label) ? [] : [...uses.get(f.node) || []].map((n) => [n, sym(`props of ${label}.${n}`, { t: true })]));
  }

  roots() {
    const out = []; const done = new Set(); const always = this.alwaysGiven();
    for (const mod of this.repo.modules.values()) for (const [name, s] of mod.env?.vars || []) {
      const f = s.v; if (s.from || f?.k !== 'fn' || f.lazy || done.has(f.node) || f.node.mod !== mod) continue;
      const label = f.node.id?.name || f.name || (name === '*default*' ? mod.file.split('/').pop().replace(/\.\w+$/, '') : name);
      if (!/^[A-Z]/.test(name === '*default*' ? 'D' : name) || !draws(f)) continue;
      done.add(f.node);
      out.push({ name: label, node: f.node, f, draw: (m) => m.drawComponent(f, obj(always(f, label), { open: true, id: `props of ${label}` }), f.node) });
    }
    const n = new Map();
    for (const r of this.m.roots) { // effects that draw by hand
      const name = spot(r.node); if (n.has(name)) continue; n.set(name, 1);
      out.push({ name: null, node: r.node, effect: true, draw: (m) => { m.assume = new Map(r.assume); m.drawn = []; m.callValue(r.fn, [], r.node, null); return m.drawn; } });
    }
    return out;
  }
  look(r) {
    this.now = r.node; r.asked = this.m.asked = new Set(); const got = this.ask((m) => r.draw(m)); this.m.asked = null; // the mutations whose error the screen asks after
    r.tooMuch = got.tooMuch; r.tree = got.value || []; r.handlers = got.handlers; r.effects = got.effects; r.touched = got.touched;
    if (got.tooMuch) this.doubt('a component too large to work through', r.node);
  }

  // ---------- queries: what the screen shows in each state ----------

  queriesOf(r) {
    r.told = new Set(); r.lies = [];
    const own = new Map(); for (const t of r.touched || []) if (t.frames.length <= 1 || r.effect) own.set(t.key, t);
    for (const [key, t] of own) {
      this.seen.queries++;
      const flag = (n) => (t.options.k === 'obj' ? t.options.props.get(n)?.v : undefined);
      if (flag('enabled') && isLit(flag('enabled'), false)) continue;
      const inside = this.inside(t); const hand = t.node.mod?.made ? byHand(t.stack) : null; this.mark(null, t.node); for (const q of inside.asked) this.mark(q, t.node, hand);
      if (this.global.query === 'all' || this.global.boundary || (flag('throwOnError') && !isLit(flag('throwOnError'), false)) || isLit(flag('suspense') ?? UNDEF, true)) { r.told.add(key); continue; }
      const swallowed = this.swallows(t, inside);
      const asked = new Set(); const quiet = !r.tooMuch && !r.effects.some((e) => e.frames.length <= 1);
      const show = (how, keep) => {
        if (how === 'full' && quiet) return { tree: r.tree, said: [], text: treeText(r.tree) }; // as it was first drawn
        this.m.asked = how === 'error' ? asked : null; this.m.queries.set(key, how); this.m.swallowed = swallowed?.value;
        const got = this.ask((m) => { const tree = r.draw(m); const fx = m.effects.filter((e) => e.frames.length <= 1); const n = m.log.length; for (const e of fx) { try { m.callValue(e.fn, [], e.node, null); } catch (x) { if (!(x instanceof Thrown || x instanceof Paused)) throw x; } } return { tree, said: m.log.slice(n).filter((e) => /^(?:tell|go|state|dom)$/.test(e.type)).map((e) => ({ when: e.when, text: `${e.type} ${e.key ?? e.slot?.key ?? e.node?.start} ${e.val ? m.ser(e.val) : ''}` })) }; });
        this.m.queries.delete(key); this.m.asked = null; keep?.(got.handlers);
        const s = { tree: got.value?.tree || [], said: got.value?.said || [] }; return got.tooMuch ? null : { ...s, text: treeText(s.tree) + s.said.map((e) => e.text).join('\n') };
      };
      let held = []; const seen = show; const s = { error: seen(swallowed ? 'swallowed' : 'error', (h) => { held = h; }), unseen: null, pending: show('pending'), none: show('none'), full: show('full') };
      if (!swallowed) s.unseen = s.error && !asked.has(key) ? s.error : show('unseen');
      if (!s.error || !s.pending || !s.none || !s.full || (!swallowed && !s.unseen)) { this.doubt('a component too large to work through', t.node); continue; }
      const heard = swallowed ? 'none' : looked(s.error, s.unseen);
      if (heard === 'all') { r.told.add(key); this.seen.told++; continue; }
      if (heard === 'some' || this.global.query === 'some') { this.doubt(HINGES, t.node); continue; }
      const verdict = judge(s, key);
      if (verdict.kind === 'told') { r.told.add(key); this.seen.told++; continue; }
      if (verdict.kind === 'before') { this.doubt(GRANTED, t.node); continue; }
      const over = this.fills(r, { id: `answer of ${key}`, ...this.askedBy(t), asks: flag('enabled') && !isLit(flag('enabled'), undefined) ? flag('enabled') : null, run: (how) => this.m.queries.set(key, how === 'fail' ? (swallowed ? 'swallowed' : 'error') : how), done: () => this.m.queries.delete(key) });
      if (over) { this.addFill(over, thing(t, this.m), r, { node: callIn(t, r), asks: t.node, key: `${r.name}|${key}` }); continue; }
      if (verdict.kind === 'same') continue;
      r.lies.push({ key, t, verdict, swallowed, r, act: this.finalAct(held, r) });
    }
  }
  // What a query's own function asks for.
  inside(t) {
    const fn = t.options.k === 'obj' ? t.options.props.get('queryFn')?.v : undefined;
    const call = (mode) => { this.m.inner = true; try { return this.ask((m) => m.later(false, () => m.callValue(fn, [sym('query', { t: true })], fn.node, null)), { mode }); } finally { this.m.inner = false; } };
    return { call, asked: fn?.k === 'fn' ? call(null).log.filter((e) => e.type === 'request') : [] };
  }
  // A query whose own function turns a failure into an answer.
  swallows(t, { call, asked: [req] }) {
    if (!req) return null;
    const got = call({ key: req.key, how: 'fail' });
    if (!got.hit || got.value?.k !== 'promise' || got.value.s !== 'ok') return null;
    const v = got.value.v; const c = got.log.find((e) => e.type === 'catch');
    if (leaves(v).some((x) => x.k === 'sym') || got.log.some((e) => e.failed && (e.type === 'request' || e.type === 'unknown'))) return null;
    if (v.k === 'obj' && [...v.props.keys()].some((k) => /error|ok|status|success|fail|message|reason/i.test(k))) return null;
    return { value: v, node: c?.node };
  }
  settleQueries() {
    const told = new Map(); // query -> the screens where something does say it failed
    for (const l of this.all) for (const k of l.told || []) { if (!told.has(k)) told.set(k, []); told.get(k).push(...this.reach.screens(l.node)); }
    for (const l of this.all) for (const x of l.lies || []) {
      if (this.late()) return;
      if (this.all.some((o) => o !== l && o.node.mod && (o.lies || []).some((y) => y.key === x.key && y.verdict.kind === x.verdict.kind) && this.reach.leads(l.node, o.node))) continue; // said where it is drawn
      const screens = this.reach.screens(l.node); const where = new Set(told.get(x.key) || []);
      if (screens.length && screens.every((s) => where.has(s))) { this.doubt('another part of the same screen does report this request', x.t.node); continue; }
      this.addQuery(x, screens);
    }
  }
  // Something that cannot be taken back, which can still be pressed while this is missing.
  finalAct(handlers, r) {
    for (const h of [...handlers].sort((a, b) => first(a) - first(b))) {
      if (!(h.node.mod === r.node.mod && h.node.start >= r.node.start && h.node.end <= r.node.end) || !/click|press|submit|action/i.test(h.attr) || !FINAL.test(split(labelOf(h)))) continue;
      const got = this.ask((m) => { try { m.callValue(h.fn, [sym('event', { t: true })], h.node, null); } catch (e) { if (!(e instanceof Thrown || e instanceof Paused)) throw e; } }, { assume: h.assume, contexts: h.contexts });
      if (got.log.some((e) => e.type === 'request' && e.write)) return labelOf(h);
    }
    return null;
  }

  // ---------- a form filled from an answer that never came, saved over the real thing ----------

  // Where a query's own function asks, when it can be worked out.
  askedBy(t) {
    const key = t.options.k === 'obj' ? t.options.props.get('queryKey')?.v : null;
    const names = [...t.stack.map((n) => called(n)), ...(key?.k === 'arr' ? key.items.slice(0, 2).map((x) => (x.k === 'lit' ? String(x.v) : '')) : [])];
    const [q] = this.inside(t).asked; return { path: q?.path || null, names: q ? [...names, ...q.stack.map((n) => called(n)), q.of || q.what] : names };
  }
  // The screen is opened twice, once with the answer and once with the failure. Does a form start from the
  // answer, start from nothing after the failure, and send that nothing to the same place?
  fills(r, read) {
    if (r.effect || !anyNode(r.tree || [], (n) => n.t === 'el' && FIELD.test(n.name))) return null;
    const open = (how) => {
      const got = this.ask((m) => {
        m.fresh = new Set(); read.run(how, m); const quietly = (fn) => { try { return fn(); } catch (e) { if (!(e instanceof Thrown || e instanceof Paused)) throw e; return null; } };
        r.draw(m); if (read.act) quietly(() => read.act(m)); for (const e of m.effects.slice()) quietly(() => m.callValue(e.fn, [], e.node, null));
        m.mode = null; m.handlers = []; m.assume = new Map(); const tree = r.draw(m); const sent = [];
        for (const h of m.handlers.slice()) {
          if (!/submit|click|press|action|save|blur/i.test(h.attr) || (h.disabled || []).some((d) => m.truth(d) === true)) continue;
          const from = m.log.length; const was = m.assume; m.open(); m.seeds = []; m.assume = new Map(h.assume);
          quietly(() => m.callValue(h.fn, [sym('event', { t: true })], h.node, null));
          for (const q of m.log.slice(from)) if (q.type === 'request' && q.write) sent.push({ h, q, seeds: m.seeds });
          m.close(); m.assume = was;
        }
        return { tree, sent };
      }, { initial: true, fuel: FUEL * 2 });
      read.done?.(); return got.tooMuch || !got.value ? null : got.value;
    };
    const good = open('full'); if (!good?.sent.length) return null;
    const about = (v) => ids(v).filter((x) => x.includes(read.id)); const fields = nodes(good.tree, (n) => FIELD.test(n.name) && filled(n).some((v) => about(v).length));
    let bad;
    for (const { h, q, seeds } of good.sent) {
      const body = about(q.data); if (!body.length || !same(read, q) || /\b(?:create|add|new|duplicate|clone|copy)\b/i.test(split(labelOf(h)))) continue;
      const within = (a, b) => a === b || a.startsWith(b) || b.startsWith(a);
      const field = fields.find((n) => filled(n).some((v) => about(v).some((x) => body.some((y) => within(x, y))))); const seeded = seeds.some((v) => about(v).length);
      if (!field && !seeded) continue;
      bad ??= open('fail'); if (!bad) return null;
      const twin = bad.sent.find((x) => x.h.node === h.node && x.h.attr === h.attr && x.q.node === q.node); if (!twin || about(twin.q.data).length || !same(read, twin.q)) continue;
      if (read.asks && this.ask((m) => m.truth(read.asks), { assume: twin.h.assume }).value === false) continue; // a new thing, not one that could not be read
      const blank = field && nodes(bad.tree, (n) => n.node === field.node && n.name === field.name)[0];
      if (field && (!blank || filled(blank).some((v) => !bare(v)))) continue;
      if (!field && !anyNode(bad.tree, (n) => n.t === 'el' && FIELD.test(n.name))) continue;
      if (!field && !twin.seeds.some((v) => bare(v) || (v.k === 'obj' && [...v.props.values()].some((p) => p.v && typeof p.v === 'object' && bare(p.v))))) continue;
      const shown = blank && filled(blank)[0]; return { field: field && fieldName(field, good.tree), says: shown?.k === 'lit' && typeof shown.v === 'string' && shown.v.trim() ? shown.v : null, save: labelOf(h), node: h.node, q };
    }
    return null;
  }
  addFill(x, what, r, more) {
    const f = x.field ? `“${x.field}”` : 'nothing but defaults in its fields'; const save = x.save ? `“${x.save}”` : 'saving';
    this.add({ rule: 8, kind: 'over', harm: 5, final: true, act: x.save, says: `If ${what} cannot be loaded, the form opens with ${f}${x.field || x.says ? ' ' : ''}${x.says ? `set to “${x.says}”` : x.field ? 'empty' : ''}, as if nothing had been saved before, and ${save} then writes that over the real thing.`, component: r?.name || null, screens: this.reach.screens(r?.node || more.node), sure: 'high', note: `it is saved at ${at(x.q.stack.find((n) => n.mod === more.node.mod && n !== x.node) || x.node)}`, ...more, key: `over ${more.key}` });
  }

  // What a failed read leaves in a page's own state, met again by whatever reads that state next.
  afterwards() {
    for (const l of this.left) {
      if (this.late()) return;
      const f = this.findings.get(l.key); if (!f) continue;
      const hands = this.hands.filter((x) => l.slots.some((s) => x.reads.has(s.slot))).slice(0, 12); let said = null;
      for (const { h, reads } of hands) {
        const go = (side) => this.ask((m) => {
          for (const s of l.slots) if (reads.has(s.slot)) m.write(s.slot, s[side]);
          m.spy = []; m.assume = new Map(h.assume); try { m.callValue(h.fn, [sym('event', { t: true })], h.node, null); } catch (e) { if (!(e instanceof Thrown || e instanceof Paused)) throw e; }
          const calls = m.spy; m.spy = null; return { calls, forms: side === 'bad' ? (() => { const out = []; for (const c of calls) for (const fn of functionsIn(c.args)) { const n = m.log.length; m.open(); try { m.callValue(fn, [sym('what was typed', { t: true })], c.node, null); } catch (e) { if (!(e instanceof Thrown || e instanceof Paused)) throw e; } m.close(); const w = m.log.slice(n).find((e) => e.type === 'request' && e.write); if (w) out.push({ call: c, q: w }); } return out; })() : [] };
        });
        const good = go('good'); const bad = go('bad'); if (good.tooMuch || bad.tooMuch || !good.value || !bad.value) continue;
        // A form put together by a helper of the page's own: its fields and what saves them, given in one call.
        for (const { call, q } of bad.value.forms) {
          if (!same(l.read, q)) continue; const then = good.value.calls.filter((c) => c.node === call.node);
          const field = then.flatMap((c) => fieldsIn(c.args)).find((x) => ids(x.value).some((i) => i.includes(l.read.id))); const now = field && fieldsIn(call.args).find((x) => x.at === field.at && bare(x.value)); if (!now) continue;
          const title = call.args.find((a) => a.k === 'lit' && typeof a.v === 'string')?.v; const save = call.args.filter((a) => a.k === 'lit' && typeof a.v === 'string').map((a) => a.v).find((s) => s !== title);
          this.findings.delete(l.key);
          this.add({ ...f, key: `over ${l.key}`, rule: 8, kind: 'over', harm: 5, final: true, after: null, sure: 'high', act: save, note: `it is saved at ${at(q.stack.find((n) => n.mod === f.node.mod) || q.node)}`, says: `If ${f.what || 'this'} cannot be loaded, ${title ? `“${title}”` : 'the form'} opens with ${field.name ? `“${field.name}”` : 'its field'} empty, as if there were none, and ${save ? `“${save}”` : 'saving'} then writes over the real one.` });
          said = null; break;
        }
        if (!this.findings.has(l.key)) break;
        const lines = (v) => new Set(v.calls.flatMap((c) => c.args.flatMap((a) => textsIn(a)))); const was = lines(good.value);
        said ||= [...lines(bad.value)].find((s) => !was.has(s) && /\s/.test(s.trim()) && EMPTY.test(s) && !SORRY.test(s));
      }
      if (said && this.findings.has(l.key)) Object.assign(f, { lie: said, harm: Math.max(f.harm, 4), rule: 2 });
    }
  }

  // When an app never shows a failed write anywhere, it is likelier that the scan missed where it does.
  oneCause() {
    const quiet = [...this.findings].filter(([, f]) => f.kind === 'quiet' && f.rule === 1 && f.harm >= 4); const has = (n) => this.m.clients.some((c) => c.props.get(n)?.v?.k === 'obj'); const made = (re) => [...this.repo.modules.values()].some((x) => re.test(x.text));
    const central = this.repo.deps.has('@tanstack/react-query') && (!this.m.clients.length || (!has('queryCache') && made(/new QueryCache\(/)) || (!has('mutationCache') && made(/new MutationCache\(/)));
    if (quiet.length > 3 && !this.seen.toldWrites) for (const [k, f] of quiet) { this.findings.delete(k); this.met.delete(spot(f.asks)); this.doubt(UNTOLD, f.node, true); }
    if (central) for (const [k, f] of this.findings) if (/^(?:none|other|gone|blank|beside|quiet)$/.test(f.kind) && f.library) { this.findings.delete(k); this.met.delete(spot(f.asks)); this.doubt(CENTRAL, f.node, f.kind === 'quiet'); }
  }

  addQuery({ key, t, verdict: v, swallowed, r, act = null, turn = null }, screens) {
    const q = (s) => `“${s}”`; const library = t.options !== UNDEF; const name = thing(t, this.m); const again = polls(t.options, this.m); const still = act ? ` “${act}” can still be pressed without it.` : '';
    const S = (what, v) => ({
      crash: [5, `If ${what} cannot be loaded, this part of the page breaks: the code reads ${v.name ? `“${v.name}” of` : ''} an answer that never came.`, 1],
      stuck: [4, `If ${what} cannot be loaded, the screen keeps ${v.says ? `saying ${q(v.says)}` : 'showing that it is loading'}${again ? ' while it keeps asking' : turn ? '' : ', for good'}. Nothing says it failed.`, 1],
      none: [4, `If ${what} cannot be loaded, the screen says ${q(v.says)}, as if that were the truth.`, 2],
      other: [3, `If ${what} cannot be loaded, the screen shows ${q(v.says)} as if it were the answer.`, 2],
      gone: [3, `If ${what} cannot be loaded, ${v.lost && v.kept ? `${q(v.lost)} is shown without its value, the list is not on the screen, and nothing says why` : `${v.lost ? q(v.lost) : 'the list'} is simply not on the screen, the same as when there is nothing in it`}.`, 1],
      blank: [1, `If ${what} cannot be loaded, ${v.lost && v.kept ? `${q(v.lost)} is shown without its value` : `${v.lost ? `the part with ${q(v.lost)}` : 'a part of the page'} is missing`} and nothing says why.`, 1],
      flash: [1, `While ${what} is still loading, the screen already says ${q(v.says)}.`, 2],
    })[v.kind];
    const says = (f) => S(list(f.things, 'or'), f.things.length > 1 ? { ...v, lost: undefined } : v)[1] + (v.early ? ' It also says so while it is still loading.' : '') + still;
    const [harm, , rule] = S(name, v); const beside = !!act && v.kind === 'blank'; // missing beside something final: never only “apart”
    this.add({ rule, kind: beside ? 'beside' : v.kind, harm: beside ? 3 : harm, final: !!act && v.kind !== 'flash', act, library, things: [name], says, node: t.frames[0] && !r.effect ? callIn(t, r) : t.node, also: swallowed?.node ? `the failure is turned into an answer at ${at(swallowed.node)}` : turn && `it is asked for after ${press(turn).replace(/^./, (c) => c.toLowerCase())}`, component: r.name, usedAt: at(callIn(t, r).mod === r.node.mod ? callIn(t, r) : r.node), screens, sure: v.sure ? 'high' : 'medium', key: `${spot(r.node)}|${v.kind}|${v.says || ''}`, asks: t.node });
  }

  // ---------- requests made when a screen opens ----------

  loadsOf(r) {
    if (r.effect || !r.effects) return;
    for (const e of r.effects.filter((x) => x.frames.length <= 1)) {
      let turn = null; const turned = (m) => { for (const [slot, v] of turn?.writes || []) m.write(slot, v); }; // what a press set, where the request waits for one
      const start = (mode, then, initial = true, given = null) => this.ask((m) => {
        turned(m); const tree = then ? r.draw(m) : null; void tree; const mine = then ? m.effects.find((x) => spot(x.node) === spot(e.node)) || e : e;
        m.log.length = 0; let out; try { const p = m.callValue(mine.fn, [], e.node, null); out = p; } catch (x) { if (!(x instanceof Thrown || x instanceof Paused)) throw x; }
        const more = [...m.mutations.values()].filter((s) => s.v === 'error'); const n = m.log.length; m.mode = null; m.assume = new Map(given);
        const after = then ? r.draw(m) : []; m.log.length = n;
        return { after, out, more };
      }, { mode, initial, assume: given || undefined });
      const first = start(null); const asked = unique(first.log.filter((x) => x.type === 'request'));
      for (const q of asked) {
        if (this.late()) return; this.seen.requests.add(spot(where(q))); this.mark(q);
        turn = null; const runs = {}; let big = false; let from = []; // where a store still as it starts keeps the request back (nobody signed in yet), it is taken as the request found it
        let met = start({ key: q.key, how: 'fail' }, true); if (!met.hit && !met.tooMuch) { if (start({ key: q.key, how: 'fail' }, true, 'own', q.given).hit) from = ['own', q.given]; else if (!q.write) for (const t of this.turns(r)) { turn = t; const g = start({ key: q.key, how: 'fail' }, true); if (g.hit) { met = g; break; } turn = null; } }
        for (const [n, mode] of [['error', 'fail'], ['pending', 'pause'], ['none', 'none'], ['full', 'full']]) { const g = n === 'error' && !from.length ? met : start({ key: q.key, how: mode }, true, ...from); if (g.tooMuch || !g.value) { big = true; break; } runs[n] = g; }
        if (big) { this.unsureOf('a component too large to work through', q); continue; }
        runs.error = this.together({ key: q.key, how: 'fail' }, (x) => start(x, true, ...from), q, runs.full, runs.error); if (runs.error.tooMuch || !runs.error.value) { this.unsureOf('a component too large to work through', q); continue; }
        if (this.lost(runs.error, q)) continue;
        const heard = this.heard(runs.error, runs.full, r);
        if (heard.told) { this.seen.told++; continue; }
        if (heard.part || heard.unsure) { this.unsureOf(heard.part ? HINGES : heard.alike ? ALIKE : heard.stored ? STORED : HANDED, q); continue; }
        const s = Object.fromEntries(Object.entries(runs).map(([n, g]) => [n, { tree: g.value.after, text: treeText(g.value.after) }]));
        if (/^(?:PUT|PATCH|DELETE)$/.test(q.verb)) { // it changes a thing (a POST may only ask): silent when the screen is as it is after it went well, and draws nothing that only success sets
          const draws = (slot) => { const g = this.ask((m) => { m.write(slot, sym('set by success')); return treeText(r.draw(m)); }); return g.tooMuch || g.value !== s.full.text; };
          const [good, bad] = ['full', 'fail'].map((how) => start({ key: q.key, how }, true, false).writes); // once there is something to save
          if (!q.aside && s.error.text === s.full.text && ![...good].some(([slot, v]) => slot.state && this.m.ser(v) !== this.m.ser(bad.get(slot) ?? slot.init ?? UNDEF) && draws(slot))) this.addPress({ node: e.node, fn: e.fn, attr: 'effect' }, r, q, 'fail', runs.error, runs.full, null, heard);
          continue;
        }
        const over = this.fills(r, { id: answerOf(q), path: q.path, names: q.stack.map((n) => called(n)), run: (how, m) => { turned(m); m.mode = { key: q.key, how, mark: true }; } });
        if (over) { this.addFill(over, thing({ node: where(q), options: UNDEF, url: q.url || q.path, what: q.of || q.what }, this.m), r, { node: where(q), asks: where(q), key: spot(where(q)) }); continue; }
        const v = judge(s, spot(q.node));
        if (v.kind === 'before') this.unsureOf(GRANTED, q);
        if (v.kind === 'same' || v.kind === 'before' || v.kind === 'told' || v.kind === 'flash') continue;
        this.addQuery({ key: spot(where(q)), t: { node: where(q), frames: [], options: UNDEF, url: q.url || q.path, what: q.of || q.what }, verdict: v, r, turn: turn?.h }, this.reach.screens(r.node));
      }
    }
  }

  // The presses of a screen that has just opened, each with what it sets: a panel that loads its list once it is opened
  // asks nothing before that. One press is tried, never one after another; none that also leaves, writes a store that other
  // screens share, or says itself that something is wrong.
  turns(r) {
    if (r.turns) return r.turns; const out = r.turns = []; const seen = new Set();
    this.ask((m) => {
      const off = nodes(r.draw(m), (n) => n.name === 'fieldset' && m.truth(n.props.get('disabled') ?? FALSE) === true);
      for (const h of m.handlers.slice().sort((a, b) => first(a) - first(b))) {
        if (out.length > 11) return; if (!PRESSED.test(h.attr) || (h.disabled || []).some((d) => m.truth(d) === true) || off.some((f) => anyNode(f.kids, (n) => n === h.el))) continue;
        const from = m.log.length; const was = m.assume; m.assume = new Map(h.assume); m.open();
        try { m.callValue(h.fn, [sym('event', { t: true })], h.node, null); } catch (e) { if (!(e instanceof Thrown || e instanceof Paused)) throw e; }
        const all = [...m.close()].filter(([slot]) => slot.state); m.assume = was;
        if (all.some(([slot, v]) => slot.shared || (v.k === 'lit' && typeof v.v === 'string' && SORRY.test(v.v))) || m.log.slice(from).some((e) => e.type === 'go' || (e.type === 'tell' && (/error|fail/i.test(e.name) || (e.args || []).some((a) => SORRY.test(m.ser(a))))))) continue;
        const writes = new Map(all.filter(([slot, v]) => m.ser(v) !== m.ser(slot.init ?? UNDEF)));
        const id = [...writes].map(([slot, v]) => `${slot.key}=${m.ser(v)}`).join(); if (writes.size && !seen.has(id)) { seen.add(id); out.push({ h, writes }); }
      }
    }, { initial: true });
    return out;
  }

  // ---------- requests made by a person ----------

  handlersOf(r) {
    const done = new Set(); const todo = [...r.handlers || []].sort((a, b) => first(a) - first(b)).map((h) => [h, r, 0]);
    while (todo.length) {
      const [h, on, deep] = todo.shift(); const id = `${h.node.mod.file}:${h.node.start}:${h.attr}:${h.fn.node ? spot(h.fn.node) + (h.fn.with || '') : h.fn.name}`; if (done.has(id)) continue; done.add(id);
      const more = this.press(h, on) || []; if (deep > 1 || !more.length) continue;
      // The press opened something with buttons of its own: a dialog the app draws there and then, or one of a library.
      const open = { ...on, effect: true, draw: (m) => { const under = on.draw(m); m.drawn = []; const a = m.assume; m.assume = new Map(h.assume); try { m.callValue(h.fn, [sym('event', { t: true })], h.node, null); } catch (e) { if (!(e instanceof Thrown || e instanceof Paused)) throw e; } m.assume = a; return [...under, ...m.drawn]; } };
      for (const x of more) todo.push([x, x.el?.t ? open : on, deep + 1]);
    }
  }
  // Handlers hung on elements by hand, and those that appear once another was used.
  loose() {
    const done = new Set(); const todo = this.byHand.map((h) => [h, 0]);
    while (todo.length && !this.late()) {
      const [h, deep] = todo.shift(); const id = h.fn.node ? spot(h.fn.node) + (h.fn.with || '') : spot(h.node); if (done.has(id)) continue; done.add(id);
      const more = this.press(h, null) || []; if (deep < 4) for (const x of more) if (!x.el?.t) todo.push([x, deep + 1]);
    }
  }

  lost(run, q) { if (!run.hit) this.unsureOf(LOST, q); return !run.hit; }

  press(h, r) {
    this.seen.handlers++; this.now = h.node;
    const event = sym('event', { t: true });
    const call = (mode, more, listen) => this.ask((m) => { if (listen) m.reads = new Set(); let out; try { out = m.callValue(h.fn, [event], h.node, null); } catch (e) { if (!(e instanceof Thrown || e instanceof Paused)) throw e; out = { threw: e, paused: e instanceof Paused }; } return { out, more: more?.(m) }; }, { mode, assume: h.assume, contexts: h.contexts });
    const good = call(null, null, true); if (!r || r.effect) this.hands.push({ h, reads: good.reads });
    if (good.tooMuch) { this.doubt('a handler too large to work through', h.node); return good.handlers; }
    const asked = unique(good.log.filter((x) => x.type === 'request')); const names = named(asked, h); for (const e of good.log) if (e.type === 'mutate') this.mark(null, e.slot.node);
    for (const [i, q] of asked.entries()) {
      if (i > 13 && !q.write && this.tried.has(spot(where(q)))) continue; // a long chain of reads that other presses share: each is tried once at least
      q.round = roundAgain(q, asked);
      if (this.late()) break; this.seen.requests.add(spot(where(q))); this.mark(q);
      if (q.aside) { this.unsureOf('a request sent on the way out (keepalive) or put in the query cache by hand, so its failure was not judged', q); continue; }
      if (measures(q)) { this.unsureOf('a request that by its name only measures or keeps alive (track, ping, analytics), so its failure was not judged', q); continue; }
      let noticed = false; for (const how of q.http ? ['fail', 'http'] : ['fail']) {
        const mode = { key: q.key, how, seen: (m) => { mode.during = now(m); } };
        const bad = this.together(mode, (x) => call(x, (m) => [...m.mutations.values()].filter((s) => s.v === 'error')), q, good);
        if (bad.tooMuch) { this.unsureOf('a handler too large to work through', q); break; }
        if (this.lost(bad, q)) continue;
        // What a read answered is thrown away where it is sent (a token that comes as a cookie), so an error in it stops nothing: the write after it is sent all the same, and judged by itself.
        if (how === 'http' && !q.write && thrownAway(q.node) && this.passedBy(bad, q)) { this.doubt('a read before a write, whose answer the code does not look at', q.node); continue; }
        const fine = call({ key: q.key, how: 'full', mark: true }); if (fine.tooMuch) { this.unsureOf('a handler too large to work through', q); break; }
        const heard = this.heard(bad, fine, r, h, q);
        const stuck = this.stays(mode.during, bad, fine, r, h, q, heard.told); // told or not, a screen left busy is stuck
        if (heard.told && heard.cut) continue; // judged where it is met first
        if (heard.told) { noticed = heard.says; this.seen.told++; if (q.write) this.seen.toldWrites++; if (!stuck) continue; }
        if (heard.part || (heard.unsure && !stuck)) { this.unsureOf(heard.part ? HINGES : heard.alike ? ALIKE : heard.stored ? STORED : HANDED, q); continue; }
        this.addPress(h, r, q, how, bad, fine, stuck, { ...heard, noticed, moved: this.waiting(mode.during, bad, fine, h) || this.replaced(bad, fine, h, q), several: asked.length > 1, own: names.get(q), ...(how === 'fail' && q.http && this.served(call, h, r, q, fine)) });
        break;
      }
      if (r && q.theirs !== true && q.what !== 'chat' && q === asked.find((x) => x.write)) this.twice(h, r, q);
    }
    return good.handlers;
  }

  // Is a write that will be judged surely sent after this read, with nothing told, kept in a state, gone to or handed to the parent in between?
  passedBy(run, q) {
    const rest = run.log.slice(run.log.findIndex((e) => e.type === 'request' && e.key === q.key) + 1);
    const at = rest.findIndex((e) => e.type === 'request' && e.write && !e.may && !e.aside && !measures(e) && [...e.given.keys()].every((k) => q.given.has(k)));
    return at >= 0 && !rest.slice(0, at).some((e) => /^(?:tell|state|go|dom|cache|parent)$/.test(e.type) || (e.type === 'unknown' && !/\bdocument\.cookie\b/.test(e.name))); // whatever is called there may tell; reading the token from its cookie does not
  }

  // A lost connection goes untold or leaves the screen busy. Does a server's error do the same? A fetch wrapper may tell
  // on !ok and throw, and a flag is often put back once there is any answer.
  served(call, h, r, q, fine) {
    const mode = { key: q.key, how: 'http', seen: (m) => { mode.during = now(m); } };
    const bad = call(mode, (m) => [...m.mutations.values()].filter((s) => s.v === 'error'));
    if (bad.tooMuch || !bad.hit) return {};
    const heard = this.heard(bad, fine, r, h, q, q.refusal); const shown = heard.part || heard.unsure ? 'perhaps' : heard.told; // whether they are is not known: then nothing is claimed of them
    return { shown, frees: !this.stays(mode.during, bad, fine, r, h, q, true) };
  }
  // Does the screen draw the error a mutation keeps: always, on a condition, never, or too large to say (null)? No press
  // changes the answer, and drawing is the dear part, so each screen is asked once.
  drawsError(r, slot) { return this.failing(r, slot).drawn; }
  failing(r, slot) {
    r.errors ||= new Map(); if (r.errors.has(slot)) return r.errors.get(slot); const { m } = this; const out = { drawn: 'none', before: null, starts: null }; r.errors.set(slot, out);
    if (r.asked && !r.tooMuch && !r.asked.has(slot)) { // not while it is drawn: perhaps by an effect that waits for the whole mutation, or for nothing
      if (!r.late) { m.asked = r.late = new Set(); for (const e of r.effects || []) if (e.deps) m.ser(e.deps); else r.late.all = true; m.asked = null; }
      if (!r.late.all && !r.late.has(slot)) return out;
    }
    const show = (v) => { const was = slot.v; slot.v = v; const g = this.ask(() => ({ tree: r.draw(m), waits: m.effects.map((e) => [spot(e.node), this.waits(e)]) })); slot.v = was; return g.tooMuch ? null : g.value || { tree: [], waits: [] }; };
    const [x, y] = [show('error'), show('unseen')]; out.drawn = x && y ? looked(x, y) : null; if (!x || !y) return out;
    out.before = new Set(y.waits.map(([, w]) => w)); out.starts = new Set(x.waits.filter(([, w]) => !w || !out.before.has(w)).map(([at]) => at));
    // A chat also tells by its last message, still a question when nothing is on its way: what hangs on the messages then, and not while it waits, may be that.
    if (slot.chat && out.drawn !== 'all') { const z = show('pending'); const hang = (t) => { const all = new Set(); anyNode(t, (n) => { if (n.t === 'if' && n.c.key.includes(slot.chat)) for (const [side, k] of [['a', n.a], ['b', n.b]]) { const text = treeText(k); if (text.trim()) all.add(`${n.c.key} ${side} ${text}`); } return false; }); return all; }; const known = z && hang(z.tree); if (!z || [...hang(x.tree)].some((w) => !known.has(w))) out.drawn = null; }
    return out;
  }
  // What an effect waits for, as it is now. Nothing for one that runs each time.
  waits(e) { return e.deps ? `${spot(e.node)} ${this.m.ser(e.deps)}` : ''; }
  // What the effects do that a failure starts, and those that a success does (what they wait for is another value then).
  // They come after the press like a callback of its own, and `heard` judges them so: what the same effect does without a
  // failure too is no news. Null when it is too large to say.
  started(r, slot) {
    const f = this.failing(r, slot); if (f.started !== undefined) return f.started; if (!f.before) return (f.started = f.drawn === null ? null : { bad: [], good: [] }); if (!f.starts.size) return (f.started = { bad: [], good: [] }); const { m } = this;
    const run = (v) => { const was = slot.v; slot.v = v;
      const g = this.ask(() => { r.draw(m); m.log.length = 0; for (const e of m.effects.slice()) { const w = this.waits(e); if (w && f.before.has(w) && (v === 'error' || !f.starts.has(spot(e.node)))) continue; const had = m.assume; m.assume = new Map(e.assume); m.later(v === 'error', () => m.callValue(e.fn, [], e.node, null)); m.assume = had; } });
      slot.v = was; return g.tooMuch ? null : g.log; };
    const bad = run('error'); const good = bad && run('success'); if (!good) return (f.started = null);
    // An effect that runs each time and may set a state sets the same one after a success: it has nothing to do with the failure.
    const same = (e) => `${spot(e.node)} ${m.ser(e.val)}`; const may = (e) => e.type === 'state' && e.may && e.node; const known = new Set(good.filter(may).map(same));
    return (f.started = { bad: bad.filter((e) => !may(e) || !known.has(same(e))), good });
  }
  // A call of a client that gives its error back, and then another one that is sent only because the first failed: a note of
  // the error, something put back, or the same tried another way. No name tells which. So both fail: whoever looks at the
  // second answer tells the person then. Where the second answer is kept, it is another way to the first, and stays a doubt; a list read again is no way to save.
  together(mode, run, q, good, bad = run(mode)) {
    if (!q.chain) return bad;
    const sent = new Set(good.log.filter((e) => e.type === 'request').map((e) => e.key)); const also = new Set();
    for (let n = 0; n < 3 && !bad.tooMuch; n++) { // the second may be followed by a third
      const after = bad.log.slice(bad.log.findIndex((e) => e.type === 'request' && e.key === q.key) + 1); const more = after.filter((e) => e.type === 'request' && e.chain && !sent.has(e.key) && !also.has(e.key));
      if (!more.length || more.some((o) => (o.write || !q.write) && after.some((e) => e.type === 'state' && ids(e.val).some((x) => x.includes(`answer@${spot(o.node)}`))))) break;
      for (const e of more) also.add(e.key); bad = run({ ...mode, also });
    }
    return bad;
  }

  // Was the person told? Only what happens after the failure, and not when all is well, can tell them.
  // `proven`: only what surely says something of the error counts, for a refusal that comes as a value beside others.
  heard(bad, good, r, h = null, q = null, proven = false) {
    const m = this.m; const ok = new Set(); const sometimes = new Set(); const states = new Map(); const always = new Map(); // by slot: every value a run that worked can leave there, and those it leaves whichever way it goes
    const id = (e) => `${e.type} ${e.node ? spot(e.node) : ''}`;
    for (const e of good.log) { if (e.may) sometimes.add(id(e)); else ok.add(id(e)); if (e.slot && e.val) { if (!states.has(e.slot)) { states.set(e.slot, new Map()); always.set(e.slot, new Set()); } const all = leaves(e.val); for (const v of all) if (!e.may || v.k === 'lit') states.get(e.slot).set(m.ser(v), v); if (!e.may && all.length === 1) always.get(e.slot).add(m.ser(all[0])); } if (e.type === 'dom' && !e.may) ok.add(`${e.key} ${m.ser(e.val)}`); }
    const fresh = (e) => !ok.has(id(e)) && !(e.may && !e.when.length && sometimes.has(id(e)));
    let unsure = false; let alike = false; const out = { told: false, part: false, unsure: false, done: null, reverts: false }; const tells = [];
    const before = new Map();
    let asked = !q; let wrote = false; for (const e of bad.log) {
      if (q && !asked && e.type === 'request' && e.write && !e.aside && !measures(e) && e.key !== q.key) wrote = true; // “Saved” is true when the write went well and only what is read after it did not
      if (q && e.type === 'request' && e.key === q.key) asked = true; // what was said before it was about something else
      if (asked && !(wrote && !q.write) && e.type === 'tell' && ok.has(id(e))) { const s = [e.name, ...(e.args || []).map((a) => m.ser(a, 1))].join(' '); if (DONE.test(s) && !/\.error|fail/i.test(e.name)) out.done = e; }
      if (e.type === 'state' && !e.failed) before.set(e.slot, e.val);
      if (!e.failed || (proven && e.unproven)) continue; const n = tells.length;
      switch (e.type) {
        case 'tell': case 'go': if (fresh(e) && !(proven && e.type === 'tell' && !/\.error|fail/i.test(e.name) && e.args?.length && e.args.every(mute))) tells.push(e.when); break;
        case 'boundary': tells.push(e.when); break;
        case 'cut': if (q?.round) { tells.push(e.when); out.cut = true; } break; // what comes of the first round is said there
        case 'state': {
          if (this.unread(e.slot)) { out.kept = e.slot.name; break; }
          const other = states.get(e.slot) || new Map(); const sure = always.get(e.slot); const init = m.ser(e.slot.init ?? UNDEF); const was = h?.assume?.get(`=${e.slot.key}`);
          for (const [v, when] of ways(e.val, e.when)) { const s = m.ser(v); if (/the error body/.test(s) && !/the error body(?:\.|\[)/.test(s) && other.size) { const kept = [...other.values()].some((x) => shape(m, x) === shape(m, v)) ? 'answer' : this.kept(e.slot, v, [...other.values()], r, h); if (kept === 'answer') out.bad = true; if (kept === 'unsure') alike = true; if (kept !== 'own') continue; } if (v.err && isLit(v, undefined)) continue; if (v.k === 'arr' && !v.items.length) continue; /* an empty list tells nobody */ const says = other.has(s) && !sure.has(s) && s !== init && s !== e.slot.key && !(was !== undefined && s === JSON.stringify(was)) ? this.apart(e.slot, v, [...other].filter(([k]) => k !== s).map(([, x]) => x), r, h) : null; if (says === 'unsure') { alike = true; continue; } if (says !== 'sorry' && (s === init || s === e.slot.key || other.has(s) || (was !== undefined && s === JSON.stringify(was)))) { if (s === e.slot.key && before.has(e.slot)) out.reverts = true; continue; } if (proven && !this.speaks(e.slot, v, [...other.values()], r, h)) continue; tells.push(when); }
          break;
        }
        case 'dom': if (!/\.(?:disabled|ariaBusy|dataset\.\w+|value)$/.test(e.key) && !ok.has(`${e.key} ${m.ser(e.val)}`) && fresh(e)) tells.push(...ways(e.val, e.when).filter(([v], i, all) => all.length < 2 || !isLit(v, '')).map((x) => x[1])); break;
        case 'cache': out.reverts = true; break;
        case 'catch': if (h && ok.has(id(e))) unsure = true; break; // the run in which all is well ends in the same `catch`: something else in it could not be worked out, and there is nothing to compare with
        case 'unknown': case 'request': if (e.handed || (fresh(e) && !e.also)) { unsure = true; if (e.stored) out.stored = true; } break;
        default:
      }
      if (tells.length > n && !(e.val && (/\.hidden$/.test(e.key) || leaves(e.val).every((v) => isLit(v, false) || isLit(v, null))))) out.says = true; // not when it only shows or hides a part of the page
    }
    if (q && !q.write) { const all = new Set(good.log.filter((e) => e.type === 'request').map((e) => e.key)); const from = bad.log.findIndex((e) => e.type === 'request' && e.key === q.key); const rest = bad.log.slice(from + 1);
      const others = rest.filter((e) => e.type === 'request' && !e.aside && !measures(e) && !all.has(e.key)); const kept = rest.filter((e) => e.type === 'state' && others.some((o) => ids(e.val).some((x) => x.includes(`answer@${spot(o.node)}`))));
      if (kept.length ? kept.some((e) => states.has(e.slot)) : others.some((e) => !e.write)) unsure = true; } // it failed, and something else is asked that is not asked when all is well: another way to the same answer, unless what is kept of it belongs somewhere else
    if (q?.theirs) unsure = true; // what a package's hook gives back keeps its failures in that hook, and a client made with a function that may tell keeps them there: both may well show them
    const given = new Set(h?.assume?.keys()); const sum = toldOf(tells.map((w) => w.filter(([k]) => !given.has(k)))); if (sum === 'all') { out.told = true; return out; } out.part = sum === 'some';
    const slots = bad.value?.more || []; // a mutation keeps its error: does the screen draw it, or an effect that waits for it tell?
    if (r && !r.effect && slots.length && !bad.started) {
      const all = slots.map((s) => this.started(r, s)); bad.started = true;
      if (all.includes(null)) unsure = true;
      else if (all.some((x) => x.bad.length)) {
        for (const e of all.flatMap((x) => x.bad)) if (e.type === 'state' && !e.may && !e.when.length) bad.writes.set(e.slot, e.val); // it may free what the press left busy
        return this.heard({ ...bad, log: [...bad.log, ...all.flatMap((x) => x.bad)] }, { ...good, log: [...good.log, ...all.flatMap((x) => x.good)] }, r, h, q, proven);
      }
    }
    for (const s of slots) if (r && !r.effect) {
      const drawn = this.drawsError(r, s);
      if (drawn === null) unsure = true; else if (drawn === 'all') { out.told = out.says = true; return out; } else if (drawn === 'some') out.part = true;
    } else unsure = true;
    const end = bad.value?.out; const rejects = end?.threw || (end?.k === 'promise' && end.s === 'fail');
    if (h && rejects && !(h.native || h.host)) unsure = true; // given to a package's component, which may show it
    if (h && rejects && this.global.rejection) unsure = true;
    if (h && h.attr === 'action') unsure = true;
    out.alike = alike && !out.done && !out.bad; // a fault the same press shows plainly is reported, not left as this doubt
    out.unsure = unsure || out.alike; out.rejects = !!rejects;
    return out;
  }

  // A value the failure leaves, that a run that worked leaves on some of its paths only (an answer that is not the
  // expected one ends where a lost connection does). Its screen is drawn, beside the one before the press and the one
  // each other path of that run gives. 'sorry': it adds a line that says something went wrong and none that says it
  // worked, or an alert whose words are looked up where none of the others has one, so the person is told. 'unsure': it adds lines of neither kind, or of both, so the scan cannot tell.
  // So is a state whose part of the page is not in the drawn screen. null: the screen is that of a run that worked, or it only says
  // it worked, or there is no screen to draw; the value tells nobody, as when every path leaves it.
  apart(slot, v, rest, r, h) {
    if (!r || r.effect || !slot.state || !/^(?:lit|obj|arr)$/.test(v.k)) return null;
    const was = h?.assume?.get(`=${slot.key}`);
    const show = (x) => this.with(slot, x, r); const mine = show(v); const others = [was !== undefined ? lit(was) : slot.init ?? UNDEF, ...rest].map(show);
    if (!mine || others.some((o) => !o) || !mine.read) return 'unsure'; // too large to draw, or the part that holds this state is not in it: a dialog or a tab that is not open there
    if (others.some((o) => o.text === mine.text)) return null;
    if (mine.alert && !others.some((o) => o.alerts)) return 'sorry';
    const known = new Set(others.flatMap((o) => o.said)); const added = mine.said.filter((w) => !known.has(w));
    const sorry = added.some((w) => SORRY.test(w)); const done = added.some(claimsDone);
    return sorry && !done ? 'sorry' : done && !sorry ? null : 'unsure';
  }

  // Does the screen say something of the refusal once this is in the state? A word of the client's own, the error itself or
  // a list of errors does. Anything else that came with the refusal (its id, the cup as it was, the whole answer) is drawn: it does when
  // the error is on the screen then, or words that no answer that went well puts there.
  speaks(slot, v, answers, r, h) {
    const itself = (x) => (x.k === 'lit' ? typeof x.v === 'string' || x.v === true : x.k === 'arr' ? x.items.length > 0 && x.items.every(itself) : x.k === 'sym' && !mute(x) && (frame(x) === null || !answers.some((a) => wordsOf(a) === frame(x))));
    const own = itself(v); if (!r || r.effect || !slot.state || v.k === 'arr') return own; // how long a list is, and so whether it is drawn, is not known
    const was = h?.assume?.get(`=${slot.key}`); const mine = this.with(slot, v, r); if (v.parts) return own; const others = [was !== undefined ? lit(was) : slot.init ?? UNDEF, ...answers].map((x) => this.with(slot, x, r));
    if (!mine?.read || !others.every(Boolean)) return own; // the part that holds it is not drawn here
    return mine.error || mine.marks.some((x) => !others.some((o) => o.maybe.includes(x)));
  }

  // The screen with this in that state: its text, its words, and its bones. Drawing is the dear part, and one screen is
  // asked about the same few values by each of its buttons, so it is drawn once for each. Null when it is too large.
  with(slot, x, r) {
    r.drawn ||= new Map(); const id = `${slot.key}\n${this.m.ser(x)}`; if (r.drawn.has(id)) return r.drawn.get(id);
    const g = this.ask((m) => { m.write(slot, x); m.reads = new Set(); const tree = r.draw(m); return { read: m.reads.has(slot), text: treeText(tree), said: words(tree).map((w) => w.s), bones: bones(tree), marks: marks(tree), maybe: marks(tree, true), error: sure(tree, tellsError), alerts: nodes(tree, alerts).length > 0, alert: sure(tree, looksUp) }; }); const got = g.tooMuch || !g.value ? null : g.value; r.drawn.set(id, got); return got;
  }

  // An error's text kept in something made unlike an answer: does the screen show it as what it is? 'own' when it draws
  // something no answer draws, 'answer' when it is drawn as one, 'hidden' when it is as if nothing had been kept. That is
  // 'unsure' when what is kept goes where the words of this screen do not show it: an effect or another hook, an attribute,
  // a function given to a package that the scan does not draw (`render…` it does), another screen.
  kept(slot, v, answers, r, h) {
    if (!r || r.effect || !slot.state) return 'answer'; const was = h?.assume?.get(`=${slot.key}`);
    const show = (x) => this.with(slot, x, r)?.bones ?? null; const mine = show(v); const before = this.with(slot, was !== undefined ? lit(was) : slot.init ?? UNDEF, r);
    return mine === null ? 'answer' : mine === before?.bones ? (this.with(slot, v, r)?.text !== before.text || this.elsewhere(slot) ? 'unsure' : 'hidden') : answers.some((x) => show(x) === mine) ? 'answer' : 'own';
  }

  elsewhere(slot) {
    const home = slot.node?.mod && around(slot.node.mod.ast.program, slot.node); if (!home) return true; let name = null; let yes = false;
    visit(home, (n) => { if (n.type === 'VariableDeclarator' && n.init === slot.node && n.id.type === 'ArrayPattern') name = n.id.elements[0]?.name; return !name; }); if (!name) return true;
    const within = (n) => visit(n, (x) => { if (x.type === 'Identifier' && x.name === name) yes = true; return !yes; });
    visit(home, (n) => { if (yes) return false; if ((n.type === 'CallExpression' && n !== slot.node && /^use[A-Z]/.test(called(n).split('.').pop()) && !/^use(?:State|Reducer|Ref|Memo|Callback|\w*(?:Query|Queries|Mutation)|SWR\w*|Form\w*)$/.test(called(n).split('.').pop())) || (n.type === 'JSXAttribute' && !/^on[A-Z]|^render|^cell|^header|^children/i.test(n.name.name) && /Function/.test(n.value?.expression?.type)) || (n.type === 'ReturnStatement' && /^use[A-Z]/.test(home.id?.name || ''))) within(n); return !yes; });
    return yes;
  }

  // State nothing reads, when the source shows it plainly: its name is never used again, or it only leaves a hook and
  // every caller of that hook drops it.
  unread(slot) {
    if (slot.unread !== undefined || !slot.node?.mod) return !!slot.unread;
    const program = slot.node.mod.ast.program; const home = around(program, slot.node); slot.unread = false; let from = null; if (!home) return false;
    visit(home, (n, up) => { if (n === slot.node && up.type === 'VariableDeclarator' && up.id.type === 'ArrayPattern') from = up.id; return !from; }); if (!from) return false;
    const name = from.elements[0]?.name; const uses = name ? reads(home, name, from) : []; if (!uses.length) return (slot.unread = true);
    const given = new Map(); const give = (o) => { if (o?.type === 'ObjectExpression') for (const p of o.properties) if (p.value?.name === name && !p.computed) given.set(p.value, p.key.name); };
    visit(home, (n) => { if (n !== home && /Function|Method/.test(n.type)) return false; if (n.type === 'ReturnStatement') give(n.argument); return true; }); give(home.body);
    let hook = home.id?.name; visit(program, (n) => { if (n.type === 'VariableDeclarator' && n.init === home) hook = n.id.name; return true; });
    if (!/^use[A-Z]/.test(hook || '') || !uses.every((n) => given.has(n))) return false;
    const names = new Set(given.values()); if (slot.via && called(slot.via) === hook) return (slot.unread = drops(slot.via.mod.ast.program, slot.via, names)); // this state is of one caller
    let calls = 0; let plain = true;
    for (const mod of this.repo.modules.values()) if (mod.text.includes(hook)) visit(mod.ast.program, (n, up) => {
      if ((n.type === 'ImportSpecifier' && n.imported.name === hook && n.local.name !== hook) || (n.type === 'ExportSpecifier' && n.local.name === hook && n.exported.name !== hook) || (n.type === 'ExportDefaultDeclaration' && (n.declaration === home || n.declaration.name === hook))) plain = false; // it may go by another name
      if (n.type !== 'Identifier' || n.name !== hook || /^(?:Import|Export)|^Function|^VariableDeclarator$/.test(up.type)) return plain;
      calls++; plain &&= up.type === 'CallExpression' && up.callee === n && drops(mod.ast.program, up, names); return plain;
    });
    return (slot.unread = plain && calls > 0);
  }

  // Something set for the wait that the failure leaves set. A success that leaves the page may leave a busy flag set too.
  stays(during, bad, good, r, h, q, told = false) {
    if (!during || bad.log.some((e) => e.type === 'go' && e.failed)) return null; const m = this.m; const gone = good.log.some((e) => e.type === 'go');
    for (const [slot, raw] of during) {
      if (!slot.state && !/\.disabled$/.test(slot.key || '')) continue;
      const v = this.held(slot, raw, h);
      const s = m.ser(v); if (v.k !== 'lit' || s === m.ser(slot.init ?? FALSE) || v.v === null || v.v === false || v.v === '') continue;
      const after = bad.writes.get(slot) && this.held(slot, bad.writes.get(slot), h); if (after && m.ser(after) !== s) { if (!told && ways(after).some(([x, when]) => when.length && m.ser(x) === s)) this.unsureOf(HINGES, q); continue; }
      const fine = good.writes.get(slot) && this.held(slot, good.writes.get(slot), h); const kept = fine && leaves(fine).some((x) => m.ser(x) === s); if (!fine || (kept && !gone)) continue;
      if (!slot.state) return { slot, how: 'dead' };
      if (!r || r.effect) { if (!kept && (r?.effect || slot.name)) return { slot, how: 'state' }; continue; }
      const look = (value) => this.ask((x) => { x.write(slot, value); x.handlers = []; const tree = r.draw(x); const mine = x.handlers.filter((y) => y.node === h.node && y.attr === h.attr); return { text: treeText(tree), tree, off: !mine.length || mine.every((y) => y.disabled?.some((d) => x.truth(d) === true)) }; });
      const a = look(v); const b = look(slot.init ?? UNDEF);
      if (a.tooMuch || b.tooMuch || a.value?.text === b.value?.text) continue;
      const how = a.value?.off && !b.value?.off ? 'dead' : 'state'; const says = words(a.value?.tree || []).find((w) => BUSY_WORD.test(w.s) && !words(b.value?.tree || []).some((y) => y.s === w.s))?.s;
      // It is stuck only if it keeps the screen busy: a spinner, a busy word, something switched off, or a name that says so. (`submitted` may only show what is wrong with a form.)
      const busy = (t) => anyNode(t || [], (n) => busyNode(n) || (n.t === 'el' && isLit(n.props?.get('disabled') ?? FALSE, true)));
      if (how !== 'dead' && !says && (kept || !WAITS.test(split(slot.name || ''))) && !(busy(a.value?.tree) && !busy(b.value?.tree))) continue;
      return { slot, how, says };
    }
    return null;
  }
  // Is a state still what the press made it for the wait, though a run that worked changes it again? Whether that keeps
  // the screen busy or not (`stays`), the page is then not as it was before the press.
  waiting(during, bad, good, h) {
    const ser = (slot, v) => this.m.ser(this.held(slot, v, h));
    return [...during || []].some(([slot, raw]) => {
      if (!slot.state || !bad.writes.get(slot) || !good.writes.get(slot) || this.unread(slot)) return false;
      const v = ser(slot, raw);
      return v !== this.m.ser(this.before(slot, h)) && ser(slot, bad.writes.get(slot)) === v && ser(slot, good.writes.get(slot)) !== v;
    });
  }
  // What a state held at the press.
  before(slot, h) { const was = h.assume?.get(`=${slot.key}`); return was !== undefined ? lit(was) : slot.init ?? UNDEF; }
  // The states a run gives the answer of this read to.
  answered(fine, q) { return [...fine.writes].filter(([s, v]) => v && typeof v === 'object' && (s.state || s.top || /\.value$/.test(s.key || '')) && holds(v, q)); }
  // Does the failure put something else where the answer would go: in a state, or in the store, by a Redux thunk that
  // catches the failure and gives another value back? What the page showed of it before is then gone.
  replaced(bad, fine, h, q) {
    if (this.answered(fine, q).some(([slot]) => { const v = bad.writes.get(slot); return v && typeof v === 'object' && (bare(v) || this.m.ser(v) !== this.m.ser(this.before(slot, h))); })) return true;
    const given = (run) => run.log.filter((e) => e.type === 'fulfilled'); const here = new Set(given(fine).filter((e) => holds(e.val, q)).map((e) => e.key));
    return given(bad).some((e) => here.has(e.key));
  }
  // `setBusy(!busy)`: what a state's own negation comes to, worked out from what the state held at the press.
  // Unless the handler was found under a condition on it, that is the value it starts with.
  held(slot, v, h) {
    if (v?.k !== 'sym' || !v.bool || !slot.state || slot.init?.k !== 'lit') return v;
    const m = this.m; const was = m.assume; m.assume = new Map(h?.assume);
    if (!m.assume.has(slot.key) && !m.assume.has(`=${slot.key}`)) m.assume.set(`=${slot.key}`, slot.init.v);
    const t = m.truth(v); m.assume = was;
    return typeof t === 'boolean' ? bool(t) : v;
  }

  twice(h, r, q) {
    const label = labelOf(h); const name = [label, h.fn.name, q.url, q.what].filter(Boolean).join(' ');
    if (!/^on(?:Click|Submit|Press|click|submit|Select)$/.test(h.attr) || !MAKES.test(split(`${label} ${h.fn.name || ''}`)) || REPEATS.test(split(label)) || /clipboard/.test(name)) return;
    const mode = { key: q.key, how: 'pause', rest: true };
    const got = this.ask((m) => {
      const go = (fn) => { try { const p = m.callValue(fn, [sym('event', { t: true })], h.node, null); return p; } catch (e) { if (!(e instanceof Paused || e instanceof Thrown)) throw e; return null; } };
      go(h.fn); if (!m.hit.v) return 'no';
      if (m.log.some((e) => e.type === 'go')) return 'left';
      m.hit.v = false; m.assume = new Map(h.assume); let fn = h.fn;
      if (r) {
        m.handlers = []; m.assume = new Map(); if (sure(r.draw(m), (n) => n.t === 'el' && /backdrop|overlay/i.test(n.name) && n.props?.has('open'))) return 'off'; // the page is covered while it waits
        const mine = m.handlers.filter((x) => x.node === h.node && x.attr === h.attr);
        const free = mine.filter((x) => (x.disabled || []).every((d) => m.truth(d) === false) && !offNear(x.el, m));
        if (!free.length) return mine.length ? 'off' : 'gone';
        // A submit is also stopped by its own button.
        if (h.attr === 'onSubmit') { const all = nodes(free[0].el.kids, (n) => /button|submit/i.test(n.name) && !/^(?:button|reset)$/.test(n.props?.get('type')?.v)); const hosts = all.filter((n) => n.host); const buttons = hosts.length ? hosts : all;
          if (buttons.length && buttons.every((b) => ['disabled', 'isDisabled', 'loading', 'isLoading', 'pending', 'isPending', 'busy'].some((d) => b.props.get(d) && m.truth(b.props.get(d)) !== false))) return 'off';
          if (!hosts.length || !free[0].host || buttons.every((b) => b.props.has('onClick') && ['aria-busy', 'aria-disabled'].some((d) => b.props.get(d) && m.truth(b.props.get(d)) === true))) return 'unseen'; } // a package's form or button may well switch itself off, and so may one that says it is busy and looks at the press itself
        else if (!free[0].host) return 'unseen';
        fn = free[0].fn; m.assume = free[0].assume;
      } else if (h.el?.k === 'sym' && m.truth(m.prop(h.el.id, 'disabled')) === true) return 'off';
      m.log.length = 0; go(fn);
      return !m.hit.v ? 'guarded' : m.log.some((e) => e.type === 'condition') ? 'condition' : 'again';
    }, { mode, assume: h.assume, contexts: h.contexts });
    if (got.tooMuch) { this.doubt('a handler too large to work through', h.node); return; }
    if (got.value === 'unseen') { this.doubt("a form or button that may stop a second press itself: one from a package, or one that says it is busy", h.node); return; }
    if (got.value === 'condition') { this.doubt("a second send a Redux thunk's condition may stop; the scan takes only one that reads the loading state for a guard", h.node); return; }
    if (got.value !== 'again') return;
    this.add({ rule: 4, kind: 'twice', harm: 3, says: `${press(h, q)} twice before the answer arrives sends it twice: the button stays live while the first is under way.`, node: h.node, component: owner(h.fn.node?.mod ? h.fn.node : h.node) || r.name, screens: this.reach.screens(h.fn.node?.mod ? h.fn.node : h.node), sure: 'medium', key: `twice ${h.fn.node ? spot(h.fn.node) + (h.fn.with || '') : spot(h.node)}`, asks: where(q), usedAt: feature(q, h) });
  }

  addPress(h, r, q, how, bad, fine, stuck, heard) {
    const caught = bad.log.filter((e) => e.type === 'catch' && e.node.mod && !passes(e.node)); const lost = (caught.find((e) => !e.may) || caught[0])?.node; const here = where(q, h); const at0 = lost || here; const far = h.fn.node && !(at0.mod === h.fn.node.mod && at0.start >= h.fn.node.start && at0.end <= h.fn.node.end) && nearest(at0); const inner = far && !/^(?:handle|on) /.test(far) ? far : null; const ended = !!inner && bad.ended.has(nearestFn(at0).node); const onward = !!inner && !!lost && !ended && goesOn(lost); const what = press(h, heard.several ? null : q);
    const net = heard.shown; const also = net === true ? "; the server's own errors are shown" : ''; const lose = net ? ' when the connection fails' : '';
    const own = heard.own ?? nameOf(q, here); const request = own.length > 2 && !what.toLowerCase().includes(`“${own}”`) ? `“${own}”` : ''; const which = heard.several ? request : ''; // which of the requests the press sends
    const fails = (x) => (how === 'http' ? `the server answers ${x ? `${x} ` : ''}with an error` : /clipboard/.test(q.what) ? 'the browser refuses' : `${x || 'the request'} fails`); const server = fails(which); const cut = `the connection fails${which ? ` during ${which}` : ''}`; const quiet = net ? cut : server; // where a server's error is told, or does no harm, only the connection is named
    const label = labelOf(h, q); const final = q.write && !/clipboard/.test(q.what) && (FINAL.test(split(label)) || FINAL.test(split(labelOf(h))) || FINAL_CALL.test(split(inner || h.fn.name || '')));
    const base = { node: lost && q.what !== 'mutation' ? lost : here, component: inner ? owner(at0) : owner(h.fn.node?.mod ? h.fn.node : h.node) || r?.name || frameOf(h), screens: this.reach.screens(h.fn.node?.mod ? h.fn.node : h.node), asks: here, by: at(h.node), usedAt: feature(q, h), main: q.key === r0(bad.log)?.key, final, act: final ? label || inner : null, library: q.what === 'mutation', ...(heard.kept ? { note: `the failure is kept in “${heard.kept}”, and nothing shows that` } : {}) };
    const reads = !q.write; const clip = /clipboard/.test(q.what); const home = homeOf(base.node) || (h.fn.node?.mod ? h.fn.node : base.node);
    if (heard.bad) { this.add({ ...base, rule: 1, kind: 'body', harm: 3, says: `${what}: when ${server}, the error is kept as if it were the answer.`, node: here, sure: 'medium', key: `body ${spot(here)}` }); return; }
    if (stuck) { this.add({ ...base, rule: 3, kind: 'stuck', harm: 5, says: `${what}: if ${heard.frees ? cut : server}, the ${stuck.how === 'dead' ? 'button stays switched off' : 'screen stays busy'}${stuck.says ? ` at “${stuck.says}”` : ''} until ${stuck.slot.node && !stuck.slot.shared ? 'the part of the screen that keeps it so is closed or ' : ''}the page is reloaded${heard.told ? '' : net === true && !heard.frees ? ', and over a lost connection nothing says why' : ', and nothing says why'}${heard.frees ? also : ''}.`, node: here, sure: heard.unsure ? 'medium' : 'high', key: `stuck ${stuck.slot.key}`, note: `${stuck.slot.name || stuck.slot.key} is set before the request and not put back when it fails` }); return; }
    if (heard.done) { this.add({ ...base, rule: 7, kind: 'done', harm: clip ? 3 : 5, says: `${what}: if ${fails(request)}, the screen still says it worked${quoted(heard.done, this.m)}.`, node: [...heard.done.stack, heard.done.node].find((n) => n.mod === here.mod && n !== h.node) || heard.done.node, sure: 'high', key: `done ${at(here)}` }); return; }
    const claim = q.write && this.claims(clip ? bad.log : bad.log.slice(bad.log.findIndex((e) => e.type === 'request' && e.key === q.key)), r); // “Copied!” drawn without waiting for the answer
    if (claim) { this.add({ ...base, rule: 7, kind: 'done', harm: clip ? 3 : 5, says: `${what}: if ${fails(request)}, the screen still says it worked: “${claim}”.`, node: here, sure: 'high', key: `done ${at(here)}` }); return; }
    if (clip) { this.add({ ...base, rule: 7, kind: 'blank', harm: 1, says: `${what}: if the browser refuses to copy, nothing on the screen says so.`, sure: 'high', key: `copy ${at(here)}` }); return; }
    if (lost && explained(lost)) { this.add({ ...base, rule: 7, kind: 'blank', harm: 1, says: `${inner ? `If “${inner}” fails` : `${what}: if ${server}`}, nothing on the screen says so, and the code says that is meant.`, sure: 'high', key: `meant ${at(lost)}` }); return; }
    const noun = inner && reads && inner.match(/^(?:re)?(?:load|fetch|get|read|refresh)\s+(.+)$/)?.[1]; const only = heard.noticed ? ' Only a lost connection is noticed.' : '';
    const cutAt = bad.log.findIndex((e) => e.type === 'request' && e.key === q.key); const saved = reads && h.attr !== 'effect' && bad.log.slice(0, cutAt).some((e) => e.type === 'request' && e.write && !e.may && !e.aside && !measures(e)); // the save went well; what is read after it did not
    const says = (f) => {
      const it = f.things.length > 1 ? list(f.things, 'or') : noun ? `“${noun}”` : f.things[0];
      if (f.lie) return `If ${it || 'this'} cannot be loaded, the page says “${f.lie}”, as if that were the truth.`;
      if (!reads && inner && f.onward) return `“${inner}” goes on when ${net ? 'the connection fails during a request it sends' : 'a request it sends fails'}, and nothing on the screen says so${also}.${only}`;
      if (!reads) return inner ? `“${inner}” can fail without a word${lose}: the person goes on as if it had worked${also}.${only}` : `${what}: if ${quiet}, nothing on the screen says so${also}.${only}`;
      if (inner && !noun && f.things.length && !f.ended) return `“${inner}” goes on without ${list(f.things, 'and')} when ${f.things.length > 1 ? 'they' : 'it'} cannot be loaded${net ? ' over a lost connection' : ''}, and nothing says that anything is missing${also}.${only}`;
      if (saved && !inner) return `${what} can go well while loading ${it || which || 'what it shows'} fails${net ? ' over a lost connection' : ''}${f.moved ? ', and nothing on the screen says so' : ': the page keeps what it had and nothing says so'}${also}.${only}`;
      return inner ? `If ${it || `“${inner}”`} cannot be loaded${net ? ' over a lost connection' : ''}, ${f.moved ? 'nothing on the screen says so' : 'the page keeps what it had, or stays empty, and nothing says so'}${also}.${only}` : `${what}: if ${quiet}, nothing on the screen says so${also}.${only}`;
    };
    const key = `quiet ${spot(home)}${home === h.fn.node ? h.fn.with || '' : ''}`; const seg = last(q.path);
    this.add({ ...base, rule: lost ? 7 : 1, kind: reads ? 'quiet-read' : 'quiet', harm: reads ? 2 : 4, things: seg ? [`“${seg}”`] : [], what: noun ? `“${noun}”` : seg && `“${seg}”`, says, ended, onward, moved: heard.moved, after: inner && h.attr !== 'effect' && `${what[0].toLowerCase()}${what.slice(1)}`, sure: r ? 'high' : 'medium', key });
    if (!reads) return;
    const f = this.findings.get(key); const mine = answerOf(q);
    const slots = this.answered(fine, q).map(([slot, good]) => ({ slot, good, bad: bad.writes.get(slot) ?? slot.init ?? UNDEF })).filter((s) => typeof s.bad === 'object' && bare(s.bad));
    if (!slots.length || f.lie) return;
    if (r && !r.effect) {
      const read = { id: mine, path: q.path, names: q.stack.map((n) => called(n)), run: () => {}, act: null };
      const over = this.fills(r, { ...read, run: (way) => { read.how = way; }, act: (m) => { m.mode = { key: q.key, how: read.how, mark: true }; const a = m.assume; m.assume = new Map(h.assume); m.callValue(h.fn, [sym('event', { t: true })], h.node, null); m.assume = a; } });
      if (over) { this.findings.delete(key); this.addFill(over, noun ? `“${noun}”` : seg ? `“${seg}”` : 'this', r, { node: base.node, asks: here, by: at(h.node), key }); return; }
      const shown = (side) => this.ask((m) => { for (const s of slots) m.write(s.slot, s[side]); return words(r.draw(m)); }); const [a, b] = [shown('bad'), shown('good')]; if (a.tooMuch || b.tooMuch) return;
      const lie = (a.value || []).find((w) => !w.may && EMPTY.test(w.s) && !SORRY.test(w.s) && !/⋯/.test(w.s) && !(b.value || []).some((x) => x.s === w.s && !x.may)); if (lie) Object.assign(f, { lie: lie.s, harm: Math.max(f.harm, 4), rule: 2 });
    } else this.left.push({ key, slots, read: { id: mine, path: q.path, names: q.stack.map((n) => called(n)) } });
  }

  // Words of success that the press put on the screen all the same.
  claims(log, r) {
    if (!r || r.effect) return null; let before;
    for (const e of log.filter((x) => x.type === 'state' && !x.failed && x.val.k === 'lit' && x.val.v && x.slot.state).slice(0, 4)) {
      const draw = (v) => { const g = this.ask((m) => { if (v) m.write(e.slot, v); else m.write(e.slot, e.slot.init ?? UNDEF); return words(r.draw(m)); }); return g.tooMuch || !g.value ? [] : g.value; };
      before = draw(null); const w = draw(e.val).find((x) => !x.may && x.s.length < 40 && DONE.test(x.s) && !before.some((y) => y.s === x.s)); if (w) return w.s;
    }
    return null;
  }

  // ---------- links, and values nothing sets ----------

  links() {
    const late = () => this.late(this.end, 'where its links go'); this.linked = 0; if (late()) return;
    const d = deadLinks(this.repo, this.found, late); this.linked = d.checked;
    for (const l of d.out) if (l.perhaps) this.doubt(SENT, l.node); else this.add({ rule: 6, kind: 'link', harm: 4, says: `This link goes to ${l.path}, and the app has no such page.`, node: l.node, component: null, screens: this.reach.screens(l.node), sure: 'high', key: `link ${spot(l.node)}` });
  }
  deadStates() {
    for (const mod of this.repo.modules.values()) visit(mod.ast.program, (n, up) => {
      if (n.type !== 'VariableDeclarator') return true;
      if (this.late(this.end, 'which values nothing sets')) return false;
      if (n.id.type !== 'ArrayPattern' || n.init?.type !== 'CallExpression' || !/^(?:React\.)?useState$/.test(called(n.init)) || n.id.elements[0]?.type !== 'Identifier') return true;
      void up; this.deadState(mod, n); return true;
    });
  }
  deadState(mod, n) {
    const [v, set] = n.id.elements.map((e) => e?.name); const body = around(mod.ast.program, n); if (!body) return;
    const values = new Set(); let known = true;
    const take = (x) => { while (/^TS|^Paren/.test(x?.type || '')) x = x.expression; if (!x) values.add('undefined'); else if (/^(?:String|Numeric|Boolean)Literal$/.test(x.type)) values.add(JSON.stringify(x.value)); else if (x.type === 'NullLiteral') values.add('null'); else if (x.type === 'ConditionalExpression') { take(x.consequent); take(x.alternate); } else known = false; };
    take(n.init.arguments[0]); const tests = []; let uses = 0;
    if (set) visit(body, (x, up) => { if (x.type === 'Identifier' && x.name === set && x !== n.id.elements[1]) { uses++; if (up.type === 'CallExpression' && up.callee === x) take(up.arguments[0]); else known = false; } return true; });
    if (!known) return;
    visit(body, (x, up) => {
      if (x.type === 'BinaryExpression' && /^[!=]==?$/.test(x.operator)) { const [a, b] = x.left.name === v ? [x.left, x.right] : [x.right, x.left]; if (a.type === 'Identifier' && a.name === v && b.type === 'StringLiteral' && !values.has(JSON.stringify(b.value))) tests.push([x, b.value]); }
      if (x.type === 'SwitchStatement' && x.discriminant.name === v) for (const c of x.cases) if (c.test?.type === 'StringLiteral' && !values.has(JSON.stringify(c.test.value))) tests.push([c, c.test.value]);
      if (values.size === 1 && values.has('false') && x.type === 'Identifier' && x.name === v && x !== n.id.elements[0] && ((up.type === 'LogicalExpression' && up.left === x && up.operator === '&&') || ((up.type === 'ConditionalExpression' || up.type === 'IfStatement') && up.test === x))) tests.push([up, true]);
      return true;
    });
    if (!tests.length) return; const t = tests.find(([x, is]) => this.awaited(body, is === true ? (x.left ?? x.test) : x, !/^!/.test(x.operator || ''))); if (!t) return;
    this.add({ rule: 5, kind: 'never', harm: 2, says: `A part of this screen can never appear: it waits for “${v}” to be ${t[1] === true ? 'on' : `“${t[1]}”`}, and nothing sets it.`, node: t[0], component: null, screens: this.reach.screens(n), sure: 'high', key: `never ${spot(t[0])}`, uses });
  }

  // Is there something drawn that waits for this test to hold (`yes`), or to fail?
  awaited(body, x, yes, seen = new Set()) {
    const up = new Map(); visit(body, (n, by) => { up.set(n, by); return true; }); const inside = (n, re) => { let hit = false; visit(n, (y) => { if (re.test(y.type)) hit = true; return !hit; }); return hit; };
    const blank = (n) => !n || n.type === 'NullLiteral' || n.type === 'BooleanLiteral' || n.name === 'undefined' || n.value === ''; const uses = (name) => [...up.keys()].filter((n) => n.type === 'Identifier' && n.name === name && up.get(n)?.id !== n && !(up.get(n)?.key === n && !up.get(n).shorthand) && !(up.get(n)?.property === n && !up.get(n).computed));
    // Is this value written on the screen, here or under the name it is kept by?
    const shown = (n, met = new Set()) => { for (let c = n, p = up.get(c); p; c = p, p = up.get(c)) { if (/^JSX(?:Element|Fragment)$/.test(p.type)) return true; if (p.type === 'VariableDeclarator' && p.init === c && p.id.name) { if (met.has(p)) return false; met.add(p); return uses(p.id.name).some((u) => shown(u, met)); } if (p.type === 'JSXAttribute') return /^(?:title|label|text|message|placeholder|description|heading|caption|tooltip|content)$/i.test(p.name.name);
      if (p.type === 'AssignmentExpression' && p.right === c && p.left.type === 'Identifier') { if (met.has(p)) return false; met.add(p); return uses(p.left.name).some((u) => shown(u, met)); }
      if (p.type === 'ReturnStatement' || (p.type === 'ArrowFunctionExpression' && p.body === c)) {
        let f = p; while (f && !/Function/.test(f.type)) f = up.get(f); if (!f || met.has(f)) return false; met.add(f); const by = up.get(f);
        if (!by) return inside(body, /^JSX(?:Element|Fragment)$/) && !/^use[A-Z]/.test(f.id?.name || '');
        if (by.type === 'CallExpression') return /^(?:use)?Memo$/i.test(by.callee.name ?? by.callee.property?.name ?? '') && shown(by, met);
        const name = f.type === 'FunctionDeclaration' ? f.id?.name : by.type === 'VariableDeclarator' ? by.id.name : null; return !!name && uses(name).some((u) => up.get(u)?.type === 'CallExpression' && up.get(u).callee === u && shown(up.get(u), met));
      }
      if (!(/^(?:Logical|TS\w+|Parenthesized)Expression$|^TemplateLiteral$|^ArrayExpression$|^JSXExpressionContainer$/.test(p.type) || (p.type === 'BinaryExpression' && p.operator === '+') || (p.type === 'ConditionalExpression' && p.test !== c))) return false; } return false; };
    const draws = (n, whole) => !blank(n) && (inside(n, /^JSX(?:Element|Fragment)$/) || shown(whole));
    const gives = (n) => { let hit = false; visit(n, (y) => { if (/Function/.test(y.type)) return false; if ((y.type === 'ReturnStatement' && y.argument && draws(y.argument, y.argument)) || (y.type === 'AssignmentExpression' && draws(y.right, y.right))) hit = true; return !hit; }); return hit; };
    const ends = (n) => { const last = n?.type === 'BlockStatement' ? n.body.at(-1) : n; return /^(?:Return|Throw)Statement$/.test(last?.type || ''); };
    for (let c = x, p = up.get(c); p; c = p, p = up.get(c)) {
      if (/^(?:TS\w+|Parenthesized)Expression$|^JSXExpressionContainer$/.test(p.type)) continue;
      if (p.type === 'UnaryExpression' && p.operator === '!') { yes = !yes; continue; }
      if (p.type === 'LogicalExpression') { if (p.operator !== (yes ? '&&' : '||')) return false; if (p.left === c && draws(p.right, p)) return true; continue; }
      if (p.type === 'ConditionalExpression') return p.test === c && draws(yes ? p.consequent : p.alternate, p);
      if (p.type === 'IfStatement') { if (p.test !== c) return false; if (yes) return gives(p.consequent); if (p.alternate) return gives(p.alternate); const list = up.get(p)?.body; return ends(p.consequent) && Array.isArray(list) && list.slice(list.indexOf(p) + 1).some(gives); }
      if (p.type === 'SwitchStatement') { const i = p.cases.indexOf(c); return i >= 0 && !(i && !p.cases[i - 1].consequent.length) && c.consequent.some(gives); }
      if (p.type === 'VariableDeclarator') { if (p.init !== c || !p.id.name || seen.has(p)) return false; seen.add(p); return uses(p.id.name).some((u) => this.awaited(body, u, yes, seen)); }
      if (p.type === 'JSXAttribute') return this.handed(up.get(p), p.name.name, yes, seen);
      return false;
    }
    return false;
  }
  // The same, for a test handed to a part: what that part draws by it, or a dialog that is open by it.
  handed(tag, name, yes, seen) {
    if (yes ? /^(?:is|default)?(?:open|opened|show|shown|visible|when)$/i.test(name) : name === 'hidden') return true;
    if (tag.name.type !== 'JSXIdentifier' || !/^[A-Z]/.test(tag.name.name)) return false;
    const [key, id] = (this.reach.refs(tag.name, tag.mod)[0] || '').split(/#(?=[^#]*$)/); const mod = this.repo.modules.get(key); if (!mod) return false; let f = null;
    for (const s of mod.ast.program.body) { const d = s.declaration || s; if ((d.id && d.id.name === id) || (id === '*default*' && s.type === 'ExportDefaultDeclaration')) f = d; else for (const v of d.declarations || []) if (v.id.name === id) f = v.init; }
    const own = /Function/.test(f?.type || '') && f.params[0]?.type === 'ObjectPattern' && f.params[0].properties.find((p) => p.key?.name === name)?.value; const local = own && (own.left || own); if (!local?.name || seen.has(local)) return false; seen.add(local);
    let hit = false; visit(f.body, (n, by) => { if (!hit && n.type === 'Identifier' && n.name === local.name && !(by?.property === n && !by.computed) && !(by?.key === n && !by.shorthand)) hit = this.awaited(f, n, yes, seen); return !hit; }); return hit;
  }

  add(f) {
    const was = this.findings.get(f.key);
    const line = f.node.loc.start.line; const mod = f.node.mod;
    const g = { things: [], ...f, file: mod.file, line, lines: excerpt(mod, f.node), at: new Set([line]) };
    if (!was) { this.findings.set(f.key, { ...g, acts: new Set([f.by]), mains: new Set(f.main ? [f.by] : []) }); return; }
    was.acts.add(f.by); if (f.main) was.mains.add(f.by); was.screens = [...new Set([...was.screens, ...f.screens])]; was.final ||= f.final; was.ended ||= f.ended; was.onward ||= f.onward; was.moved ||= f.moved; /* one sentence for all of them, so it claims what holds for each */ was.act ||= f.act;
    if (mod.file === was.file) was.at.add(line);
    if (f.harm > was.harm) Object.assign(was, { harm: f.harm, says: f.says, kind: f.kind, rule: f.rule, things: g.things, node: f.node, line, file: g.file, lines: g.lines, asks: f.asks, what: f.what, usedAt: f.usedAt });
    else if (f.harm === was.harm) was.things = [...new Set([...was.things, ...g.things])];
  }
}

// A plain reading of the code: does this node ask a server, and does it change something there?
const VERBS = /^\$?(?:get|head|post|put|patch|delete|request|ajax|getJSON)$/i; const CHANGES = /^\$?(?:post|put|patch|delete|useMutation|sendBeacon)$/i;
function asking(n) {
  if (n.type === 'NewExpression') return /^(?:XMLHttpRequest|EventSource)$/.test(n.callee.name) ? { writes: /^\s*(?:post|put|patch|delete)/i.test(n.mod.text.slice(n.end).match(/\.open\(\s*["'`](\w+)/)?.[1] || '') && n.callee.name !== 'EventSource' } : null;
  if (!/CallExpression$/.test(n.type)) return null;
  const name = called(n).replace(/^(?:window|globalThis|self)\./, ''); const verb = name.split('.').pop(); const [a, ...rest] = n.arguments;
  const how = rest.concat(a || []).filter((x) => x.type === 'ObjectExpression').flatMap((x) => x.properties).find((x) => (x.key?.name ?? x.key?.value) === 'method')?.value;
  const known = /^(?:fetch|use(?:Suspense)?(?:Infinite)?Query|useLazyQuery|useSWR(?:Infinite|Mutation)?|useMutation|axios(?:\.(?:get|head|post|put|patch|delete|request))?|navigator\.sendBeacon|(?:\$|jQuery)\.(?:ajax|getJSON))$/.test(name);
  const url = opening(a); const given = rest.some((x) => /Function/.test(x.type));
  const shaped = !given && url !== null && ((name.includes('.') && VERBS.test(verb) && /^(?:\/|https?:|$)/.test(url) && !/^(?:app|router|server|fastify)\./i.test(name)) || (/^(?:\/api\/|https?:)/.test(url) && how));
  return known || shaped ? { writes: CHANGES.test(verb) || (how?.type === 'StringLiteral' && CHANGES.test(how.value)) } : null;
}
// How an address begins, as far as it is written out; null when this is no text at all.
const opening = (n) => (n?.type === 'StringLiteral' ? (/[/:]/.test(n.value) ? n.value : null) : n?.type === 'TemplateLiteral' ? (n.quasis.some((q) => /\//.test(q.value.raw)) ? n.quasis[0].value.raw : null) : n?.type === 'BinaryExpression' && n.operator === '+' ? opening(n.left) : null);

const letters = (s) => s.replace(/[^\p{L}]+/gu, ' ').trim();
// What the failed state looks like next to the others.
function judge(s, key) {
  const { error: E, pending: P, none: Z, full: F } = s;
  if (E.text === F.text && E.text === Z.text) return { kind: 'same' };
  const say = (x) => words(x.tree); const has = (list, w) => list.some((y) => y.s === w.s);
  const [e, p, z, f] = [E, P, Z, F].map(say);
  const only = e.filter((w) => !w.may && !has(f.filter((x) => !x.may), w));
  if (only.some((w) => SORRY.test(w.s)) || e.some((w) => w.may && SORRY.test(w.s) && !has(f, w) && !has(p, w)) || sure(E.tree, (n) => n.t === 'el' && /error|fail|notfound|retry|alert/i.test(n.name) && !sure(F.tree, (y) => y.name === n.name))) return { kind: 'told' };
  const broke = E.tree.find((n) => n.t === 'crash') || (sure(E.tree, (n) => n.t === 'crash') && { name: '' });
  if (broke && sure(P.tree, (n) => n.t === 'crash')) return { kind: 'before' }; // it would break on every visit: something loads this first
  if (broke && !anyNode(F.tree, (n) => n.t === 'crash')) return { kind: 'crash', name: typeof broke.name === 'string' ? broke.name : '', sure: true };
  const waits = sure(E.tree, busyNode) && !anyNode(F.tree, busyNode) && sure(P.tree, busyNode);
  const wait = only.find((w) => BUSY_WORD.test(w.s) && has(p, w));
  if (waits || wait) return { kind: 'stuck', says: wait?.s, sure: E.text === P.text };
  const early = (w) => has(p.filter((x) => !x.may), w);
  const claim = only.filter((w) => !BUSY_WORD.test(w.s) && !w.s.endsWith('?') && /[a-z]{3}/i.test(w.s)); // words, not a symbol
  const none = claim.find((w) => has(z.filter((x) => !x.may), w) && EMPTY.test(w.s)) || null;
  if (none) return { kind: 'none', says: none.s, early: early(none), sure: true };
  const facts = claim.filter((w) => /\d|\b(?:free|off|none|never|not|no)\b/i.test(w.s)); const other = facts.find((w) => !has(f, w));
  if (other) return { kind: 'other', says: other.s, early: early(other) };
  const alike = (all, w) => all.filter((x) => letters(x.s) === letters(w.s)).length; // a line that keeps its fixed words lost only its value
  const stays = (w) => w.s.includes(GAP) && !!letters(w.s) && alike(e.filter((x) => !x.may || w.may), w) >= alike(f, w);
  const less = f.filter((w) => !has(e, w) && w.s.length > 3 && !EMPTY.test(w.s) && !SORRY.test(w.s)); const [lost] = less;
  const gone = treeText(E.tree).length < treeText(F.tree).length;
  if (!gone) return { kind: 'same' };
  const rows = (x) => nodes(x.tree, (n) => n.kids.some((k) => k.t === 'more') && treeText(n.kids).includes(`one of answer of ${key}`)).length;
  const head = f.length && nodes(F.tree, (n) => n.host && /^(?:h[1-6]|legend|caption)$/.test(n.name)).map((n) => words(n.kids)[0]).find((w) => w && !has(e, w) && !/⋯/.test(w.s));
  const start = lost && lost.s.split(GAP)[0].trim(); // the words before the first thing nobody can know
  if (E.text === Z.text && rows(F) > rows(E)) return { kind: 'gone', lost: head?.s || (start && start.replace(/[^a-z]/gi, '').length > 5 && start.length < 60 ? start + (lost.s.length > start.length ? ' …' : '') : undefined), kept: !head && !!lost && stays(lost), sure: E.text === P.text };
  // The loaded screen may say these words too, but by the answer: in their place it says a value otherwise.
  const instead = facts.find((w) => NOTHING.test(w.s) && anyNode(F.tree, (n) => n.t === 'if' && n.c.key.includes(`answer of ${key}`) && [[n.a, n.b], [n.b, n.a]].some(([a, b]) => has(words(a), w) && words(b).some((x) => x.s.includes(GAP)))));
  if (instead) return { kind: 'other', says: instead.s, early: early(instead) };
  const part = less.find((w) => !stays(w)); // what does go is named first
  return { kind: 'blank', lost: (part || lost)?.s, kept: !part, sure: E.text === Z.text };
}
const PRESSED = /^on(?!Error|Load)\w*(?:click|press|submit|select|change|input|toggle|action|key|pointer(?:down|up)|mouse(?:down|up)|touch)/i; // what a person does to a control
const EMPTY = /\b(?:no|none|nothing|not|never|empty|yet|0|zero|nobody|ningún|sin|aún)\b|n.t\b|\b(?:add|create|connect|start)\b.*\b(?:your|first)\b/i;

// ---------- words for a finding ----------

const list = (all, word) => (all.length < 2 ? all[0] || 'this' : `${all.slice(0, -1).join(', ')} ${word} ${all[all.length - 1]}`);
const last = (p) => (p || '').replace(/[?#&].*$/, '').split('/').map((s) => s.replace(/…/g, '')).filter((s) => /^[a-z][\w-]+$/i.test(s) && !/^(?:api|v\d+)$/.test(s)).pop() || null;
const FIELD = /input|text ?area|textfield|field|editor|select|checkbox|switch|radio|slider|picker|^form/i;
const filled = (n) => ['value', 'defaultValue', 'checked', 'defaultChecked', 'initialValue', 'initialValues', 'content', 'selected', 'values'].map((k) => n.props?.get(k)).filter(Boolean);
// The unknowns a value is made of.
const answerOf = (q) => `answer@${spot(q.node)}*`; // how a followed run marks what this request answered
const holds = (v, q) => ids(v).some((x) => x.includes(answerOf(q)));
function ids(v, out = [], deep = 0) {
  if (!v || deep > 8 || typeof v !== 'object') return out;
  if (v.k === 'sym') { if (v.of) ids(v.of, out, deep + 1); else if (v.parts) for (const p of v.parts) ids(p, out, deep + 1); else out.push(v.id); } else if (v.k === 'cond') { ids(v.a, out, deep + 1); ids(v.b, out, deep + 1); } else if (v.k === 'arr') for (const x of v.items) ids(x, out, deep + 1); else if (v.k === 'obj') for (const s of v.props.values()) { if (s.v && typeof s.v === 'object') ids(s.v, out, deep + 1); } else if (v.k === 'spread') ids(v.v, out, deep + 1); else if (v.k === 'promise') ids(v.v, out, deep + 1);
  return out;
}
const bare = (v) => v.k === 'lit' || v.k === 'empty' || (v.k === 'arr' && !v.items.length) || (v.k === 'obj' && !v.open && [...v.props.values()].every((s) => s.v && typeof s.v === 'object' && bare(s.v))) || (v.k === 'cond' && bare(v.a) && bare(v.b));
const functionsIn = (args) => args.flatMap((a) => (a.k === 'fn' ? [a] : a.k === 'obj' ? [...a.props.values()].map((s) => s.v).filter((x) => x?.k === 'fn') : []));
// { label, value } wherever it sits in what a call was given.
function fieldsIn(args) {
  const out = []; const go = (v, at, deep) => { if (!v || deep > 4) return; if (v.k === 'arr') v.items.forEach((x, i) => go(x, `${at}.${i}`, deep + 1)); else if (v.k === 'cond') { go(v.a, at, deep); go(v.b, at, deep); } else if (v.k === 'obj') { const p = (n) => v.props.get(n)?.v; for (const n of ['value', 'defaultValue', 'initial', 'initialValue']) if (p(n)) out.push({ at: `${at}.${n}`, value: p(n), name: [p('label'), p('title'), p('placeholder'), p('name')].find((x) => x?.k === 'lit' && typeof x.v === 'string')?.v }); for (const s of v.props.values()) if (/^(?:arr|obj)$/.test(s.v?.k)) go(s.v, `${at}.`, deep + 1); } };
  args.forEach((a, i) => go(a, String(i), 0)); return out;
}
const textsIn = (v, deep = 0) => (!v || deep > 4 ? [] : v.k === 'lit' ? (typeof v.v === 'string' ? [v.v] : []) : v.k === 'arr' ? v.items.flatMap((x) => textsIn(x, deep + 1)) : v.k === 'obj' ? [...v.props.values()].flatMap((s) => (s.v && typeof s.v === 'object' ? textsIn(s.v, deep + 1) : [])) : []);
function fieldName(n, tree) {
  const v = (k) => { const x = n.props?.get(k); return x?.k === 'lit' && typeof x.v === 'string' && x.v.trim() ? x.v : null; }; const id = v('id');
  const label = id && nodes(tree, (x) => /label|field/i.test(x.name) && [x.props?.get('htmlFor'), x.props?.get('for'), x.props?.get('id')].some((y) => y?.v === id))[0];
  const around = nodes(tree, (x) => /label|field/i.test(x.name) && x !== n && anyNode(x.kids, (y) => y === n)).pop(); const own = around?.props?.get('label');
  return v('aria-label') || v('label') || (label && (label.props.get('label')?.v || words(label.kids)[0]?.s)) || (own?.k === 'lit' && own.v) || (around && words(around.kids)[0]?.s) || v('placeholder') || v('name') || id;
}
// Is what is saved the thing that was read? By address, or by the names of the calls when there is none.
function same(read, q) {
  const tidy = (p) => p.replace(/[?#&].*$/, '').replace(/^(?:https?:\/\/|…)[^/]*/, '').split('/').filter(Boolean).map((s) => (/^…|^:|^\$/.test(s) ? ':' : s.replace(/…+$/, ''))); const make = /\b(?:create|add|new|insert)\b/i.test(split(q.stack.map((n) => called(n)).join(' ')));
  if (read.path && q.path) { const [a, b] = [tidy(read.path), tidy(q.path)]; return !make && a.length > 0 && a.some((s) => s !== ':') && a.join('/') === b.join('/'); }
  const stems = (names) => new Set(names.flatMap((n) => split(n.split('.').pop() || '').toLowerCase().split(/\s+/)).filter((w) => w.length > 3 && !/^(?:use|get|fetch|load|read|update|save|set|put|patch|post|mutate|mutation|async|query|queries|suspense|call|then|catch|handle|submit|data|json|await|mutationfn|queryfn|service|client|trpc|api|current|default)$/.test(w)).map((w) => w.replace(/s$/, '')));
  if (make || read.path || q.path) return false; const a = stems(read.names); const b = stems([...q.stack.map((n) => called(n)), q.of || q.what || '']);
  return a.size > 0 && [...a].every((w) => b.has(w));
}
// The named function, smaller than a component, that a piece of code belongs to.
function homeOf(node) { let best = null; visit(node.mod.ast.program, (n, up) => { if (n.start > node.start || n.end < node.end) return n === node.mod.ast.program; const own = /Function|ClassMethod|ObjectMethod/.test(n.type) ? n.id?.name || n.key?.name || (up?.type === 'VariableDeclarator' ? up.id.name : up?.type === 'ObjectProperty' || up?.type === 'ClassProperty' ? up.key.name : null) : null; if (own && !/^[A-Z]|^use[A-Z]/.test(own)) best = n; return true; }); return best; }
const PLAIN = /^(?:|fetch|get|post|put|patch|delete|head|request|send|call|query|execute|run|submit|axios|then|mutate(?: async)?|trigger|unwrap|json|dispatch|fetcher|action|api|client|fn|callback|handler|write text|(?:api|do) fetch)$/; // names that say nothing about what is asked
const THROUGH = /^(?:use .*|catch|finally|promise|all|all settled|map|flat map|for each|reduce|start transition|set timeout)$/; // what a call goes through on its way
const nameOf = (q, n) => { const s = split(q.of || called(n).split('.').pop()).toLowerCase(); return PLAIN.test(s) || THROUGH.test(s) ? '' : s; };
// What each request of one press goes by. Where others run through its place too, that is what holds them all: then it is
// the first call where one parts from the others, or else its address; and no name where neither tells them apart.
function named(asked, h) {
  const way = new Map(asked.map((q) => [q, [...q.stack, q.node].filter((n) => n.mod && !n.mod.made)])); const out = new Map();
  const groups = new Map(); for (const q of asked) { const n = where(q, h); if (!groups.has(n)) groups.set(n, []); groups.get(n).push(q); }
  const parts = (a, b) => { const i = a.findIndex((n, k) => n !== b[k]); return i < 0 ? a.length : i; };
  for (const [place, mine] of groups) {
    const all = [...mine, ...asked.filter((q) => !mine.includes(q) && way.get(q).includes(place))]; if (all.length < 2) { out.set(all[0], nameOf(all[0], place)); continue; }
    const own = all.map((q) => way.get(q).slice(Math.max(...all.map((x) => (x === q ? 0 : parts(way.get(q), way.get(x)))))).map((n) => nameOf(q, n)).find((s) => s.length > 2) || '');
    const to = all.map((q) => split(last(q.path) || '').toLowerCase()); const alone = (list, i) => list.filter((s) => s === list[i]).length === 1;
    mine.forEach((q, i) => out.set(q, own[i] && alone(own, i) ? own[i] : alone(to, i) ? to[i] : ''));
  }
  return out;
}
const split = (s) => s.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_/.-]/g, ' ');
const r0 = (log) => log.find((e) => e.type === 'request' && e.write);
// Is this a request that another one of the press already is, met once more by going round (`check` calls `refused`, which
// calls `check`)? The machine enters a function twice at most, and notes a `cut` where it stops: what the second round says
// from there on is not reached, and is what the first one says. A second round that ends by itself is judged like any other.
function roundAgain(q, asked) {
  const from = q.stack.findIndex((n, i) => n.mod && q.stack.lastIndexOf(n) > i); if (from < 0) return false;
  const straight = [...q.stack.slice(0, from), ...q.stack.slice(q.stack.lastIndexOf(q.stack[from]))];
  return asked.some((x) => x.node === q.node && x.stack.length === straight.length && x.stack.every((n, i) => n === straight[i]));
}
const unique = (list) => [...new Map(list.map((x) => [x.key, x])).values()];
function now(m) { const out = new Map(); for (const j of m.journals) for (const slot of j.keys()) if ((slot.state || slot.key) && slot.v !== null && typeof slot.v === 'object') out.set(slot, slot.v); return out; }
const draws = (f) => { if (f.draws !== undefined) return f.draws; let yes = false; visit(f.node, (n) => { if (yes) return false; if (/^JSX(?:Element|Fragment)$/.test(n.type) || (n.type === 'CallExpression' && /^(?:React\.createElement|createElement|h)$/.test(called(n)))) yes = true; return !yes; }); return (f.draws = yes); };
// What is drawn when the request is sent: a button that says “Update” or “Activate” by the state that also decides what it does.
const drawnAt = (tree, given) => tree.flatMap((n) => (n.t === 'if' && typeof given.get(n.c?.key) === 'boolean' ? drawnAt(given.get(n.c.key) !== !!n.c.neg ? n.a : n.b, given) : n.kids ? [{ ...n, kids: drawnAt(n.kids, given) }] : [n]));
// Is what this call answers thrown away on the spot: `await fetch(…);` alone, or `.then(() => undefined)`, with a function that takes, does and gives nothing?
function thrownAway(call) {
  let yes = false; const bare = (n) => { while (/^(?:Await|Unary)Expression$/.test(n.type)) n = n.argument; return n === call; };
  const idle = (fn) => /Function/.test(fn?.type) && !fn.params.length && (fn.body.type === 'BlockStatement' ? !fn.body.body.length : fn.body.type === 'Identifier' && fn.body.name === 'undefined');
  visit(call.mod.ast.program, (n) => {
    if (n.start > call.start || n.end < call.end) return false;
    if ((n.type === 'ExpressionStatement' && bare(n.expression)) || (n.type === 'CallExpression' && n.callee.object === call && n.callee.property?.name === 'then' && idle(n.arguments[0]))) yes = true;
    return !yes;
  });
  return yes;
}
function labelOf(h, q) {
  if (!h.label && h.el?.t === 'el' && q?.given?.size) { const then = labelOf({ ...h, el: { ...h.el, kids: drawnAt(h.el.kids, q.given) } }); if (then) return then; } // a picture then: it goes by its other words
  if (h.label) return h.label;
  if (h.el?.t === 'el') { const p = h.el.props; const v = (n) => (p?.get(n)?.k === 'lit' && typeof p.get(n).v === 'string' ? p.get(n).v : null); if (h.attr === 'onSubmit') { const b = nodes(h.el.kids, (n) => /button|submit/i.test(n.name)).filter((n) => !/^(?:button|reset)$/.test(n.props?.get('type')?.v)).pop(); const s = b && words(b.kids)[0]?.s; return s || v('aria-label') || ''; } const all = words(h.el.kids).filter((w) => !BUSY_WORD.test(w.s)); if (/change|select|value/i.test(h.attr) && all.length > 1) return v('aria-label') || v('label') || v('placeholder') || ''; /* the choices of a list are not its name */ return (all.find((w) => !DONE.test(w.s)) || all[0])?.s /* “Copy”, not the “Copied” it turns into */ || v('aria-label') || v('label') || v('title') || ''; }
  return '';
}
function press(h, q) {
  const said = q && split(q.of || called(where(q, h)).split('.').pop()).toLowerCase(); const does = said && !PLAIN.test(said) && !h.fn.name ? ` (“${said}”)` : ''; // no words on it: what it asks for tells it from its neighbours
  const s = labelOf(h, q); const short = s.length > 48 ? `${s.slice(0, 45)}…` : s;
  if (h.attr === 'onSubmit' || h.attr === 'onsubmit') return short ? `Sending the form with “${short}”` : 'Sending this form';
  const kind = h.el?.t === 'el' && !h.el.host && !/input|field|select|picker|combo|radio|check|switch|toggle|slider|area|editor|form|control|complete|listbox|rating|calendar|\b(?:date|time)\b/i.test(split(h.el.name || '')) ? (h.el.name || '').replace(/Primitive(?=\.|$)/, '').replace(/\.Root$/, '') : ''; // a menu item is chosen and a whiteboard is used: neither is a field
  if (h.attr === 'onSelect' && /(?:item|option|command)$/i.test(h.el?.name || '')) return short ? `Choosing “${short}”` : `Choosing an item${does}`;
  if (/change|select|toggle|value/i.test(h.attr)) return short ? `Changing “${short}”` : kind ? `Using <${kind}>${does}` : `Changing this field${does}`;
  if (h.attr === 'effect') return 'What this screen sends without a button';
  if (/key/i.test(h.attr)) return 'Pressing a key here';
  if (/click|press|action/i.test(h.attr)) return short ? `Pressing “${short}”` : `Pressing ${frameOf(h) && !h.fn.name ? `a button in ${(h.fn.node?.mod && owner(h.fn.node)) || frameOf(h)}` : 'this button'}${h.fn.name && h.fn.name.length > 2 && h.fn.node ? ` (${h.fn.name})` : h.el?.k === 'sym' && h.el.id.startsWith('#') ? ` (${h.el.id})` : does}`;
  if (/^on(?:ok|confirm|accept|continue|proceed)$/i.test(h.attr)) return short ? `Confirming “${short}”` : 'Confirming this';
  return `Using this control (${h.attr})`;
}
const first = (h) => (/submit/i.test(h.attr) ? 0 : /click|press/i.test(h.attr) ? 1 : 2); // the plainest way in names the finding
// The component a piece of code sits in.
function owner(node) {
  let name = null; if (!node.mod) return null;
  visit(node.mod.ast.program, (n, up) => { if (n.start > node.start || n.end < node.end) return n === node.mod.ast.program; const own = /Function/.test(n.type) ? n.id?.name || (up?.type === 'VariableDeclarator' ? up.id.name : null) : n.type === 'CallExpression' && up?.type === 'VariableDeclarator' ? up.id.name : null; if (own && /^[A-Z]/.test(own)) name = own; return true; });
  return name;
}
// The nearest named function, when it is not the handler itself.
function nearestFn(s) { let name = null; let node = null; if (!s.mod) return { name, node }; visit(s.mod.ast.program, (n, up) => { if (n.start > s.start || n.end < s.end) return n === s.mod.ast.program; const own = /Function|ClassMethod|ObjectMethod/.test(n.type) ? n.id?.name || n.key?.name || (up?.type === 'VariableDeclarator' ? up.id.name : up?.type === 'ObjectProperty' || up?.type === 'ClassProperty' ? up.key.name : null) : null; if (own) { name = own; node = n; } return true; }); return { name, node }; }
function nearest(s) { const { name } = nearestFn(s); return name && !/^use[A-Z]|^[A-Z]|^(?:mutationFn|queryFn)$/.test(name) ? split(name).toLowerCase() : null; }
const frameOf = (h) => h.frames?.[h.frames.length - 1]?.f.name || null;
const quoted = (e, m) => { const a = (e.args || []).map((x) => (x.k === 'lit' ? x : x.k === 'obj' ? x.props.get('title')?.v : null)).find((x) => x?.k === 'lit' && typeof x.v === 'string' && !/^(?:success|error|info|warning|default)$/.test(x.v)); void m; return a ? `: “${a.v}”` : ''; };
// The feature's own code: the component's code nearest to the request, or else the place that hands the pressed button
// its handler, out through the kit that draws it. A call of what a component was given (`onConfirm()`) is not its own.
const feature = (q, h) => {
  const frames = h.frames || []; const nodes = [...q.stack, q.node].filter((x) => x !== h.node && x.mod && !x.mod.made);
  return at(nodes.reverse().find((x) => owner(x) && !frames.some(({ f }) => given(x, f.node))) || handed(h, frames, nodes));
};
function handed(h, frames, nodes) {
  let n = h.node;
  for (const { f, node } of [...frames].reverse()) {
    if (h.fn.node && within(h.fn.node, f.node) && !nodes.some((x) => given(x, f.node))) break; // made right here
    if (!node?.mod || !((node.openingElement ?? node).attributes || []).some((a) => a.type === 'JSXSpreadAttribute' || /^on[A-Z]|^action$/.test(a.name?.name))) break;
    n = node;
  }
  return n;
}
const within = (n, f) => !!f && n.mod === f.mod && n.start >= f.start && n.end <= f.end;
// Is this a call of something the component `f` was given: `onConfirm()`, `props.onConfirm()`, or taken out of props first?
function given(n, f) {
  if (!within(n, f) || !/CallExpression$/.test(n.type)) return false;
  const names = new Set((f.params || []).flatMap(bound)); for (const d of (f.body?.body || []).flatMap((x) => (x.type === 'VariableDeclaration' ? x.declarations : []))) if (d.init?.type === 'Identifier' && names.has(d.init.name)) for (const x of bound(d.id)) names.add(x);
  let root = n.callee; while (/MemberExpression$/.test(root?.type)) root = root.object; return root?.type === 'Identifier' && names.has(root.name);
}
// The call that names the address, not the helper every request goes through.
const byHand = (list) => { const to = list.findIndex((n) => n?.mod?.made); return (to < 0 ? list : list.slice(0, to)).filter((n) => n?.mod).at(-1); }; // the last place a person wrote, on the way into a generated client
function where(q, h = null) { const s = q.stack.filter((n) => n.mod); if (s.concat(q.node).some((n) => n.mod?.made)) return byHand(s) || q.node; for (let i = s.length - 1; i >= 0; i--) if ((s[i].arguments || []).some((a) => /^(?:StringLiteral|TemplateLiteral)$/.test(a.type) && /^\/|^https?:/.test(a.value ?? a.quasis?.[0].value.cooked ?? ''))) return s[i]; if (owner(q.node)) return q.node; const near = h && [...s].reverse().find((n) => owner(n)); if (near) return near; const into = [...s].reverse().find((n) => n.mod !== q.node.mod); if (into) return into; /* where the app calls into its own client */ return q.what === 'fetch' && s.length > 1 ? s[s.length - 2] : q.node; }
function callIn(t, r) { const stack = t.stack || []; const inside = [...stack, t.node].find((n) => n.mod === r.node.mod && n.start >= r.node.start && n.end <= r.node.end && n.type === 'CallExpression'); return inside || ([...stack, t.node].some((n) => n?.mod?.made) && byHand(stack)) || t.node; }
// A query that asks again by itself: every so often, or on a condition of its own.
function polls(o, m) { return o?.k === 'obj' && ['refetchInterval', 'refreshInterval', 'pollInterval'].some((n) => { const s = o.props.get(n); const v = s && m.readSlot(s); return !!v && !(v.k === 'lit' && !v.v); }); }
function thing(t, m) {
  const o = t.options; const key = o?.k === 'obj' ? o.props.get('queryKey')?.v : null;
  const name = key?.k === 'arr' ? key.items.find((x) => x.k === 'lit' && typeof x.v === 'string')?.v : null;
  const hook = [...(t.stack || [])].reverse().map((n) => called(n)).find((n) => /^use[A-Z]/.test(n) && !/^use(?:Infinite)?Query$|^useSWR$|^use(?:SWR|API|Api|Fetch)(?:Infinite|Immutable)$/.test(n)); void m;
  const s = hook ? hook.replace(/^use/, '').replace(/Query$/, '') : name || (t.url && t.url.replace(/^.*?\/api\//, '').replace(/[?].*$/, '')) || (t.what && !/^(?:fetch|mutation)$/.test(t.what) ? t.what : '') || (called(t.node) && !/^use|fetch/.test(called(t.node)) ? called(t.node) : '');
  if (/\.use(?:Suspense|Infinite)?Quer(?:y|ies)$/.test(s)) return `“${split(s.split('.').at(-2).replace(/^(?:get|list|fetch|find)(?=[A-Z])/, '')).toLowerCase()}”`; // trpc.cup.getAll.useQuery
  return s ? `“${split(s.replace(/:/g, ' ')).replace(/\s+/g, ' ').trim().toLowerCase().replace(/^.*\bservice (?:get|list) (?=\w)/, '')}”` : 'this data';
}
const offNear = (el, m) => !!el && anyNode([el], (n) => n === el && n.name === 'fieldset' && m.truth(n.props.get('disabled') ?? FALSE) !== false);
// Where a name is read inside a function, not where an inner one of the same name is.
function reads(home, name, but) {
  const out = []; const own = (n) => (n.type === 'CatchClause' ? [n.param] : /Function|Method/.test(n.type) && n !== home ? n.params : []).some((p) => bound(p).includes(name));
  visit(home, (n, up) => { if (n === but || own(n)) return false; if (/^(?:JSX)?Identifier$/.test(n.type) && n.name === name && !(/Member/.test(up.type) && up.property === n && !up.computed) && !(/^Object(?:Property|Method)$/.test(up.type) && up.key === n && !up.computed)) out.push(n); return true; });
  return out;
}
// Does what calls a hook leave these parts of its answer alone?
function drops(program, call, names) {
  const home = around(program, call) || program; let yes = false; const kept = (k) => names.has(k.name ?? k.value);
  visit(home, (n, up) => {
    if (n !== call) return true; if (up.type === 'ExpressionStatement') yes = true; if (up.type !== 'VariableDeclarator') return false;
    if (up.id.type === 'ObjectPattern') yes = up.id.properties.every((p) => p.type === 'ObjectProperty' && !p.computed && !kept(p.key));
    else if (up.id.type === 'Identifier') { const uses = new Set(reads(home, up.id.name, up.id)); visit(home, (x) => { if (/MemberExpression$/.test(x.type) && uses.has(x.object) && !x.computed && !kept(x.property)) uses.delete(x.object); return true; }); yes = !uses.size; }
    return false;
  });
  return yes;
}
function around(root, n) { let best = null; visit(root, (x) => { if (x.start > n.start || x.end < n.end) return x === root; if (/Function|ObjectMethod|ClassMethod/.test(x.type)) best = x; return true; }); return best; }
// A catch with a reason written in it, not a note to come back to it.
const passes = (n) => { const b = n.body?.body?.body ?? n.body?.body ?? n.body; const end = Array.isArray(b) ? b[b.length - 1] : b; const gives = end?.type === 'ReturnStatement' ? end.argument : end; return end?.type === 'ThrowStatement' || (/CallExpression$/.test(gives?.type) && /(?:^|\.)rejectWithValue$|^Promise\.reject$/.test(called(gives))); }; // a catch that only hands it on, or gives it to Redux
const explained = (n) => { const c = commentIn(n); return c.split(/\s+/).length > 3 && !/todo|fixme|hack|xxx|set (?:the )?error|handle (?:the |this )?error|show (?:an? |the )?error|eslint|@ts-/i.test(c); };
// Does the function still have work to wait for after this catch, in the block that holds it or one around that? A catch
// that returns or throws ends it there.
function goesOn(n) {
  const within = (x, yes) => { let hit = false; visit(x, (y) => { if (hit || /Function|Method/.test(y.type)) return false; hit = yes(y); return !hit; }); return hit; };
  if (n.type === 'CatchClause' && within(n.body, (x) => /^(?:Return|Throw)Statement$/.test(x.type))) return false;
  const { node } = nearestFn(n); let on = false;
  visit(node?.body, (x) => { if (x.start > n.start || x.end < n.end) return false; if (x.type === 'BlockStatement') on ||= x.body.some((s) => s.start >= n.end && within(s, (y) => y.type === 'AwaitExpression' || (y.type === 'ReturnStatement' && /CallExpression$/.test(y.argument?.type)))); return true; });
  return on;
}
const commentIn = (n) => (n.mod.text.slice(n.start, n.end).match(/\/\/[^\n]*|\/\*[^]*?\*\//g) || []).join(' ');
function excerpt(mod, node) { const from = node.loc.start.line; const to = Math.min(node.loc.end.line, from + 5); return mod.lines.slice(from - 1, to).map((s, i) => ({ n: from + i, s: s.length > 220 ? `${s.slice(0, 217)}…` : s })); }
