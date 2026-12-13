// clock.mjs — the time inside a page, for sides.mjs. `clock` runs inside the page before
// anything else and leaves globalThis.flowTime. Time there stands still by itself and goes
// on only when it is told to, so what a page comes to does not hang on how busy the
// machine is that day: timers, frames, the time of day and animations all follow it.
//
// There is one meaning of "at rest", used for every step, reading, picture and press:
//   - every animation that has an end was run to it, however long it takes
//   - no timer is due within a second and a half, and what is due again and again changes
//     nothing that can be seen for as long
//   - nothing is known to be under way: the page itself, a style sheet, a font, an image, the
//     browser's own database, a message a script sent to itself, a worker that was started or
//     asked and has not answered
//   - and then nothing changes for a quarter of a second of real time either, for all that
//     goes on beside the page's clock and is not known of
// An animation without an end is held at one fixed moment, the same on every visit. A page
// that still changes after ten seconds of its own time, or waits longer than ten real ones,
// never comes to rest, and says why.

export function clock(at) {
  const SOON = 1500; const LONG = 10_000; const FRAME = 16; // of the page's time
  const FLOOR = 250; const TOO_LONG = 10_000; // of real time
  const PERSON = 1000; // what somebody takes to see what came and to press
  const [set, frame, real] = [window.setTimeout.bind(window), window.requestAnimationFrame.bind(window), performance.now.bind(performance)];
  const Channel = MessageChannel; const { postMessage: send, start, close } = MessagePort.prototype;
  let now = 100; let made = 0; const jobs = new Map(); // a timer or a frame -> when, and what to do
  let stirs = 0; let seen = 0; let moved = real(); const stir = () => { stirs++; moved = real(); }; const waits = new Set(); const roots = new Set([document]);

  // ---------- what the page is told of time ----------

  const add = (fn, due, args, every) => { const id = ++made; jobs.set(id, { id, fn: typeof fn === 'function' ? fn : () => (0, eval)(String(fn)), at: due, args, every }); return id; };
  window.setTimeout = (fn, ms, ...args) => add(fn, now + Math.max(1, +ms || 0), args);
  window.setInterval = (fn, ms, ...args) => { const every = Math.max(4, +ms || 0); return add(fn, now + every, args, every); };
  window.requestAnimationFrame = (fn) => add((...a) => fn(...a), (Math.floor(now / FRAME) + 1) * FRAME, null);
  window.requestIdleCallback = (fn) => add(fn, now + 1, [{ didTimeout: false, timeRemaining: () => 50 }]);
  for (const name of ['clearTimeout', 'clearInterval', 'cancelAnimationFrame', 'cancelIdleCallback']) window[name] = (id) => void jobs.delete(id);
  Object.defineProperty(performance, 'now', { value: () => now, configurable: true });
  Object.defineProperty(document.timeline, 'currentTime', { get: () => now, configurable: true });
  const stamps = new WeakMap(); // an event's time is when it came, not when it is asked for
  Object.defineProperty(Event.prototype, 'timeStamp', { get() { if (!stamps.has(this)) stamps.set(this, now); return stamps.get(this); }, configurable: true });
  const Real = window.Date; const day = () => at + Math.floor(now);
  window.Date = new Proxy(Real, { construct: (d, args, as) => Reflect.construct(d, args.length ? args : [day()], as), apply: () => new Real(day()).toString(), get: (d, key) => (key === 'now' ? day : Reflect.get(d, key)) });

  // The parts of a press come one after the other, a finger's after it was down for a moment.
  for (const type of ['pointerdown', 'touchstart', 'mousedown', 'pointerup', 'touchend', 'mouseup', 'click', 'keydown']) window.addEventListener(type, (e) => { now += type === 'pointerup' && e.pointerType === 'touch' ? 50 : 2; stamps.set(e, now); moved = real(); }, true);
  window.addEventListener('scroll', () => { moved = real(); }, true);

  // to scroll smoothly is to move in real time
  for (const on of [Element.prototype, window]) for (const name of ['scroll', 'scrollTo', 'scrollBy', 'scrollIntoView']) {
    const go = on[name]; if (go) on[name] = function (...args) { return go.apply(this, args.map((a) => (a?.behavior === 'smooth' ? { ...a, behavior: 'instant' } : a))); };
  }

  // ---------- what goes on beside it ----------

  const wait = (what, ends) => { waits.add(what); let open = true; const done = () => { if (open) { open = false; waits.delete(what); stir(); } }; ends(done); return what; };
  const events = (...types) => function (fn, self, args) { const it = fn.apply(self, args); return wait(it, (done) => types.forEach((type) => it.addEventListener(type, done))); };
  const promise = (fn, self, args) => { const it = fn.apply(self, args); return it instanceof Promise ? wait(it, (done) => it.then(done, done)) : it; };
  const around = (on, how, names = on ? Object.getOwnPropertyNames(on) : []) => { for (const name of names) { const d = on && Object.getOwnPropertyDescriptor(on, name); if (typeof d?.value === 'function' && name !== 'constructor') Object.defineProperty(on, name, { ...d, value(...args) { return how(d.value, this, args); } }); } };
  around(IDBFactory.prototype, events('success', 'error', 'blocked'), ['open', 'deleteDatabase']); around(IDBDatabase.prototype, events('complete', 'abort'), ['transaction']);
  around(window.SubtleCrypto?.prototype, promise); // what takes long on purpose
  // A framework passes its own work on in messages to itself. On a busy machine one can be
  // long on its way, so it is known how many are: of those that somebody there listens to.
  const other = new WeakMap(); const ports = new Map(); // a port -> the messages on their way to it
  window.MessageChannel = new Proxy(Channel, { construct(target, args) {
    const c = new target(...args); const [a, b] = [c.port1, c.port2]; other.set(a, b); other.set(b, a);
    for (const port of [a, b]) port.addEventListener('message', () => { stir(); const n = ports.get(port) - 1; if (n > 0) ports.set(port, n); else ports.delete(port); });
    return c;
  } });
  const open = new WeakSet();
  MessagePort.prototype.start = function () { open.add(this); return start.call(this); };
  MessagePort.prototype.close = function () { ports.delete(this); ports.delete(other.get(this)); open.delete(this); return close.call(this); };
  MessagePort.prototype.postMessage = function (...args) { const to = other.get(this); stir(); if (to && (to.onmessage || open.has(to))) ports.set(to, (ports.get(to) || 0) + 1); return send.apply(this, args); };
  // A worker has its own time. It was asked when it was started and each time it is told something.
  const asks = (Kind) => Kind && new Proxy(Kind, { construct(target, args) { const w = new target(...args); waits.add(w); for (const type of ['message', 'messageerror', 'error']) (w.port || w).addEventListener(type, () => { waits.delete(w); stir(); }); return w; } });
  const { postMessage: ask, terminate } = Worker.prototype; window.Worker = asks(Worker); window.SharedWorker = asks(window.SharedWorker);
  Worker.prototype.postMessage = function (...args) { waits.add(this); stir(); return ask.apply(this, args); }; Worker.prototype.terminate = function () { waits.delete(this); stir(); return terminate.call(this); };
  // A style sheet from a file of its own, which React waits for before it shows anything
  // new. The window is not told of these, the document is.
  const files = new Set(); for (const type of ['load', 'error']) document.addEventListener(type, (e) => { if (files.delete(e.target)) stir(); }, true);
  const fetched = 'link[rel~=stylesheet]:not([disabled]), link[rel=preload][as=style]:not([media])';
  const note = (n) => { if (n instanceof Element) for (const el of [n, ...n.querySelectorAll(fetched)]) if (el.matches(fetched) && !el.sheet) files.add(el); };
  const changes = new MutationObserver((list) => { stir(); seen++; for (const { addedNodes } of list) addedNodes.forEach(note); }); const watch = (root) => { roots.add(root); changes.observe(root, { subtree: true, childList: true, attributes: true, characterData: true }); }; watch(document);
  const busy = () => document.readyState !== 'complete' || waits.size > 0 || ports.size > 0 || [...files].some((el) => el.isConnected && !el.sheet) || document.fonts.status === 'loading' || [...document.images].some((i) => !i.complete && i.loading !== 'lazy');

  // ---------- animations ----------

  // Each is paused and put where the page's clock says, and is at its end when that says so.
  // The app is told that it runs, and may move it as it likes.
  const moving = new Map(); const known = new WeakSet(); const A = Animation.prototype; const { animate } = Element.prototype;
  const own = Object.fromEntries(Object.entries(Object.getOwnPropertyDescriptors(A))); const is = (a, key) => own[key].get.call(a); const put = (a, key, to) => own[key].set.call(a, to);
  function place(a, from) {
    const { endTime: end = 0, delay = 0, duration } = a.effect?.getComputedTiming() || {}; const rate = is(a, 'playbackRate');
    const endless = end === Infinity; const ends = endless || !rate ? Infinity : now + Math.max(0, rate < 0 ? from : end - from) / Math.abs(rate);
    put(a, 'currentTime', endless ? delay + (Number(duration) || 0) / 4 : from); moving.set(a, { from, rate, since: now, at: ends });
  }
  function take(a) {
    if (moving.has(a) || is(a, 'playState') !== 'running' || (a.timeline && a.timeline !== document.timeline)) return a;
    // one of a style sheet began a moment ago, in real time: here it begins now
    const from = !known.has(a) && (a instanceof CSSAnimation || a instanceof CSSTransition) ? 0 : is(a, 'currentTime') ?? 0;
    known.add(a); own.pause.value.call(a); place(a, from); return a;
  }
  const does = (key, after = () => {}) => { A[key] = function (...args) { moving.delete(this); const it = own[key].value.apply(this, args); after(this); return it; }; };
  for (const key of ['pause', 'finish', 'cancel']) does(key); does('play', take);
  Element.prototype.animate = function (...args) { return take(animate.apply(this, args)); };
  const tells = (key, get, set) => Object.defineProperty(A, key, { configurable: true, enumerable: true, get() { const m = moving.get(this); return m ? get(this, m) : is(this, key); }, set });
  const native = (key) => function (to) { const held = moving.has(this); put(this, key, to); if (held && to !== null) place(this, is(this, 'currentTime')); else take(this); };
  tells('playState', () => 'running'); tells('pending', () => false);
  tells('currentTime', (a) => is(a, 'currentTime'), native('currentTime')); tells('playbackRate', (a) => is(a, 'playbackRate'), native('playbackRate')); A.updatePlaybackRate = function (to) { this.playbackRate = to; }; A.reverse = function () { this.playbackRate = -this.playbackRate; this.play(); };
  // to set when it began is to set where it is, and that it runs
  tells('startTime', (a, m) => m.since - m.from / (m.rate || 1), function (to) { own.pause.value.call(this); moving.delete(this); if (to !== null) place(this, (now - Number(to)) * is(this, 'playbackRate')); });
  function hold() {
    for (const root of roots) {
      for (const a of root.getAnimations()) take(a);
      // those inside a drawing have a clock of their own: ten seconds on, whatever ends has ended
      for (const svg of root.querySelectorAll('svg')) if (!svg.ownerSVGElement && svg.querySelector('animate, animateTransform, animateMotion, set') && !(svg.animationsPaused() && svg.getCurrentTime() === 10)) { svg.pauseAnimations(); svg.setCurrentTime(10); stir(); }
    }
  }
  function move() {
    for (const [a, m] of moving) {
      if (is(a, 'playState') !== 'paused') moving.delete(a); // what it moved is gone
      else if (m.at <= now) { moving.delete(a); stir(); seen++; own.finish.value.call(a); } else if (m.at < Infinity) put(a, 'currentTime', m.from + (now - m.since) * m.rate);
    }
  }

  // ---------- letting it go on ----------

  const turn = () => new Promise((go) => { const { port1, port2 } = new Channel(); port1.onmessage = () => { port1.close(); go(); }; send.call(port2, 0); });
  const drawn = () => new Promise((go) => { frame(() => go()); });
  let never = null; const give = () => { never ||= [...waits].some((w) => w instanceof Worker || w instanceof SharedWorker) ? 'waited in vain for a worker' : 'never came to rest'; return false; };
  // What was set off is done: `calm` frames in a row in which nothing happened.
  async function quiet(calm) {
    const from = real();
    for (let n = 0; n < calm;) { const was = stirs; await turn(); await drawn(); await turn(); n = was === stirs && !busy() ? n + 1 : 0; if (n < calm && (never || real() - from > TOO_LONG)) return give(); }
    return true;
  }
  // Nor does anything change in real time, while the page's own stands still.
  let calmAt = -1;
  async function floor() {
    if (calmAt === moved && !busy()) return true;
    const [from, s, k, was] = [real(), stirs, made, looks()];
    while (busy() || real() - moved < FLOOR) { await drawn(); if (stirs !== s || made !== k || real() - from > TOO_LONG) return false; }
    if (looks() !== was) { moved = real(); return false; } calmAt = moved; return true;
  }
  const due = () => Math.min(...[...jobs.values(), ...moving.values()].map((j) => j.at));
  async function run(to) {
    now = Math.max(now, to); const was = stirs; move();
    for (const j of [...jobs.values()].filter((x) => x.at <= now).sort((a, b) => a.at - b.at || a.id - b.id)) {
      if (!jobs.has(j.id)) continue; if (j.every) j.at = now + j.every; else jobs.delete(j.id);
      moved = real(); try { j.fn.apply(window, j.args || [now]); } catch (e) { reportError(e); } await null;
    }
    await turn(); hold(); return (was === stirs && !busy()) || quiet(1);
  }
  function looks() {
    return [...roots].filter((root) => root.isConnected).flatMap((root) => [root === document ? document.documentElement.outerHTML : root.innerHTML,
      ...[...root.querySelectorAll('input, textarea, select')].map((el) => `${el.value} ${el.checked}`), ...[...root.querySelectorAll('canvas')].map((c) => { try { return c.toDataURL(); } catch { return made; } })]).join('\n');
  }
  // Does what goes on again and again change anything that can be seen?
  async function changesOn() { const was = looks(); for (const end = now + SOON; due() <= end;) if (!await run(due()) || looks() !== was) return true; return false; }
  async function come() {
    if (never) { await quiet(1); return false; }
    const from = now; let calm = now; let lost = 0; if (!await quiet(1)) return false;
    for (;;) {
      hold(); const ends = [...moving.values()].map((m) => m.at).filter((ms) => ms < Infinity); const next = due(); const over = now - from > LONG;
      if (ends.length ? Math.max(...ends) > from + LONG : over && next <= now + SOON && await changesOn()) return give();
      if (!ends.length && (over || next > calm + SOON)) {
        if (!over && next <= now + SOON && await changesOn()) { calm = now; continue; }
        const began = real(); const still = await floor(); hold(); if (still && ![...moving.values()].some((m) => m.at < Infinity)) return true;
        if ((lost += real() - began) > TOO_LONG) return give(); calm = now; continue;
      }
      const was = seen; if (!await run(next)) return false; if (seen !== was) calm = now;
    }
  }
  // One after the other: whoever asks while time goes on is answered after that.
  let line = Promise.resolve(); let going = 0;
  const next = (fn) => { going++; const p = line.then(fn).finally(() => { going--; }); line = p.catch(() => {}); return p; };
  const pass = (ms) => next(async () => { await quiet(1); hold(); const to = now + ms; while (due() <= to) await run(due()); now = to; move(); await quiet(1); });
  // `fn` becomes true, in real time and with the page's own standing still.
  async function until(fn, ms) { for (const from = real(); !fn();) { if (real() - from > ms) return false; await drawn(); } return true; }
  // The app starts: until something in the page asks for rest, its first timers are run here.
  async function started(fn) {
    for (const from = real(); !fn();) {
      if (real() - Math.max(from, moved) > 20_000) return false;
      if (going || !await quiet(2) || going || fn() || due() > now + SOON) await drawn(); else await run(due());
    }
    return true;
  }
  globalThis.flowTime = { rest: () => next(come), why: () => never, pass, person: () => pass(PERSON), until, started, turn, watch, atMost: (p, ms) => Promise.race([p, new Promise((go) => { set(go, ms); })]) };
}
