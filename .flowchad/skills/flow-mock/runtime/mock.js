// mock.js — runs inside the mocked app, before the app's own code. It answers
// the app's server calls, says which states the page is in, and works the page
// one step at a time. The host page and the checker both use this one.
//
// installMock({
//   reads, writes    { name: (data) => answer }; throw fault('CODE') to refuse
//   always           { name: (data) => answer } answered at once: not explored
//   requests         { '/path': answer } for the app's own fetches
//   network          askedWith(routes) from http.js, for an app that asks its server
//                    with fetch(): which call above each request is
//   data             () => the store, part of what tells two configurations apart
//   scenarios        { id: () => void } sets the store up
//   onPage           () => is the flow's page on screen?
//   hidden           () => what the app has going on that no screen shows and the
//                    next step depends on: writes that still wait for a reload
//   chrome           selector: around the flow, not part of it
//   notice           selector: one passing message, such as a toast
//   gone             selector: on its way out, so not on screen
//   regions          { name: { 'flow.state': (see) => boolean } }
// })
//
// The page is a gallery in Playwright's sense (playwright.dev/docs/test-components,
// version 1.62 on): nothing is shown until `window.mount({ story, props })` is called,
// and `window.unmount()` takes it down. The app's entry.js hands over how to show the
// app with `mock.gallery({ render, unmount })`.
//
//   story    the id of a scenario: how the made-up server is set up
//   props    { steps, still, auto }, all of them optional:
//            steps  the way to a state, as the check found it; given, the page stays
//                   there until the person does something
//            still  time stands still and nothing moves, for a check or a picture
//            auto   without steps, the server answers by itself (the default)
//
// mount resolves once the steps are done, and rejects on an unknown story, a second
// mount in one visit (go to the page again instead) or a step that went wrong. A
// sandboxed frame cannot be called into: its host puts the same { story, props } in
// the frame's name, and the page mounts that on its own ({} is the first story).

export const fault = (code) => new Error(code);

// What an app written before `mock.gallery` is told, here and by scripts/gallery.mjs, which reads this line.
const UPGRADE = 'A mockup written before `mock.gallery` has to move its opening code into `mock.gallery({ render })`: see flow-mock/references/setup.md, "Upgrading an older mockup".';

// All that is known to tell one configuration from another. Whatever decides what
// the next step does has to be in here: two moments with one key count as one.
export const keyOf = ({ on, screen, asking, time, reads, data, focus, hidden }) => JSON.stringify([on, screen, asking, time, reads, data, focus, hidden]);

const FAIL_WINDOW = 60; // ms without a new try before a failing call counts as given up
const SLOW = 1500; // timers from here on are passing time, not work in progress
const TOO_LONG = 30_001; // and past here nobody waits for them

export function installMock(config) {
  // what window.mount was asked for; `sent` to a state, even when that is the first one
  let asked = { steps: [], auto: true, still: false }; let sent = false;

  // ---------- what a sandboxed frame may not have ----------

  const memory = () => {
    const kept = new Map();
    return { getItem: (k) => kept.get(String(k)) ?? null, setItem: (k, v) => void kept.set(String(k), String(v)), removeItem: (k) => void kept.delete(String(k)), clear: () => kept.clear(), key: (i) => [...kept.keys()][i] ?? null, get length() { return kept.size; } };
  };
  let boxed = false; try { void window.localStorage; } catch { boxed = true; }
  // A closed frame may not submit forms, and then not even the event is sent. The
  // app only wants the event: send it, when the browser's own checks let it through.
  if (boxed) window.addEventListener('click', (e) => {
    const b = e.target.closest?.('button, input'); if (e.defaultPrevented || b?.type !== 'submit' || !b.form) return;
    e.preventDefault();
    if (b.form.noValidate || b.form.reportValidity()) b.form.dispatchEvent(new SubmitEvent('submit', { bubbles: true, cancelable: true, submitter: b }));
  });
  // Always in memory: what one visit left behind must not change the next.
  for (const name of ['localStorage', 'sessionStorage']) Object.defineProperty(window, name, { value: memory(), configurable: true });
  let cookies = '';
  Object.defineProperty(document, 'cookie', { get: () => cookies, set: () => {}, configurable: true });

  const loud = [];
  const complain = (text) => { if (loud.includes(text)) return; loud.push(text); console.error(`flow-mock: ${text}`); changed(); };
  const ask = config.network?.({ call, onPage: () => config.onPage(), complain });
  window.fetch = async (input, init) => {
    const url = new URL(typeof input === 'string' ? input : input.url ?? String(input), 'https://app.invalid');
    const key = Object.keys(config.requests || {}).find((k) => url.pathname.endsWith(k));
    if (key !== undefined) return new Response(JSON.stringify(config.requests[key]), { headers: { 'content-type': 'application/json' } });
    if (ask) return ask(input, init);
    complain(`The page asked for ${url.pathname}, which nothing answers`);
    throw new TypeError('Failed to fetch');
  };
  // (a library that only asks whether it may make code out of text is told no, and goes on)
  document.addEventListener('securitypolicyviolation', (e) => e.blockedURI !== 'eval' && complain(`The page tried to reach ${e.blockedURI}`));
  window.addEventListener('error', (e) => { if (e.message) complain(`Script error: ${e.message}`); });
  window.addEventListener('unhandledrejection', (e) => complain(`Unhandled: ${e.reason?.message || e.reason}`));

  // ---------- the keyboard ----------

  // A page inside another may not take the keyboard before the person touches it, and
  // then the browser ignores the app's own focus(). An app depends on it: a message
  // goes when its field is left, a list closes when it never got the keyboard. So the
  // app is told that it has it, and gets it for real with the first touch. And two
  // apps side by side share one keyboard: that the other one took it is not told,
  // or a press on one side would change the other.
  if (window.parent !== window) {
    const { focus, blur } = HTMLElement.prototype; const real = () => Object.getOwnPropertyDescriptor(Document.prototype, 'activeElement').get.call(document);
    let held = null; let quiet = false;
    const tell = (el, types, relatedTarget) => types.forEach((type, i) => el?.dispatchEvent(new FocusEvent(type, { bubbles: !!i, composed: true, relatedTarget })));
    const move = (to) => {
      const now = document.activeElement; if (now === to) return; const from = now === document.body ? null : now;
      held = document.body; tell(from, ['blur', 'focusout'], to); held = to ?? document.body; tell(to, ['focus', 'focusin'], from);
    };
    Object.defineProperty(document, 'activeElement', { get: () => (held?.isConnected ? held : held ? document.body : real()), configurable: true });
    HTMLElement.prototype.focus = function (options) {
      if (held === null || document.hasFocus()) { if (held !== null) give(); focus.call(this, options); if (real() === this) return; }
      if (this.isConnected && !this.matches(':disabled') && (this.tabIndex >= 0 || this.hasAttribute('tabindex')) && this.getClientRects().length) move(this);
    };
    HTMLElement.prototype.blur = function () { if (held === this) move(null); else if (held === null) blur.call(this); };
    // what the app was told becomes true, without telling it again
    const give = () => {
      const el = held?.isConnected && held !== document.body ? held : null; quiet = true;
      if (el) focus.call(el, { preventScroll: true }); else if (real() instanceof HTMLElement) blur.call(real());
      quiet = false; if (!el || real() === el) held = null; // else it was too early
    };
    for (const type of ['pointerdown', 'pointerup', 'mousedown', 'keydown']) window.addEventListener(type, (e) => { if (e.isTrusted && held !== null) give(); }, true);
    for (const type of ['focus', 'focusin', 'blur', 'focusout']) window.addEventListener(type, (e) => {
      if (!e.isTrusted) return;
      if (quiet || (/blur|out/.test(type) && !document.hasFocus())) { e.stopImmediatePropagation(); return; }
      if (type === 'focus' && held !== null && e.target instanceof HTMLElement) { const left = held === e.target || held === document.body ? null : held; held = null; tell(left, ['blur', 'focusout'], e.target); }
    }, true);
  }

  // ---------- time ----------

  // Short timers run as they are and are counted, so that "nothing is going on"
  // can be known. Slow ones, such as a message's few seconds, wait to be told
  // that time passed whenever `holdTime` is on.
  const native = { set: window.setTimeout.bind(window), clear: window.clearTimeout.bind(window) };
  let holdTime = true; // until a story is mounted that lets it run
  const short = new Set(); const slow = new Map(); const went = new Map(); let made = 0; // went: the timers that were held -> what they run as
  // The clock stands still while time is held: an app that takes the time of day
  // into account, as a message does that was pointed at, would differ by the second.
  // (sides.mjs brings a clock of its own, scripts/clock.mjs, which stands still by itself)
  const RealDate = window.Date; let clock = holdTime && !globalThis.flowTime ? RealDate.now() : null; let behind = 0; const began = clock;
  const now = () => clock ?? RealDate.now() - behind;
  window.Date = new Proxy(RealDate, { construct: (d, args, as) => Reflect.construct(d, args.length ? args : [now()], as), apply: () => new RealDate(now()).toString(), get: (d, key) => (key === 'now' ? now : Reflect.get(d, key)) });
  window.setTimeout = (fn, ms = 0, ...args) => {
    if (typeof fn !== 'function' || ms > TOO_LONG) return native.set(fn, ms, ...args);
    if (ms >= SLOW && holdTime) { const id = `slow-${++made}`; slow.set(id, { run: () => fn(...args), ms }); changed(); return id; }
    const id = native.set(() => { short.delete(id); fn(...args); }, ms);
    if (ms < SLOW) short.add(id);
    return id;
  };
  window.clearTimeout = (id) => { if (slow.delete(id)) return; const to = went.get(id) ?? id; short.delete(to); native.clear(to); };
  const passTime = () => { const due = [...slow.values()].sort((a, b) => a.ms - b.ms); slow.clear(); if (due.length) { if (clock !== null) clock += due.at(-1).ms; else behind -= due.at(-1).ms; } for (const t of due) t.run(); };
  // The person took over: what was held runs its usual time from now.
  const letTimeRun = () => { holdTime = false; if (clock !== null) { behind = RealDate.now() - clock; clock = null; } for (const [id, t] of slow) { slow.delete(id); went.set(id, window.setTimeout(t.run, t.ms)); } };

  // ---------- the made-up server ----------

  let auto = false; let calls = 0;
  const pending = []; const outcomes = {}; let lastWrite = null; const latest = {}; let failed = false;
  const failing = new Map(); // name -> { error, until }
  const copy = (x) => (x === undefined ? undefined : JSON.parse(JSON.stringify(x)));

  function call(name, data) {
    const kind = config.always?.[name] ? 'always' : config.reads[name] ? 'read' : config.writes[name] ? 'write' : null;
    if (kind === 'always') return Promise.resolve(copy(config.always[name](data)));
    return new Promise((resolve, reject) => {
      const c = { id: ++calls, name, kind, data: copy(data), resolve, reject };
      if (kind === 'write' && sending) { tries.set(sending, c); c.outcome = 'waiting'; }
      if (!kind) {
        // Off the flow's page the app may ask for anything: it just waits.
        if (config.onPage()) complain(`The page called ${name}, which nothing answers`);
        return;
      }
      const f = failing.get(name);
      if (f) { f.until = performance.now() + FAIL_WINDOW; reject(f.error); return; } // a retry of a call that fails
      pending.push(c); changed();
      if (auto) answerSoon(c);
    });
  }
  const answerSoon = (c) => { c.soon = true; native.set(() => { if (pending.includes(c)) answer(c); }, 500); };
  const take = (which) => {
    const i = pending.findIndex((c) => c === which || c.name === which);
    if (i < 0) throw new Error(`no call to ${which} is waiting`);
    return pending.splice(i, 1)[0];
  };
  // the form a write was sent from, and how that last try went
  const tries = new WeakMap(); let sending = null;
  document.addEventListener('submit', (e) => { const form = e.target; sending = form; if (!tries.has(form)) tries.set(form, { outcome: 'not sent' }); native.set(() => { if (sending === form) sending = null; }, 1000); }, true);
  const note = (c, outcome) => { c.outcome = outcome; outcomes[c.name] = outcome; failed ||= outcome === 'failed'; if (c.kind === 'write') { lastWrite = { name: c.name, outcome, id: c.id }; latest[c.name] = c.id; } changed(); };
  function answer(which) {
    const c = take(which);
    try { const r = copy(config[`${c.kind}s`][c.name](c.data)); note(c, 'answered'); c.resolve(r); } catch (e) { note(c, 'failed'); c.reject(e); }
  }
  // The call fails, and so does every retry, until the app stops trying.
  function fail(which, code = 'INTERNAL_ERROR') {
    const c = take(which); const f = { error: fault(code), until: performance.now() + FAIL_WINDOW };
    if (c.kind === 'read') {
      failing.set(c.name, f);
      const watch = () => (performance.now() < f.until ? native.set(watch, 20) : (failing.delete(c.name), changed()));
      native.set(watch, 20);
    }
    note(c, 'failed'); c.reject(f.error);
  }

  // ---------- what is on screen ----------

  const all = (selector, root = document) => [...root.querySelectorAll(selector)];
  const drawn = (el) => {
    if (config.gone && el.closest(config.gone)) return false;
    const r = el.getBoundingClientRect(); const s = getComputedStyle(el);
    return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none';
  };
  const words = (el) => (el.innerText ?? el.textContent ?? '').replace(/\s+/g, ' ').trim();
  const causes = new WeakMap(); // a passing message -> the write it came after
  const notices = () => (config.notice ? all(config.notice).filter(drawn) : []);

  const see = {
    on: () => config.onPage(),
    all: (selector) => all(selector).filter(drawn),
    sees: (selector, text) => all(selector).some((el) => drawn(el) && (text === undefined || words(el).includes(text))),
    outcome: (name) => outcomes[name],
    tried: (selector) => tries.get(all(selector).find(drawn))?.outcome, // how the last try of this very form went
    waiting: (name) => pending.some((c) => c.name === name),
    lastWrite: () => lastWrite,
    // passing messages that came after a write, newest last; `old` once the same was tried again
    notices: () => notices().map((el) => ({ text: words(el), after: causes.get(el)?.name, outcome: causes.get(el)?.outcome, old: latest[causes.get(el)?.name] !== causes.get(el)?.id, at: causes.get(el)?.at })).sort((a, b) => a.at - b.at),
  };
  // Every state that claims the page as it is, by region. One each is right.
  const states = () => Object.fromEntries(Object.entries(config.regions).map(([name, rules]) => [name, Object.keys(rules).filter((id) => rules[id](see))]));

  // ---------- working the page ----------

  const ROLES = { A: 'link', BUTTON: 'button', SELECT: 'combobox', TEXTAREA: 'textbox', INPUT: 'textbox' };
  const CONTROLS = 'a[href], button, input, textarea, select, [role=button], [role=link], [role=option], [role=menuitem], [role=tab], [role=switch], [role=checkbox]';
  function nameOf(el) {
    const by = el.getAttribute('aria-labelledby');
    const label = el.getAttribute('aria-label') || (by && by.split(/\s+/).map((id) => document.getElementById(id)).filter(Boolean).map(words).join(' ')) || (el.labels?.length && words(el.labels[0])) || words(el) || el.getAttribute('placeholder') || el.getAttribute('title') || '';
    return label.replace(/\s+/g, ' ').trim().slice(0, 60);
  }
  function reachable(el) {
    if (el.matches(':disabled, [aria-disabled=true]') || el.closest('[inert]') || !drawn(el)) return false;
    el.scrollIntoView({ block: 'nearest', behavior: 'instant' }); // a page that scrolls smoothly would not be there yet
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return false; // there for a screen reader only
    const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return !!top && (el.contains(top) || top.contains(el));
  }
  // What a person can use now, by a name that is the same in every visit. Rows of
  // one list run the same code, so the first usable row stands for all of them.
  function controls({ everyRow = false } = {}) {
    const found = []; const named = new Map(); const rowOf = new Map();
    for (const el of all(CONTROLS)) {
      if ((config.chrome && el.closest(config.chrome)) || el.closest('[aria-hidden=true]') || !reachable(el)) continue;
      const row = el.closest('li, [role=option]'); const list = row?.parentElement;
      if (!everyRow && row) {
        if (row.getAttribute('aria-selected') === 'true') continue;
        if (!rowOf.has(list)) rowOf.set(list, row); else if (rowOf.get(list) !== row) continue;
      }
      const role = el.getAttribute('role') || ROLES[el.tagName]; const plain = `${role}:${nameOf(el)}`;
      const n = (named.get(plain) || 0) + 1; named.set(plain, n);
      found.push({ key: n === 1 ? plain : `${plain} #${n}`, role, el, popup: el.getAttribute('aria-expanded') !== null, typed: role === 'textbox' || (el.tagName === 'INPUT' && !/^(checkbox|radio|button|submit)$/.test(el.type)) });
    }
    return found;
  }
  const control = (key) => controls({ everyRow: true }).find((c) => c.key === key)?.el || null;

  // What the next step could depend on, and what a person would read.
  function snapshot() {
    const seen = []; const texts = new Set();
    const walk = (node) => {
      if (node.nodeType === Node.TEXT_NODE) { const t = node.textContent.replace(/\s+/g, ' ').trim(); if (t) { seen.push(t); texts.add(t); } return; }
      if (node.nodeType !== Node.ELEMENT_NODE || /^(SCRIPT|STYLE|HEAD|svg)$/i.test(node.tagName) || (config.notice && node.matches(config.notice))) return;
      const s = getComputedStyle(node);
      if (s.display === 'none' || s.visibility === 'hidden' || (config.gone && node.matches(config.gone))) return;
      const role = node.getAttribute('role');
      const marks = [(role !== 'presentation' && role !== 'none' && role) || (/^(A|BUTTON|INPUT|UL|H\d)$/.test(node.tagName) ? node.tagName.toLowerCase() : ''), node.disabled && 'off', node.getAttribute('aria-busy') === 'true' && 'busy', node.getAttribute('aria-invalid') === 'true' && 'invalid', node.getAttribute('aria-expanded') === 'true' && 'open', node.getAttribute('data-slot') === 'skeleton' && 'skeleton', node.tagName === 'INPUT' && `=${node.value}`, node.tagName === 'FORM' && tries.has(node) && `form, ${tries.get(node).outcome}`].filter(Boolean);
      if (marks.length) seen.push(`<${marks.join(' ')}>`);
      for (const child of node.childNodes) walk(child);
    };
    walk(document.body);
    // Two messages that say the same are one, or failing forever would never repeat.
    const said = [...new Set(see.notices().map((n) => `${n.text} (after ${n.after}${n.old ? ', before the last try' : ''})`))].sort();
    for (const el of notices()) texts.add(words(el));
    return { screen: [...seen, ...said.map((t) => `message: ${t}`)].join('\n'), texts: [...texts] };
  }

  // A press that goes down on a control and never becomes a click of it: the page
  // moved it away in between, and the person has to press again.
  let pressed = null;
  document.addEventListener('pointerdown', (e) => { const el = e.isTrusted && e.target.closest?.(CONTROLS); pressed = el ? { el, name: nameOf(el) } : null; }, true);
  document.addEventListener('click', (e) => { if (pressed?.el.contains(e.target)) pressed = null; }, true);

  function configuration() {
    const lost = pressed?.name ?? null; pressed = null;
    const { screen, texts } = snapshot();
    const waiting = pending.map((c) => c.name).sort(); const time = slow.size > 0;
    // Who waits for which of them is for `hidden` to say, not for their order.
    const asking = pending.map((c) => JSON.stringify([c.name, c.data])).sort();
    // Where the keyboard is decides what Escape does, as soon as something is open.
    const open = see.sees('[role=dialog], [role=alertdialog], [role=listbox], [role=menu]'); const at = document.activeElement;
    const focus = open && at && at !== document.body ? `${at.getAttribute('role') || ROLES[at.tagName] || at.tagName}:${at.matches(CONTROLS) ? nameOf(at) : ''}` : null;
    const hidden = config.onPage() && config.hidden ? config.hidden() : null;
    const reads = Object.entries(outcomes).filter(([name]) => config.reads[name]).sort();
    return {
      on: config.onPage(), states: states(), screen, texts, waiting, time, outcomes: { ...outcomes }, failed, lost, loud: [...loud],
      controls: controls().map(({ key, role, popup, typed }) => ({ key, role, popup, typed })),
      open, focus, hidden,
      // How a write ended is on screen or it is not; keeping it here would hide that it is not.
      key: keyOf({ on: config.onPage(), screen, asking, time, reads, data: config.data(), focus, hidden }),
      aged: clock === null ? 0 : clock - began, // how long the page has been open, by its own clock
    };
  }

  // Nothing is going on: no change for a few frames, no short timer, no retry. Where the
  // checker holds the time itself it knows more, such as an animation's end: ask there.
  function settled(limit = 3000) {
    if (globalThis.flowTime) return globalThis.flowTime.rest();
    const start = performance.now(); let calm = 0; let last = changes;
    return new Promise((done) => {
      const look = () => {
        calm = last === changes && !short.size && !failing.size ? calm + 1 : 0; last = changes;
        if (calm >= 5) return done(true);
        if (performance.now() - start > limit) return done(false);
        requestAnimationFrame(look);
      };
      requestAnimationFrame(look);
    });
  }

  const press = (el, type, more = {}) => el.dispatchEvent(new (type.startsWith('pointer') ? PointerEvent : MouseEvent)(type, { bubbles: true, cancelable: true, composed: true, button: 0, detail: 1, pointerId: 1, pointerType: 'mouse', isPrimary: true, view: window, ...more }));
  function click(el) {
    const r = el.getBoundingClientRect(); const at = { clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 };
    press(el, 'pointerdown', { ...at, buttons: 1 }); press(el, 'mousedown', { ...at, buttons: 1 }); el.focus?.();
    press(el, 'pointerup', at); press(el, 'mouseup', at); el.click();
  }
  function fill(el, text) {
    el.focus();
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value').set.call(el, text);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  }
  // Off to another tab and back, as the page is told of it. Many apps load again then.
  function comeBack() {
    const told = (hidden) => { Object.defineProperty(document, 'hidden', { value: hidden, configurable: true }); Object.defineProperty(document, 'visibilityState', { value: hidden ? 'hidden' : 'visible', configurable: true }); window.dispatchEvent(new Event(hidden ? 'blur' : 'focus')); document.dispatchEvent(new Event('visibilitychange', { bubbles: true })); };
    told(true); told(false); delete document.hidden; delete document.visibilityState;
  }
  const need = (key) => { const el = control(key); if (!el) throw new Error(`"${key}" cannot be used here`); return el; };
  // The steps that need no real mouse or keyboard, for the checker too.
  const server = { answer: (s) => answer(s.call), fail: (s) => fail(s.call), time: passTime, return: comeBack };
  async function perform(step) {
    if (server[step.do]) server[step.do](step);
    else if (step.do === 'click') click(need(step.control));
    else if (step.do === 'fill') for (const [key, text] of Object.entries(step.values)) fill(need(key), text);
    else if (step.do === 'escape') (document.activeElement || document.body).dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true }));
    else if (step.do === 'outside') click(document.elementFromPoint(2, 2));
    else throw new Error(`unknown step "${step.do}"`);
    return settled();
  }

  // ---------- telling the host page ----------

  let changes = 0; let telling = false; let busy = true;
  function changed() {
    changes++;
    if (telling || window.parent === window) return;
    telling = true;
    requestAnimationFrame(() => { telling = false; window.parent.postMessage({ flowMock: 'now', busy, on: config.onPage(), states: states(), waiting: pending.filter((c) => !c.soon).map((c) => c.name), loud, trouble }, '*'); });
  }
  let trouble = null;
  window.addEventListener('message', (e) => {
    if (e.source !== window.parent || !e.data?.flowMock) return;
    const { flowMock: what, call: name } = e.data;
    if (what === 'answer' || what === 'fail') { try { letTimeRun(); server[what]({ call: name }); } catch { /* it was just answered */ } }
  });
  new MutationObserver((list) => {
    if (config.notice) for (const el of all(config.notice)) if (!causes.has(el)) causes.set(el, { ...lastWrite, at: ++made });
    if (list.length) changed();
  }).observe(document, { subtree: true, childList: true, attributes: true, characterData: true });

  // An opened list takes the focus and hands it on a moment later, with nothing else to see.
  for (const moved of ['focusin', 'focusout']) document.addEventListener(moved, changed, true);

  async function start() {
    if (asked.still) {
      const s = document.createElement('style'); s.textContent = '*, *::before, *::after { animation: none !important; transition: none !important; caret-color: transparent !important; scroll-behavior: auto !important; -webkit-tap-highlight-color: transparent !important; }';
      (document.head || document.documentElement).append(s);
    }
    await settled();
    // What the app put off while it started is no part of the flow: let it run.
    passTime(); await settled();
    try { for (const step of asked.steps) await perform(step); } catch (e) { trouble = e.message; }
    // Playwright's mount returns #root. An app that draws the whole document has none:
    // its root is then the document's own element.
    if (!document.getElementById('root')) document.documentElement.id = 'root';
    busy = false; mock.ready = true; auto = asked.auto && !asked.still;
    // A visit that was sent nowhere goes on by itself; one that was sent to a
    // state stays there until the person does something.
    if (auto && !sent) for (const c of pending) answerSoon(c);
    // (the checker's presses are real ones too, and for it time stands still)
    if (!asked.still) document.addEventListener('pointerdown', (e) => { if (e.isTrusted) letTimeRun(); }, { capture: true });
    changed();
  }

  // ---------- the gallery ----------

  function gallery({ render, unmount = () => {} }) {
    let mounted = false;
    // what can go wrong at once: a story that is not there, a second one, an app that throws
    const begin = ({ story, props } = {}) => {
      if (!Object.hasOwn(config.scenarios, story ?? '')) throw new Error(`Unknown story: ${story}. The stories are the scenarios: ${Object.keys(config.scenarios).join(', ')}`);
      if (mounted) throw new Error('This mockup mounts one story a visit: go to the page again for another');
      mounted = true; sent = !!props?.steps;
      asked = { ...asked, ...props, steps: props?.steps ?? [] };
      config.scenarios[story]();
      if (!asked.still && !sent) letTimeRun();
      render();
    };
    const finish = async () => { await start(); if (trouble) throw new Error(`The story did not get where it was sent: ${trouble}`); };
    window.mount = async (params) => { begin(params); await finish(); };
    window.unmount = async () => { await unmount(); };
    // What a host page sent in the frame's name is mounted now. An app that throws stops
    // the page's own script, as it would without a mockup; the host is told by changed().
    let carried = null; try { carried = JSON.parse(window.name); } catch { /* not in a host page */ }
    if (!carried || typeof carried !== 'object') return null;
    begin({ story: Object.keys(config.scenarios)[0], ...carried });
    return finish().catch(() => {});
  }

  const mock = {
    gallery,
    start() { throw new Error(UPGRADE); }, // how a mockup was opened before `gallery`
    call, config, loud, hurry: () => asked.still || busy || failing.size > 0,
    letTimeRun, configuration, controls, control, settled, perform, states, lastWrite: () => lastWrite,
    // for runtime/react-query.js: how many calls were made, and letting go of some
    made: () => calls,
    forget: (ids) => { for (const id of ids) { const i = pending.findIndex((c) => c.id === id); if (i >= 0) { pending.splice(i, 1); changed(); } } },
    ready: false,
    get trouble() { return trouble; }, // why a visit did not get where it was sent
  };
  globalThis.flowMock = mock;
  return mock;
}
