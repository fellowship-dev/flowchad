// clock.mjs — the time inside a page, for sides.mjs. `clock` runs inside the page before
// anything else and leaves globalThis.flowTime. Time there stands still by itself and goes
// on only when it is told to, so what a page comes to does not hang on how busy the
// machine is that day: timers, frames, the time of day and animations all follow it.
//
// There is one rule about waiting, for every step, reading, picture and press: each has a
// second and a half of the page's time to come to something, the same on every page, so that
// two pages that do the same are read at the same moment. What is known to go on beside that
// clock (the page itself, a style sheet, a font, an image, the browser's own database, a
// key, a worker that was asked) is waited for, up to ten real seconds, and what is not known
// of has a quarter of a real second without a change. An animation without an end is held at
// one moment.
//
// Nothing is made of a page that still moves then, but it is known: `goesOn` says what was
// still due and changes the page, or null when nothing does. Timers and frames are let come
// to see that, since many an app has one that changes nothing.

export function clock(at) {
  const SOON = 1500; const LATER = 10_000; const FRAME = 16; // of the page's time
  const FLOOR = 250; const TOO_LONG = 10_000; // of real time
  const [set, frame, real] = [window.setTimeout.bind(window), window.requestAnimationFrame.bind(window), performance.now.bind(performance)];
  const Channel = MessageChannel; const { postMessage: send } = MessagePort.prototype;
  let now = 100; let made = 0; const jobs = new Map(); // a timer or a frame -> when, and what to do
  let stirs = 0; let moved = real(); const stir = () => { stirs++; moved = real(); }; const waits = new Set(); const roots = new Set([document]);

  // ---------- what the page is told of time ----------

  const add = (fn, due, args, every) => { const id = ++made; jobs.set(id, { id, fn: typeof fn === 'function' ? fn : () => (0, eval)(String(fn)), at: due, args, every }); return id; };
  window.setTimeout = (fn, ms, ...args) => add(fn, now + Math.max(1, +ms || 0), args);
  window.setInterval = (fn, ms, ...args) => { const every = Math.max(4, +ms || 0); return add(fn, now + every, args, every); };
  window.requestAnimationFrame = (fn) => add((...a) => fn(...a), (Math.floor(now / FRAME) + 1) * FRAME, null);
  if (window.scheduler?.postTask) { const post = scheduler.postTask.bind(scheduler); scheduler.postTask = (fn, { delay = 0, ...how } = {}) => (delay > 0 ? new Promise((go) => { add(go, now + delay, []); }).then(() => post(fn, how)) : post(fn, how)); }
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
  // A framework passes its own work on in messages to itself, which take no time of the page's.
  MessagePort.prototype.postMessage = function (...args) { stir(); return send.apply(this, args); };
  // A worker has its own time. It was asked when it was started and each time it is told
  // something, and may say more than it was asked for as long as it is there.
  const workers = new Set();
  const asks = (Kind) => Kind && new Proxy(Kind, { construct(target, args) { const w = new target(...args); waits.add(w); workers.add(w); for (const type of ['message', 'messageerror', 'error']) (w.port || w).addEventListener(type, () => { waits.delete(w); stir(); }); return w; } });
  const { postMessage: ask, terminate } = Worker.prototype; window.Worker = asks(Worker); window.SharedWorker = asks(window.SharedWorker);
  Worker.prototype.postMessage = function (...args) { waits.add(this); stir(); return ask.apply(this, args); }; Worker.prototype.terminate = function () { waits.delete(this); workers.delete(this); stir(); return terminate.call(this); };
  // A style sheet from a file of its own, which React waits for before it shows anything
  // new. The window is not told of these, the document is.
  const files = new Set(); for (const type of ['load', 'error']) document.addEventListener(type, (e) => { if (files.delete(e.target)) stir(); }, true);
  const fetched = 'link[rel~=stylesheet]:not([disabled]), link[rel=preload][as=style]:not([media])';
  const note = (n) => { if (n instanceof Element) for (const el of [n, ...n.querySelectorAll(fetched)]) if (el.matches(fetched) && !el.sheet) files.add(el); };
  const changes = new MutationObserver((list) => { stir(); for (const { addedNodes } of list) addedNodes.forEach(note); }); const watch = (root) => { roots.add(root); changes.observe(root, { subtree: true, childList: true, attributes: true, characterData: true }); }; watch(document);
  const busy = () => document.readyState !== 'complete' || waits.size > 0 || [...files].some((el) => el.isConnected && !el.sheet) || document.fonts.status === 'loading' || [...document.images].some((i) => !i.complete && i.loading !== 'lazy');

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
  for (const key of ['pause', 'finish', 'cancel']) does(key, stir); does('play', take);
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
      else if (m.at <= now) { moving.delete(a); stir(); own.finish.value.call(a); } else if (m.at < Infinity) put(a, 'currentTime', m.from + (now - m.since) * m.rate);
    }
  }

  // ---------- letting it go on ----------

  const turn = () => new Promise((go) => { const { port1, port2 } = new Channel(); port1.onmessage = () => { port1.close(); go(); }; send.call(port2, 0); });
  const drawn = () => new Promise((go) => { frame(() => go()); });
  let stuck = false; // something took longer than ten real seconds: it is not waited for again
  // What was set off is done: `calm` frames in a row in which nothing happened.
  async function quiet(calm) {
    const from = real();
    for (let n = 0; n < calm;) { const was = stirs; await turn(); await drawn(); await turn(); n = was === stirs && !busy() ? n + 1 : 0; if (n < calm && (stuck ||= real() - from > TOO_LONG)) return false; }
    return true;
  }
  // Nor does anything change in real time, while the page's own stands still.
  let calmAt = -1;
  async function floor() {
    if (stuck || (calmAt === moved && !busy())) return true;
    const [from, s, k, was] = [real(), stirs, made, looks()];
    while (busy() || real() - moved < FLOOR) { await drawn(); if (stirs !== s || made !== k) return false; if (real() - from > TOO_LONG) return (stuck = true); }
    if (looks() !== was) { moved = real(); return false; } calmAt = moved; return true;
  }
  const first = () => [...jobs.values(), ...moving.values()].reduce((a, b) => (b.at < a.at ? b : a), { at: Infinity }); const due = () => first().at;
  async function run(to) {
    now = Math.max(now, to); const was = stirs; move();
    for (const j of [...jobs.values()].filter((x) => x.at <= now).sort((a, b) => a.at - b.at)) {
      if (!jobs.has(j.id)) continue; if (j.every) j.at = now + j.every; else jobs.delete(j.id);
      moved = real(); try { j.fn.apply(window, j.args || [now]); } catch (e) { reportError(e); } await null;
    }
    await turn(); hold(); if (was !== stirs || busy()) await quiet(1);
  }
  // What watches for a thing to come into view is told a frame later: two, and it was.
  async function on(ms) { await quiet(2); hold(); const to = now + ms; while (due() <= to) await run(due()); now = to; move(); await quiet(1); }
  function looks() {
    return [...roots].filter((root) => root.isConnected).flatMap((root) => [root === document ? document.documentElement.outerHTML : root.innerHTML,
      ...[...root.querySelectorAll('input, textarea, select')].map((el) => `${el.value} ${el.checked}`), ...[...root.querySelectorAll('*')].flatMap((el, i) => (el.scrollLeft || el.scrollTop ? `${i}: ${el.scrollLeft} ${el.scrollTop}` : [])), ...[...root.querySelectorAll('canvas')].map((c) => { try { return c.toDataURL(); } catch { return made; } })]).join('\n');
  }
  async function come() {
    for (const from = real(); ;) {
      await on(SOON); const were = moving.size;
      // an animation that began meanwhile, as one page moving into another, has its time too
      if (await floor()) { hold(); if (moving.size <= were) return; }
      stuck ||= real() - from > TOO_LONG;
    }
  }
  // What is seen to move, or has a time of its own, is told at once. All else is let come:
  // each thing once at least, and what comes again and again for ten seconds.
  async function goesOn() {
    const moves = () => ([...moving.values()].some((m) => m.rate && m.at < Infinity) ? 'an animation that was not over'
      : [...moving.values()].some((m) => m.rate) || [...roots].some((r) => r.querySelector('svg [repeatCount=indefinite], svg [repeatDur=indefinite]')) ? 'an animation without an end' : null);
    if (workers.size) return 'a worker that may still say something'; if (stuck) return 'something that never paused'; if (moves()) return moves();
    const was = looks(); const from = now; const end = now + LATER; const left = [...jobs.values()].filter((j) => j.at > end).sort((a, b) => a.at - b.at); const secs = (ms) => `${+(ms / 1000).toFixed(1)} s`;
    const after = async (to) => { const j = first(); const what = j.every ? `a timer every ${secs(j.every)}` : j.args ? `a timer due in ${secs(j.at - from)}` : 'something done frame by frame'; await run(to); return moves() || looks() !== was ? what : null; };
    while (due() <= end) { const what = await after(due()); if (what) return what; }
    for (const j of left) if (jobs.has(j.id)) { const what = await after(j.at); if (what) return what; }
    return null;
  }
  // One after the other: whoever asks while time goes on is answered after that.
  let line = Promise.resolve(); let going = 0;
  const next = (fn) => { going++; const p = line.then(fn).finally(() => { going--; }); line = p.catch(() => {}); return p; };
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
  globalThis.flowTime = { rest: () => next(come), goesOn: () => next(goesOn), pass: (ms) => next(() => on(ms)), until, started, turn, watch, atMost: (p, ms) => Promise.race([p, new Promise((go) => { set(go, ms); })]) };
}
