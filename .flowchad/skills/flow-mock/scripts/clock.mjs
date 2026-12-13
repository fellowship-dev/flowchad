// clock.mjs — the time inside a page, for sides.mjs. `clock` runs inside the page before
// anything else and leaves globalThis.flowTime. Time there stands still by itself and goes
// on only when it is told to, so what a page comes to does not hang on how busy the
// machine is that day: timers, frames, the time of day and animations all follow it.
//
// There is one meaning of "at rest", used for every step, reading, picture and press:
//   - nothing is under way: the page itself, a style sheet, a font, an image, the browser's
//     own database, a message a script sent to itself
//   - nothing is due within a second and a half, or what is due again and again changes
//     nothing that can be seen
//   - every animation that has an end is at its end
//   - the page was the same in two frames in a row
// An animation without an end is held at one fixed moment, the same on every visit. A page
// that still changes by itself after four seconds never comes to rest.

export function clock(at) {
  const SOON = 1500; const LONG = 4000; const FRAME = 16; const TOO_LONG = 10_000; // the last one in real time
  const [set, frame, real] = [window.setTimeout.bind(window), window.requestAnimationFrame.bind(window), performance.now.bind(performance)];
  const Channel = MessageChannel; const { postMessage: send, start, close } = MessagePort.prototype;
  let now = 100; let made = 0; const jobs = new Map(); // a timer or a frame -> when, and what to do
  let stirs = 0; let seen = 0; const waits = new Set(); const roots = new Set([document]);

  // ---------- what the page is told of time ----------

  const add = (fn, due, args, every) => { const id = ++made; jobs.set(id, { id, fn: typeof fn === 'function' ? fn : () => (0, eval)(String(fn)), at: due, args, every }); return id; };
  window.setTimeout = (fn, ms, ...args) => add(fn, now + Math.max(1, +ms || 0), args);
  window.setInterval = (fn, ms, ...args) => { const every = Math.max(4, +ms || 0); return add(fn, now + every, args, every); };
  window.requestAnimationFrame = (fn) => add((...a) => fn(...a), (Math.floor(now / FRAME) + 1) * FRAME, null);
  window.requestIdleCallback = (fn) => add(fn, now + 1, [{ didTimeout: false, timeRemaining: () => 50 }]);
  for (const name of ['clearTimeout', 'clearInterval', 'cancelAnimationFrame', 'cancelIdleCallback']) window[name] = (id) => void jobs.delete(id);
  Object.defineProperty(performance, 'now', { value: () => now, configurable: true });
  Object.defineProperty(document.timeline, 'currentTime', { get: () => now, configurable: true });
  const stamps = new WeakMap(); Object.defineProperty(Event.prototype, 'timeStamp', { get() { if (!stamps.has(this)) stamps.set(this, now); return stamps.get(this); }, configurable: true });
  const Real = window.Date; const day = () => at + Math.floor(now);
  window.Date = new Proxy(Real, { construct: (d, args, as) => Reflect.construct(d, args.length ? args : [day()], as), apply: () => new Real(day()).toString(), get: (d, key) => (key === 'now' ? day : Reflect.get(d, key)) });

  // to scroll smoothly is to move in real time
  for (const on of [Element.prototype, window]) for (const name of ['scroll', 'scrollTo', 'scrollBy', 'scrollIntoView']) {
    const go = on[name]; if (go) on[name] = function (...args) { return go.apply(this, args.map((a) => (a?.behavior === 'smooth' ? { ...a, behavior: 'instant' } : a))); };
  }

  // ---------- what goes on beside it ----------

  const wait = (what, ends) => { waits.add(what); let open = true; const done = () => { if (open) { open = false; waits.delete(what); stirs++; } }; ends(done); return what; };
  const events = (...types) => function (fn, self, args) { const it = fn.apply(self, args); return wait(it, (done) => types.forEach((type) => it.addEventListener(type, done))); };
  const promise = (fn, self, args) => { const it = fn.apply(self, args); return it instanceof Promise ? wait(it, (done) => it.then(done, done)) : it; };
  const around = (on, how, names = on ? Object.getOwnPropertyNames(on) : []) => { for (const name of names) { const d = on && Object.getOwnPropertyDescriptor(on, name); if (typeof d?.value === 'function' && name !== 'constructor') Object.defineProperty(on, name, { ...d, value(...args) { return how(d.value, this, args); } }); } };
  around(IDBFactory.prototype, events('success', 'error', 'blocked'), ['open', 'deleteDatabase']); around(IDBDatabase.prototype, events('complete', 'abort'), ['transaction']);
  for (const type of ['SubtleCrypto', 'CacheStorage', 'Cache', 'Response', 'Blob']) around(window[type]?.prototype, promise);
  around(HTMLImageElement.prototype, promise, ['decode']); around(window, promise, ['createImageBitmap']);
  // A framework passes its own work on in messages to itself. On a busy machine one can be
  // long on its way, so it is known how many are: of those that somebody there listens to.
  const other = new WeakMap(); const ports = new Map(); // a port -> the messages on their way to it
  window.MessageChannel = new Proxy(Channel, { construct(target, args) {
    const c = new target(...args); const [a, b] = [c.port1, c.port2]; other.set(a, b); other.set(b, a);
    for (const port of [a, b]) port.addEventListener('message', () => { stirs++; const n = ports.get(port) - 1; if (n > 0) ports.set(port, n); else ports.delete(port); });
    return c;
  } });
  const open = new WeakSet();
  MessagePort.prototype.start = function () { open.add(this); return start.call(this); };
  MessagePort.prototype.close = function () { ports.delete(this); ports.delete(other.get(this)); open.delete(this); return close.call(this); };
  MessagePort.prototype.postMessage = function (...args) { const to = other.get(this); stirs++; if (to && (to.onmessage || open.has(to))) ports.set(to, (ports.get(to) || 0) + 1); return send.apply(this, args); };
  // A style sheet from a file of its own, which React waits for before it shows anything
  // new. The window is not told of these, the document is.
  const files = new Set(); for (const type of ['load', 'error']) document.addEventListener(type, (e) => { if (files.delete(e.target)) stirs++; }, true);
  const fetched = 'link[rel~=stylesheet]:not([disabled]), link[rel=preload][as=style]:not([media])';
  const note = (n) => { if (n instanceof Element) for (const el of [n, ...n.querySelectorAll(fetched)]) if (el.matches(fetched) && !el.sheet) files.add(el); };
  const changes = new MutationObserver((list) => { stirs++; seen++; for (const { addedNodes } of list) addedNodes.forEach(note); }); const watch = (root) => { roots.add(root); changes.observe(root, { subtree: true, childList: true, attributes: true, characterData: true }); }; watch(document);
  const busy = () => document.readyState !== 'complete' || waits.size > 0 || ports.size > 0 || [...files].some((el) => el.isConnected && !el.sheet) || document.fonts.status === 'loading' || [...document.images].some((i) => !i.complete && i.loading !== 'lazy');

  // ---------- animations ----------

  const moving = new Map(); const { play, pause } = Animation.prototype; const { animate } = Element.prototype;
  function take(a) {
    if (moving.has(a) || a.playState !== 'running' || (a.timeline && a.timeline !== document.timeline)) return a;
    const { endTime: end = 0, delay = 0, duration } = a.effect?.getComputedTiming() || {}; const rate = a.playbackRate; const from = a.currentTime ?? (rate < 0 ? end : 0);
    pause.call(a);
    if (end === Infinity) { a.currentTime = delay + (Number(duration) || 0) / 4; moving.set(a, { at: Infinity }); } else { a.currentTime = from; moving.set(a, { from, rate, since: now, at: now + Math.max(0, rate < 0 ? from : end - from) / (Math.abs(rate) || 1) }); }
    return a;
  }
  Element.prototype.animate = function (...args) { return take(animate.apply(this, args)); };
  Animation.prototype.play = function () { moving.delete(this); play.call(this); take(this); };
  Animation.prototype.pause = function () { moving.delete(this); pause.call(this); };
  function hold() {
    for (const root of roots) {
      for (const a of root.getAnimations()) take(a);
      // those inside a drawing have a clock of their own: ten seconds on, whatever ends has ended
      for (const svg of root.querySelectorAll('svg')) if (!svg.ownerSVGElement && svg.querySelector('animate, animateTransform, animateMotion, set') && !(svg.animationsPaused() && svg.getCurrentTime() === 10)) { svg.pauseAnimations(); svg.setCurrentTime(10); stirs++; }
    }
  }
  function move() {
    for (const [a, m] of moving) {
      if (a.playState !== 'paused') moving.delete(a); // the app ended it
      else if (m.at <= now) { moving.delete(a); stirs++; seen++; a.finish(); } else if (m.at < Infinity) a.currentTime = m.from + (now - m.since) * m.rate;
    }
  }

  // ---------- letting it go on ----------

  const turn = () => new Promise((go) => { const { port1, port2 } = new Channel(); port1.onmessage = () => { port1.close(); go(); }; send.call(port2, 0); });
  const drawn = () => new Promise((go) => { frame(() => go()); });
  // What was set off is done: `calm` frames in a row in which nothing happened.
  let still = -1;
  async function quiet(calm) {
    const from = real();
    for (let n = 0; n < calm;) { const was = stirs; await turn(); await drawn(); await turn(); n = was === stirs && !busy() ? n + 1 : 0; if (n < calm && real() - from > TOO_LONG) return false; }
    still = stirs; return true;
  }
  const due = () => Math.min(...[...jobs.values(), ...moving.values()].map((j) => j.at));
  async function run(to) {
    now = Math.max(now, to); const was = stirs; move();
    for (const j of [...jobs.values()].filter((x) => x.at <= now).sort((a, b) => a.at - b.at || a.id - b.id)) {
      if (!jobs.has(j.id)) continue; if (j.every) j.at = now + j.every; else jobs.delete(j.id);
      try { j.fn.apply(window, j.args || [now]); } catch (e) { reportError(e); } await null;
    }
    await turn(); hold(); return (was === stirs && !busy()) || quiet(1);
  }
  const looks = () => [document.documentElement.outerHTML, ...[...document.querySelectorAll('canvas')].map((c) => { try { return c.toDataURL(); } catch { return made; } })].join('\n');
  // Does what goes on again and again change anything that can be seen?
  async function changesOn() { const was = looks(); for (const end = now + SOON; due() <= end;) if (!await run(due()) || looks() !== was) return true; return false; }
  let never = false;
  async function come() {
    if (never) { await quiet(1); return false; }
    const from = now; let calm = now; if (!await quiet(2)) return !(never = true);
    for (;;) {
      hold();
      if (due() > now + SOON) { if (still === stirs) return true; if (!await quiet(2)) break; continue; }
      if (due() > calm + SOON || now - from > LONG) { if (!await changesOn()) { if (!await quiet(2)) break; return true; } if (now - from > LONG) break; calm = now; continue; }
      const was = seen; if (!await run(due())) break; if (seen !== was) calm = now;
    }
    return !(never = true);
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
      if (real() - from > 20_000) return false;
      if (going || !await quiet(2) || going || fn() || due() > now + SOON) await drawn(); else await run(due());
    }
    return true;
  }
  globalThis.flowTime = { rest: () => next(come), pass, until, started, turn, watch, atMost: (p, ms) => Promise.race([p, new Promise((go) => { set(go, ms); })]) };
}
