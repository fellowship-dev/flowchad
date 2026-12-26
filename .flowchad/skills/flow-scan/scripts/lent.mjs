// lent.mjs — what an interceptor, or a page, calls after a failure and other code puts in its hands.
//
//   let show = null; export const setShow = (f) => { show = f; };   // api.ts
//   setShow((m) => toast.error(m));                                 // the app's root
//
// When a page is judged by itself the root has not run, so `show` is still null and the call looks as if it said
// nothing. Here the code is asked who sets it, and with what. Where that is surely a function that tells nobody, or
// nobody sets it, it stays as it is read; anything else is a value the scan cannot follow, and a call of it is a doubt.
import { visit } from './source.mjs';
import { arr, bound, called, sym } from './machine.mjs';
import { LOGS, NAMED, QUIET } from './library.mjs';

const FN = /Function|ObjectMethod|ClassMethod|ClassPrivateMethod/;
const CALL = /^(?:Optional)?CallExpression$/; const MEMBER = /^(?:Optional)?MemberExpression$/;
const bare = (n) => { while (n && /^TS(?:As|Satisfies|NonNull)|^Parenthesized/.test(n.type)) n = n.expression; return n; };
const nothing = (n) => !n || n.type === 'NullLiteral' || (n.type === 'Identifier' && n.name === 'undefined') || (n.type === 'ArrayExpression' && !n.elements.length) || (n.type === 'ObjectExpression' && !n.properties.length);
const tail = (n) => { n = bare(n); return n?.type === 'Identifier' ? n.name : MEMBER.test(n?.type) && !n.computed ? n.property.name : undefined; };
// Every part of a file, with the functions around it, the nearest last.
function within(program, see) {
  const fns = [];
  visit(program, (n, up) => { while (fns.length && fns.at(-1).end <= n.start) fns.pop(); see(n, up, fns); if (FN.test(n.type)) fns.push(n); return true; });
}

export class Lent {
  constructor(m) { this.m = m; this.all = null; this.sure = new Map(); this.given = new Map(); }

  // Every place that sets a name or a field from inside a function, or a field from anywhere; and all names that are called.
  index() {
    if (this.all) return this.all; const sets = new Map(); const calls = new Set(); const names = new Map(); const again = []; this.all = { sets, calls, names };
    const add = (target, value, fns, list) => {
      target = bare(target); const name = tail(target); if (!name || (target.type === 'Identifier' && !fns.length)) return;
      if (!sets.has(name)) sets.set(name, []); sets.get(name).push({ target, value: bare(value), fns: fns.slice(), list });
    };
    for (const mod of this.m.repo.modules.values()) if (!mod.made) within(mod.ast.program, (n, up, fns) => {
      if (n.type === 'AssignmentExpression' && /^(?:|\|\||&&|\?\?)=$/.test(n.operator)) add(n.left, n.right, fns, false);
      if (CALL.test(n.type)) {
        const c = bare(n.callee); if (c.type === 'Identifier') calls.add(c.name);
        if (MEMBER.test(c.type)) { calls.add(tail(c)); calls.add(tail(c.object)); if (/^(?:push|unshift)$/.test(tail(c)) && n.arguments.length) add(c.object, n.arguments[0], fns, true); }
      }
      if (n.type === 'ForOfStatement') calls.add(tail(n.right));
      if (n.type === 'VariableDeclarator' && n.init) { if (n.id.type === 'Identifier') again.push([n.id.name, tail(n.init)]); else if (n.id.type === 'ObjectPattern') for (const p of n.id.properties) if (p.value) again.push([bound(p.value)[0], p.key.name]); } // `const f = show; f?.()`
      if (FN.test(n.type)) names.set(n, n.id?.name ?? n.key?.name ?? (up?.type === 'VariableDeclarator' ? up.id.name : /Property$/.test(up?.type) ? up.key.name : undefined));
    });
    for (const [n, of] of again) if (of && calls.has(n)) calls.add(of);
    return this.all;
  }

  // The value `v` of a variable of a file (`slot`) or of a field (`name`) of `of`: as it is, or one nobody can follow.
  value(v, name, { slot = null, of = null }) {
    const list = v.k === 'arr' && !v.items.length && !v.open; const own = v.k === 'fn' && !v.cls && v.node; // it may start as `() => {}`
    if (!list && !own && !(v.k === 'lit' && v.v == null) && !(v.k === 'obj' && slot && !v.props.size && !v.open && !v.cls)) return v;
    const { m } = this; const was = { hooking: m.hooking, fuel: m.fuel, until: m.until, reads: m.reads, assume: m.assume };
    Object.assign(m, { hooking: false, fuel: 1e6, until: Infinity, reads: null, assume: new Map() }); // names are read as they stand, whatever is under way
    try {
      const { sets, calls } = this.index(); if (!calls.has(name) || !sets.has(name) || (own && !this.quiet(v.node, v.env))) return v;
      const mine = sets.get(name).filter((s) => (list || !s.list) && !this.running(s.target) && (slot ? this.isSlot(s, slot, name) : this.isField(s, of)));
      if (!mine.some((s) => this.may(s))) return v;
      const x = sym(`what is given to ${name}`, { lent: true }); return list ? arr([x], true) : x;
    } finally { Object.assign(m, was); }
  }
  // What the code that runs now sets itself is not given to it by another.
  running(n) { for (const [f, times] of this.m.active) if (times > 0 && f.mod === n.mod && f.start <= n.start && f.end >= n.end) return true; return false; }
  isSlot({ target, fns }, slot, name) {
    return target.type === 'Identifier' && target.mod.env?.vars.get(name) === slot && !fns.some((f) => this.binds(f, name));
  }
  isField({ target, fns }, of) {
    if (!MEMBER.test(target.type)) return false;
    if (target.object.type === 'ThisExpression') return [...(of.props?.values() ?? [])].some((s) => s.v?.k === 'fn' && fns.includes(s.v.node));
    return this.read(target.object) === of;
  }
  binds(f, name) {
    if (f.params.some((p) => bound(p).includes(name))) return true; let yes = false;
    visit(f.body, (n) => { if (n.type === 'VariableDeclarator' && bound(n.id).includes(name)) yes = true; return !yes && !FN.test(n.type); }); return yes;
  }
  // What a name or a path of names stands for in its file.
  read(n, env = n.mod.env) { n = bare(n); if (!env || !NAMED(n)) return null; try { return this.m.settle(this.m.eval(n, env)); } catch { return null; } }

  // May what is set there tell somebody?
  may({ target, value, fns }) {
    if (nothing(value) || (CALL.test(value.type) && tail(value.callee) === 'filter' && tail(value.callee.object) === tail(target))) return false; // nothing, or one taken out of the list
    if (value.type === 'Identifier') { // what the function was given: whoever calls it says what that is
      const f = fns.findLast((x) => this.binds(x, value.name)); const i = f ? f.params.findIndex((p) => bare(p.left ?? p).name === value.name) : -1;
      if (i >= 0) return this.args(f, i).some((a) => !this.running(a.node) && (!a.value || !(nothing(a.value) || this.silent(a.value))));
    }
    return !this.silent(value);
  }
  // Each call of this function, with what it is given at `i`; a use of it that is no call gives something unknown.
  args(f, i) {
    if (!this.given.has(f)) this.given.set(f, this.uses(f));
    return this.given.get(f).map(({ node, call }) => { const some = call?.arguments.slice(0, i + 1); return { node, value: !call || some.some((a) => a.type === 'SpreadElement') ? null : some[i] ? bare(some[i]) : { type: 'NullLiteral' } }; });
  }
  uses(f) {
    const name = this.index().names.get(f); const out = [];
    for (const mod of this.m.repo.modules.values()) {
      if (mod.made || !mod.env) continue;
      const own = new Set(); for (const [n, s] of mod.env.vars) { if (s.state) continue; let v = null; try { v = this.m.read(s, n); } catch { /* it stays unknown */ } if (v?.k === 'fn' && v.node === f) own.add(n); }
      if (!own.size && !(name && mod.text.includes(name))) continue;
      visit(mod.ast.program, (n, up) => {
        if (n.type === 'VariableDeclarator' && n.id.type === 'ObjectPattern' && n.init && n.id.properties.some((p) => p.key?.name === name)) { const o = this.read(n.init); try { if (o && this.m.get(o, name, n)?.node === f) out.push({ node: n, call: null }); } catch { /* not this one */ } }
        if (/^(?:Import|Export)\w*Specifier$/.test(n.type)) return false;
        const path = MEMBER.test(n.type) && tail(n) === name && this.read(n)?.node === f;
        if (path || (n.type === 'Identifier' && own.has(n.name) && up.id !== n && !(up.key === n && !up.shorthand) && !(up.property === n && !up.computed))) out.push({ node: n, call: CALL.test(up.type) && up.callee === n ? up : null });
        return !path;
      });
    }
    return out;
  }

  // Surely tells nobody: all it calls writes to the log, or is a function of this repository that does no more, and it sets nothing.
  silent(n) {
    if (/^(?:String|Numeric|Boolean)Literal$/.test(n.type)) return true;
    if (FN.test(n.type)) return this.quiet(n, n.mod.env);
    const to = this.read(n); return to?.k === 'fn' ? this.quiet(to.node, to.env) : to?.k === 'lit';
  }
  quiet(f, env, seen = new Set()) {
    if (this.sure.has(f)) return this.sure.get(f); if (seen.has(f)) return true; const top = !seen.size; seen.add(f); let yes = true;
    visit(f, (n) => {
      if (n.type === 'AssignmentExpression' || n.type === 'TaggedTemplateExpression' || (n.type === 'NewExpression' && !/^(?:Date|\w*Error)$/.test(called(n)))) yes = false;
      else if (CALL.test(n.type) && !QUIET.test(called(n)) && !LOGS.test(called(n))) { const to = this.read(n.callee, env); yes &&= to?.k === 'fn' && !!to.node && this.quiet(to.node, to.env, seen); }
      return yes;
    });
    if (!yes || top) this.sure.set(f, yes); return yes;
  }
}
