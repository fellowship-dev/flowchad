// apart.mjs — two builds of one page in one file, with no frame around either, for
// one-file.mjs. `apart` runs inside the page: it shows one build at a time as the page
// itself, over a slim bar with the states and the switch Today / The fix.
//
// A frame gives an app a window of its own and takes it all away at once. Here the app has
// the page's own window, so the books are kept: what a run adds to the window, the document,
// the clock and the built-in objects is known, and goes before the next run starts. A switch
// is a fresh start of the other build, walked to the state that was picked. The app's way to
// the page around it (parent, top, location) is handed to it by name, so the real host never
// hears from the app, and a reload of the app is a fresh start here and not one of the page,
// which a host may serve only once.
//
// Not kept apart: what one-file.mjs warns of by name; a promise of the browser's own that an
// ended run still waits for, such as a picture being decoded; and what else a browser keeps
// for a page that is not on it, such as the way back through its history.

export function apart({ data: DATA, html: HTML, files: FILES, contents: CONTENTS, app: APP }) {
  const NAMES = { before: 'Today', after: 'The fix' };
  const root = document.documentElement; const { head } = document;
  const native = {
    setTimeout: window.setTimeout.bind(window), clearTimeout: window.clearTimeout.bind(window), setInterval: window.setInterval.bind(window), clearInterval: window.clearInterval.bind(window),
    raf: window.requestAnimationFrame.bind(window), unraf: window.cancelAnimationFrame.bind(window),
    add: EventTarget.prototype.addEventListener, remove: EventTarget.prototype.removeEventListener,
    MutationObserver, ResizeObserver, MessageChannel,
  };
  const listen = (target, type, fn, options) => native.add.call(target, type, fn, options);
  const getter = (proto, name) => Object.getOwnPropertyDescriptor(proto, name).get;

  // ---------- where the app stands ----------

  // <html> is as high as the app's screen and holds what is fixed in it, <body> scrolls in
  // it, and the bar hangs below. So the app's screen ends where the bar begins.
  const BAR = 52; let barHeight = BAR;
  const frame = document.createElement('style');
  frame.textContent = `html { --flow-bar: ${BAR}px; --flow-vh: calc((100dvh - var(--flow-bar)) / 100); height: calc(100dvh - var(--flow-bar)) !important; min-height: 0 !important; max-height: none !important; margin: 0 !important; transform: translate(0) !important; overflow: hidden !important; }
    body { position: relative; box-sizing: border-box !important; height: 100% !important; min-height: 0 !important; max-height: none !important; overflow: auto; }`;
  head.append(frame);
  const host = document.createElement('flow-bar'); const shadow = host.attachShadow({ mode: 'open' });
  // written into the rule it is no change to the document, which an app may watch
  const shape = () => frame.sheet.cssRules[0].style.setProperty('--flow-bar', `${barHeight}px`);

  // ---------- the books ----------

  let run = null; // the run whose code is at work; null between two, and then nothing is taken on
  const alive = (r) => r && r === run;
  const fromBar = (e) => e.relatedTarget === host || e.target === host || e.composedPath().includes(host);
  const captures = (options) => !!(typeof options === 'object' && options ? options.capture : options);

  EventTarget.prototype.addEventListener = function (type, fn, options) {
    const r = run; if (!r) return undefined; const target = this ?? window;
    if (!fn || (typeof fn !== 'function' && typeof fn !== 'object')) return native.add.call(target, type, fn, options);
    const capture = captures(options); const { once, passive, signal } = typeof options === 'object' && options ? options : {}; if (signal?.aborted) return undefined;
    if (!r.listeners.has(target)) r.listeners.set(target, new Map());
    const of = r.listeners.get(target); const key = `${type} ${capture}`; if (!of.has(key)) of.set(key, new Map());
    const known = of.get(key); if (known.has(fn)) return undefined;
    const heard = function (e) {
      if (!alive(r) || fromBar(e)) return undefined;
      if (once) { known.delete(fn); native.remove.call(target, type, heard, capture); }
      return typeof fn === 'function' ? fn.call(this, e) : fn.handleEvent(e);
    };
    known.set(fn, heard); if (signal) listen(signal, 'abort', () => { if (known.get(fn) === heard) known.delete(fn); });
    if (!(target instanceof Node) || target === document || target === root || target === head) r.undo.push(() => native.remove.call(target, type, heard, capture));
    return native.add.call(target, type, heard, { capture, ...(passive === undefined ? {} : { passive }), ...(signal ? { signal } : {}) });
  };
  EventTarget.prototype.removeEventListener = function (type, fn, options) {
    const target = this ?? window; const known = run?.listeners.get(target)?.get(`${type} ${captures(options)}`); const heard = known?.get(fn);
    if (heard) known.delete(fn);
    return native.remove.call(target, type, heard ?? fn, options);
  };

  const timer = (set, clear, again) => function (fn, ...more) {
    const r = run; if (!r || typeof fn !== 'function') return 0;
    const id = set((...args) => { if (!again) r.timers.delete(id); if (alive(r)) fn(...args); }, ...more);
    r.timers.set(id, clear); return id;
  };
  window.setTimeout = timer(native.setTimeout, native.clearTimeout);
  window.setInterval = timer(native.setInterval, native.clearInterval, true);
  window.clearTimeout = window.clearInterval = (id) => { run?.timers.delete(id); native.clearTimeout(id); };
  // (frames and idle calls have numbers of their own)
  const turns = (set, clear) => { const due = new Map(); return [
    (fn, ...more) => { const r = run; if (!r) return 0; const id = set((...args) => { due.delete(id); if (alive(r)) fn(...args); }, ...more); due.set(id, r); r.undo.push(() => { if (due.delete(id)) clear(id); }); return id; },
    (id) => { due.delete(id); clear(id); }]; };
  [window.requestAnimationFrame, window.cancelAnimationFrame] = turns(native.raf, native.unraf);
  if (window.requestIdleCallback) [window.requestIdleCallback, window.cancelIdleCallback] = turns(window.requestIdleCallback.bind(window), window.cancelIdleCallback.bind(window));
  if (window.scheduler?.postTask) { const post = scheduler.postTask.bind(scheduler); scheduler.postTask = (fn, how) => { const r = run; return post(() => (alive(r) ? fn() : undefined), how); }; }

  for (const name of ['MutationObserver', 'ResizeObserver', 'IntersectionObserver', 'PerformanceObserver', 'ReportingObserver']) {
    if (window[name]) window[name] = new Proxy(window[name], { construct(made, [fn, ...more], as) {
      const r = run; const o = Reflect.construct(made, [function (...args) { if (alive(r)) fn.apply(this, args); }, ...more], as);
      r?.undo.push(() => o.disconnect()); return o;
    } });
  }
  // What stays open by itself, and how it is closed.
  const CLOSE = { MessageChannel: (c) => { for (const port of [c.port1, c.port2]) { port.onmessage = null; port.close(); } }, Worker: (w) => w.terminate(), BroadcastChannel: (c) => c.close(), WebSocket: (s) => s.close(), EventSource: (s) => s.close(), XMLHttpRequest: (x) => x.abort(), AudioContext: (a) => a.close() };
  for (const [name, close] of Object.entries(CLOSE)) if (window[name]) window[name] = new Proxy(window[name], { construct(made, args, as) { const o = Reflect.construct(made, args, as); if (run) run.undo.push(() => close(o)); else close(o); return o; } });
  const match = window.matchMedia.bind(window); window.matchMedia = (query) => { const list = match(query); run?.undo.push(() => { list.onchange = null; }); return list; };
  MediaQueryList.prototype.addListener = function (fn) { if (fn) this.addEventListener('change', fn); }; MediaQueryList.prototype.removeListener = function (fn) { this.removeEventListener('change', fn); };

  // ---------- the app's screen and its keyboard ----------

  const own = (object, name, get, set = () => {}) => Object.defineProperty(object, name, { get, set, configurable: true, enumerable: true });
  const inner = getter(window, 'innerHeight'); own(window, 'innerHeight', () => inner.call(window) - barHeight);
  const seen = getter(VisualViewport.prototype, 'height'); own(VisualViewport.prototype, 'height', function () { return seen.call(this) - barHeight; });
  const [wide, high] = ['clientWidth', 'clientHeight'].map((n) => getter(Element.prototype, n)); const full = getter(HTMLElement.prototype, 'offsetWidth');
  own(Element.prototype, 'clientWidth', function () { return this === root ? window.innerWidth - (full.call(document.body) - wide.call(document.body)) : wide.call(this); });
  own(Element.prototype, 'clientHeight', function () { return this === root ? window.innerHeight : high.call(this); });
  // what scrolls in a frame is the document, and here it is <body>
  for (const name of ['scrollTop', 'scrollLeft', 'scrollHeight', 'scrollWidth']) { const { get, set } = Object.getOwnPropertyDescriptor(Element.prototype, name); const on = (el) => (el === root ? document.body : el); own(Element.prototype, name, function () { return get.call(on(this)); }, set && function (v) { set.call(on(this), v); }); }
  for (const name of ['scrollX', 'pageXOffset']) own(window, name, () => document.body.scrollLeft);
  for (const name of ['scrollY', 'pageYOffset']) own(window, name, () => document.body.scrollTop);
  window.scrollTo = window.scroll = (...to) => document.body.scrollTo(...to); window.scrollBy = (...by) => document.body.scrollBy(...by);

  // As in a frame nobody has touched: the app may not take the keyboard, and is not told
  // that it has it. runtime/mock.js knows what to do then.
  const { focus } = HTMLElement.prototype; const { hasFocus } = Document.prototype; const active = getter(Document.prototype, 'activeElement');
  HTMLElement.prototype.focus = function (options) { if (run?.touched) focus.call(this, options); };
  // (Chrome's select() takes the keyboard as well)
  for (const { prototype } of [HTMLInputElement, HTMLTextAreaElement]) { const { select } = prototype; prototype.select = function () { if (run?.touched) select.call(this); else try { this.setSelectionRange(0, this.value.length); } catch { /* a field with no selection */ } }; }
  Document.prototype.hasFocus = function () { return !!run?.touched && hasFocus.call(this); };
  own(Document.prototype, 'activeElement', function () { const at = active.call(this); return at === host ? document.body : at; });
  for (const type of ['pointerdown', 'mousedown', 'keydown']) listen(window, type, (e) => { if (run && e.isTrusted && !fromBar(e)) run.touched = true; }, true);
  // A link out of the mockup goes nowhere.
  listen(window, 'click', (e) => {
    if (e.defaultPrevented || fromBar(e)) return; const a = e.target.closest?.('a[href], area[href]');
    if (a && !a.getAttribute('href').startsWith('#')) { e.preventDefault(); if (run) wentAway(run); }
  });

  // ---------- its style sheets ----------

  // A height said as a share of the screen is a share of the app's screen.
  const ofScreen = (text) => text.replace(/url\([^)]*\)|"[^"]*"|'[^']*'|(-?(?:\d*\.)?\d+)[dsl]?vh\b/gi, (all, n) => (n === undefined ? all : `calc(var(--flow-vh) * ${n})`));
  const restyle = (style) => { if (!/\d[dsl]?vh/i.test(style.cssText)) return; const to = ofScreen(style.cssText); if (to !== style.cssText) style.cssText = to; };
  const measured = new WeakSet(); const measure = (rules) => { for (const rule of rules) { if (rule.style && !(rule instanceof CSSFontFaceRule)) restyle(rule.style); if (rule.cssRules) measure(rule.cssRules); } };
  // The margin of <body> would stand outside what scrolls, so it goes inside: put back and
  // taken anew when the app's own sheets change, since they may have another.
  let moved = null; const SIDES = ['top', 'right', 'bottom', 'left'];
  function margins() {
    const { body } = document; if (!body) return;
    if (moved === body) for (const name of ['margin', ...SIDES.map((side) => `padding-${side}`)]) body.style.removeProperty(name);
    moved = null; const s = getComputedStyle(body); const of = (what, side) => parseFloat(s.getPropertyValue(`${what}-${side}`)) || 0;
    if (!SIDES.some((side) => of('margin', side) > 0)) return;
    const sizes = SIDES.map((side) => of('margin', side) + of('padding', side)); SIDES.forEach((side, i) => body.style.setProperty(`padding-${side}`, `${sizes[i]}px`));
    body.style.setProperty('margin', '0', 'important'); moved = body;
  }
  const measureAll = () => { for (const sheet of document.styleSheets) if (sheet.ownerNode !== frame && !measured.has(sheet)) { measured.add(sheet); try { measure(sheet.cssRules); } catch { /* not ours to read */ } } margins(); };
  const { insertRule, replaceSync, replace } = CSSStyleSheet.prototype;
  CSSStyleSheet.prototype.insertRule = function (...args) { const at = insertRule.apply(this, args); measure([this.cssRules[at]]); return at; };
  CSSStyleSheet.prototype.replaceSync = function (text) { replaceSync.call(this, text); measure(this.cssRules); };
  CSSStyleSheet.prototype.replace = function (text) { return replace.call(this, text).then((sheet) => { measure(sheet.cssRules); return sheet; }); };

  // A style sheet of the build's own files: a strict host lets no address through, only a
  // <style>. It stands beside the link, which never gets its address, and goes with it. So a
  // link is given its address only once it is in the page and it is known what it is for: an
  // icon or a manifest goes without, as it does in a frame.
  const FILE = 'flow-file:'; const given = new WeakMap(); const links = new Map(); const { setAttribute } = Element.prototype;
  const fileOf = (name) => CONTENTS[FILES[(run ?? { key: shown }).key][name]]; const fetched = (link) => /\b(stylesheet|preload|modulepreload)\b/i.test(link.rel);
  const takes = (link, value) => { if (!run || (link.isConnected && fetched(link) && !String(value).startsWith(FILE))) return false; given.set(link, String(value)); return true; };
  Element.prototype.setAttribute = function (name, value) { if (this instanceof HTMLLinkElement && /^href$/i.test(name) && takes(this, value)) return; setAttribute.call(this, name, value); };
  const href = Object.getOwnPropertyDescriptor(HTMLLinkElement.prototype, 'href'); own(HTMLLinkElement.prototype, 'href', function () { return given.has(this) && !this.hasAttribute('href') ? given.get(this) : href.get.call(this); }, function (value) { if (!takes(this, value)) href.set.call(this, value); });
  function dress(link) {
    if (!given.has(link) || links.has(link)) return; const address = given.get(link); let style = null;
    if (!address.startsWith(FILE)) { if (fetched(link)) setAttribute.call(link, 'href', address); return; }
    if (/\bstylesheet\b/i.test(link.rel)) { style = document.createElement('style'); style.textContent = fileOf(address.slice(FILE.length)); if (link.media) style.media = link.media; link.after(style); }
    links.set(link, style); link.dispatchEvent(new Event('load')); // also where it is only fetched ahead: React shows nothing before that
  }
  const within = (node, q) => (node.nodeType !== 1 ? [] : [...(node.matches(q) ? [node] : []), ...node.querySelectorAll(q)]);
  new native.MutationObserver((list) => {
    // an app may render the whole document, and then takes away what is not its own
    if (!host.isConnected) root.append(host); if (!frame.isConnected) { head.prepend(frame); shape(); }
    for (const { type, target, addedNodes, removedNodes } of list) {
      if (type === 'attributes') { restyle(target.style); continue; }
      for (const n of removedNodes) for (const link of within(n, 'link')) if (!link.isConnected) { links.get(link)?.remove(); links.delete(link); }
      for (const n of addedNodes) { for (const link of within(n, 'link')) if (link.isConnected) dress(link); for (const el of within(n, '[style*="vh" i]')) restyle(el.style); }
    }
    if (list.some((m) => /^(STYLE|HEAD)$/.test(m.target.nodeName) || [...m.addedNodes].some((n) => within(n, 'style, link').length))) measureAll();
  }).observe(document, { subtree: true, childList: true, attributeFilter: ['style'] });

  // ---------- how the window was ----------

  // Every built-in object an app could write on, with what is on it. Nothing is read
  // through a getter: some of them refuse in a closed page.
  const kept = new Map(); const keep = (o) => { while (o && (typeof o === 'object' || typeof o === 'function') && !kept.has(o)) { kept.set(o, null); o = Object.getPrototypeOf(o); } };
  for (const name of Object.getOwnPropertyNames(window)) {
    const { value } = Object.getOwnPropertyDescriptor(window, name); if (value === window) continue;
    if (typeof value === 'function') { keep(value); keep(value.prototype); } else keep(value);
  }
  for (const o of [window, document, root, head, navigator, history, screen, screen.orientation, performance, window.visualViewport, document.fonts, window.crypto, window.crypto?.subtle, window.scheduler, window.customElements, [][Symbol.iterator](), new Map().entries(), new Set().entries(), (function* () {})(), (async () => {})]) keep(o);
  for (const o of kept.keys()) kept.set(o, new Map(Reflect.ownKeys(o).map((key) => [key, Object.getOwnPropertyDescriptor(o, key)])));
  const alike = (a, b) => Object.is(a.value, b.value) && a.get === b.get && a.set === b.set && a.writable === b.writable && a.enumerable === b.enumerable && a.configurable === b.configurable;
  const stuck = new Set(); // what could not be put back: it is said in the bar from then on
  function asItWas() {
    for (const [o, was] of kept) {
      for (const key of Reflect.ownKeys(o)) if (!was.has(key) && !Reflect.deleteProperty(o, key)) stuck.add(String(key));
      for (const [key, d] of was) { const is = Object.getOwnPropertyDescriptor(o, key); if ((!is || !alike(is, d)) && !Reflect.defineProperty(o, key, d)) stuck.add(String(key)); }
    }
  }
  const headWas = [...head.childNodes];
  const asked = location.hash.slice(1); const put = (url) => { try { history.replaceState(null, '', url); } catch { /* its address stays */ } };
  if (asked) put(location.href.split('#')[0]);
  const address = location.href;

  // ---------- one run ----------

  function bare() {
    if (document.documentElement !== root) document.documentElement.replaceWith(root);
    if (head.parentNode !== root) root.prepend(head);
    document.adoptedStyleSheets = []; for (const font of [...document.fonts]) document.fonts.delete(font);
    for (const node of [...head.childNodes]) if (!headWas.includes(node)) node.remove();
    if (headWas.some((node) => !node.isConnected)) { head.append(...headWas); shape(); }
    const body = document.createElement('body'); if (document.body) document.body.replaceWith(body); else head.after(body);
    for (const node of [...root.childNodes]) if (![head, body, host].includes(node)) node.remove();
    for (const { name } of [...root.attributes]) root.removeAttribute(name); for (const { name } of [...head.attributes]) head.removeAttribute(name);
    performance.clearMarks(); performance.clearMeasures(); links.clear(); asItWas(); if (location.href !== address || history.state !== null) put(address);
  }
  function end() {
    const r = run; if (!r) return; run = null;
    for (const undo of r.undo.reverse()) try { undo(); } catch { /* gone already */ }
    for (const [id, clear] of r.timers) clear(id);
    for (const o of kept.keys()) if (o instanceof EventTarget) for (let p = o; p; p = Object.getPrototypeOf(p)) for (const key of Object.getOwnPropertyNames(p)) if (/^on[a-z]+$/.test(key)) try { if (o[key]) o[key] = null; } catch { /* not a handler */ }
    for (const a of document.getAnimations()) if (a.effect?.target === root) a.cancel();
    bare();
  }

  function start(key, state) {
    bare(); // code of the run that ended may have gone on for a moment, as after its own reload
    const r = { key, state, listeners: new Map(), timers: new Map(), undo: [], touched: false, heard: false };
    const page = new DOMParser().parseFromString(HTML[key], 'text/html');
    run = r;
    for (const link of page.querySelectorAll('link')) { takes(link, link.getAttribute('href')); link.removeAttribute('href'); }
    for (const { name, value } of page.documentElement.attributes) setAttribute.call(root, name, value);
    const heads = [...page.head.childNodes].filter((n) => n.nodeType === 1 && n.nodeName !== 'TITLE'); head.append(...heads);
    document.title = page.title || DATA.title;
    const body = document.adoptNode(page.body); document.body.replaceWith(body);
    for (const link of document.querySelectorAll('link')) dress(link); for (const el of body.querySelectorAll('[style*="vh" i]')) restyle(el.style);
    measureAll();
    listen(body, 'scroll', () => { if (alive(r)) document.dispatchEvent(new Event('scroll', { bubbles: true })); });

    // What the runtime takes for the page around it. A message says who sent it, and only a
    // window or a port can be that: so it is a port.
    const around = new native.MessageChannel().port1; r.around = around;
    around.postMessage = (message) => { if (alive(r)) hear(r, message); };
    const real = window.location;
    const to = (url) => { if (!alive(r)) return; if (String(url).startsWith('#')) { real.hash = url; return; } const next = new URL(url, document.baseURI); if (next.href.split('#')[0] === real.href.split('#')[0]) real.hash = next.hash; else wentAway(r); };
    const place = { reload: () => { if (alive(r)) go(state, key); }, assign: to, replace: to, toString: () => real.href };
    for (const name of ['href', 'hash', 'search', 'pathname', 'host', 'hostname', 'port', 'protocol', 'origin']) Object.defineProperty(place, name, { get: () => real[name], set: (v) => { if (name === 'hash') real.hash = v; else if (name === 'href') to(v); else wentAway(r); }, enumerable: true });
    const hands = { parent: around, top: around, get location() { return place; }, set location(url) { to(url); },
      // `new URL('<a file of the build>', …)`, as one-file.mjs rewrote it
      File: function (name) { const text = fileOf(name); this.href = /\.css$/i.test(name) ? FILE + name : text; this.toString = () => this.href; } };
    const { path } = states.get(state);
    Object.defineProperty(window, 'name', { value: JSON.stringify(path ? { story: path.scenario, props: { steps: path.steps } } : {}), writable: true, configurable: true });
    const broken = (e) => { reportError(e); if (!r.heard && alive(r)) $('#says').replaceChildren(say('say bad', `${NAMES[key]} stopped before it showed a state. ${e?.message ?? e}`)); };
    try { APP[key].call(window, hands, place, around, around); } catch (e) { broken(e); }
    if (alive(r)) { document.dispatchEvent(new Event('DOMContentLoaded', { bubbles: true })); window.dispatchEvent(new Event('load')); }
    native.setTimeout(() => { if (alive(r) && bar.dataset.busy === 'yes' && !$('#says').firstChild) $('#says').replaceChildren(say('say bad', r.heard ? `${NAMES[key]} has not come to rest in ten seconds.` : `${NAMES[key]} has not said which state it is in. Nothing here shows that it is the one you picked.`)); }, 10_000);
  }

  // ---------- the bar ----------

  const el = (tag, cls, text) => { const x = document.createElement(tag); if (cls) x.className = cls; if (text) x.textContent = text; if (tag === 'button') x.type = 'button'; return x; };
  const WORDS = { same: 'Same', differs: 'Differs', moving: 'Still changing', unknown: 'Not compared' };
  const states = new Map(DATA.groups.flatMap((g) => g.states.map((s) => [s.id, s])));
  const ids = [...states.keys()]; const odd = ids.filter((id) => states.get(id).verdict !== 'same');

  shadow.innerHTML = `<style>
    :host { all: initial !important; position: fixed !important; top: 100% !important; left: 0 !important; right: 0 !important; z-index: 2147483647 !important; display: block !important; pointer-events: auto !important; }
    * { box-sizing: border-box; min-width: 0; } [hidden] { display: none !important; }
    #bar { --card: #fbfaf6; --ink: #23211b; --soft: #625e50; --line: #cdc9ba; --page: #e7e5dc; --on: #fbfaf6; --bad: #9a3412; --bad-soft: #fbe4d5; --mark: #0b5c50; --mark-soft: #cfe9e1; color-scheme: light; background: var(--card); color: var(--ink); font: 15px/1.25 system-ui, sans-serif; border-top: 3px solid var(--now); --now: var(--ink); padding-bottom: env(safe-area-inset-bottom); }
    @media (prefers-color-scheme: dark) { #bar { --card: #211f18; --ink: #edeadd; --soft: #aaa592; --line: #4a4638; --page: #15140f; --on: #211f18; --bad: #fdba8c; --bad-soft: #43230f; --mark: #8fe0cd; --mark-soft: #143f37; color-scheme: dark; } }
    #bar[data-side=after] { --now: var(--mark); }
    button { font: inherit; color: inherit; background: none; border: 0; border-radius: 8px; min-height: 44px; padding: 0 8px; cursor: pointer; touch-action: manipulation; -webkit-tap-highlight-color: transparent; }
    button:hover { background: var(--page); } button:disabled { opacity: .4; cursor: default; } :focus-visible { outline: 3px solid var(--now); outline-offset: -3px; }
    #line { display: flex; align-items: center; gap: 2px; height: 49px; padding: 0 4px; }
    .step { flex: none; width: 40px; font-size: 22px; line-height: 1; padding: 0; }
    #name { flex: 1 1 0; text-align: left; } #name b, #name small { display: block; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; } #name b { font-weight: 600; } #name small { font-size: 12.5px; color: var(--soft); } #name small:is(.differs, .moving) { color: var(--mark); } #name small:is(.unknown, .bad) { color: var(--bad); }
    #again { flex: none; padding: 0 12px; }
    @media (max-width: 680px) { #line #again { display: none; } #which button { padding: 0 9px !important; } .step { width: 34px; } #name { padding: 0 4px; min-height: 49px; } #name b { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; white-space: normal; font-size: 13.5px; line-height: 1.15; } #name small { font-size: 12px; line-height: 1.15; } }
    #which { flex: none; display: flex; margin-left: 4px; border: 1px solid var(--line); border-radius: 9px; overflow: hidden; }
    #which button { min-height: 42px; border-radius: 0; padding: 0 12px; white-space: nowrap; } #which button[aria-pressed=true] { background: var(--now); color: var(--on); font-weight: 600; cursor: default; }
    @media (min-width: 681px) { #name { flex: 0 1 auto; max-width: 70%; } #line .gap { flex: 1; } }
    .say { display: flex; align-items: center; gap: 8px; min-height: 45px; padding: 0 4px 0 12px; border-bottom: 1px solid var(--line); font-size: 14px; } .say p { flex: 1; margin: 0; } .say button { flex: none; min-width: 60px; border: 1px solid var(--line); min-height: 40px; } .say.bad { background: var(--bad-soft); color: var(--bad); }
    #list { position: absolute; bottom: 100%; left: 0; width: min(380px, 100vw); height: calc(100dvh - ${BAR}px); max-height: calc(100dvh - 100%); overflow-y: auto; overscroll-behavior: contain; background: var(--card); border-right: 1px solid var(--line); padding: 14px 8px 20px; }
    h1, h2, #list p { margin: 4px 8px; } h1 { font-size: 18px; line-height: 1.2; } h2 { margin-top: 16px; font-size: 14px; color: var(--soft); } #list p { font-size: 13px; color: var(--soft); } .tools { display: flex; gap: 8px; margin: 8px; } .tools button { flex: 1; border: 1px solid var(--line); }
    .state { display: flex; flex-wrap: wrap; align-items: center; gap: 2px 10px; width: 100%; text-align: left; padding: 8px; } .state span { flex: 1; } .state[aria-current=true] { background: var(--page); font-weight: 600; } .state small { flex-basis: 100%; font-weight: 400; color: var(--soft); font-size: 13px; } .state:not([aria-current=true]) small.same { display: none; }
    .chip { flex: none; font-style: normal; font-size: 12.5px; font-weight: 400; padding: 1px 8px; border-radius: 99px; background: var(--mark-soft); color: var(--mark); } .chip.moving { border: 1px dashed var(--mark); background: none; } .chip.unknown { background: var(--bad-soft); color: var(--bad); }
    summary { padding: 12px 8px; font-size: 13px; color: var(--soft); cursor: pointer; } pre { margin: 0 8px; white-space: pre-wrap; overflow-wrap: anywhere; font-size: 12px; }
  </style><div id="bar" role="region" aria-label="Two builds of one page"><div id="list" hidden></div><div id="stuck"></div><div id="says"></div><div id="line">
    <button type="button" class="step" id="back" aria-label="Previous state">‹</button><button type="button" id="name" aria-haspopup="true" aria-expanded="false" title="All states"><b></b><small></small></button><button type="button" class="step" id="on" aria-label="Next state">›</button><span class="gap"></span><button type="button" id="again">Start over</button>
    <span id="which" role="group" aria-label="Which build is on screen"></span></div></div>`;
  const $ = (q) => shadow.querySelector(q); const bar = $('#bar'); const list = $('#list');
  for (const [key, name] of Object.entries(NAMES)) { const b = el('button', '', name); b.dataset.show = key; b.onclick = () => { if (key !== shown) go(picked, key); }; $('#which').append(b); }
  // A press on the bar leaves the keyboard where the app has it.
  listen(bar, 'mousedown', (e) => { if (!e.target.closest('#list')) e.preventDefault(); });

  let picked = null; let shown = 'before'; let turn = 0; let part = null;
  function open(yes) { list.hidden = !yes; $('#name').setAttribute('aria-expanded', String(yes)); if (yes) list.querySelector('[aria-current=true]')?.scrollIntoView({ block: 'center' }); }
  const under = (text, cls = '') => { const s = $('#name small'); s.textContent = text; s.className = cls; };
  const found = (s) => under(`${WORDS[s.verdict]}. ${s.says}`, s.verdict);

  function go(id, key = shown) {
    end(); const mine = ++turn; picked = id; shown = key; part = null; const s = states.get(id);
    bar.dataset.side = key; bar.dataset.busy = 'yes'; bar.dataset.states = ''; $('#says').replaceChildren(); open(false);
    if (stuck.size) { bar.dataset.stuck = [...stuck].join(' '); $('#stuck').replaceChildren(say('say bad', `One build left something behind that the other can find (${[...stuck].slice(0, 3).join(', ')}). Open this file again to see one of them alone.`)); }
    $('#name b').textContent = s.name; found(s);
    for (const b of $('#which').children) b.setAttribute('aria-pressed', String(b.dataset.show === key));
    for (const b of list.querySelectorAll('.state')) b.setAttribute('aria-current', String(b.dataset.state === id));
    $('#back').disabled = id === ids[0]; $('#on').disabled = id === ids.at(-1);
    // What the last run had under way comes to its end first, with nothing left to write on.
    native.setTimeout(() => native.setTimeout(() => native.setTimeout(() => { if (mine === turn) start(key, id); }, 20), 0), 0);
  }

  const tell = (message) => { if (run) window.dispatchEvent(new MessageEvent('message', { data: message, source: run.around })); };
  const say = (cls, text, ...buttons) => { const d = el('div', cls); d.append(el('p', '', text)); for (const [label, does] of buttons) { const b = el('button', '', label); b.onclick = does; d.append(b); } return d; };
  function wentAway(r) { if (alive(r)) $('#says').replaceChildren(say('say', DATA.left, ['Start over', () => go(picked)])); }

  // The app's runtime says where it is, in the same words as to the page with two frames.
  function hear(r, m) {
    if (m?.flowMock !== 'now') return;
    r.heard = true; bar.dataset.busy = m.busy ? 'yes' : 'no'; if (m.busy) return;
    const lit = Object.values(m.states).flat(); bar.dataset.states = lit.join(' ');
    part ??= Object.keys(m.states).find((p) => m.states[p].includes(picked)) ?? null;
    const at = part && m.states[part][0];
    if (lit.includes(picked) || (!m.on && !part)) found(states.get(picked)); else if (part) under(`Now: ${states.get(at)?.name || 'another page'}`); else under('Did not come to this state', 'bad');
    const said = [];
    if (m.loud.length) said.push(say('say bad', `The mockup has a gap. ${m.loud[0]}`));
    if (m.trouble) said.push(say('say bad', `This state could not be reached. ${m.trouble}`));
    if (!m.on) said.push(say('say', DATA.left, ['Back to the page', () => tell({ flowMock: 'back' })]));
    else for (const call of m.waiting.slice(0, 2)) said.push(say('say', `Waiting for the server to ${DATA.calls[call] || call}`, ['Answer', () => tell({ flowMock: 'answer', call })], ['Fail', () => tell({ flowMock: 'fail', call })]));
    $('#says').replaceChildren(...said);
  }

  list.append(el('h1', '', DATA.title), el('p', '', DATA.sum));
  const tools = el('div', 'tools'); const again = el('button', '', 'Start over'); const next = el('button', '', 'Next difference'); next.disabled = !odd.length; tools.append(again, next); list.append(tools);
  for (const g of DATA.groups) {
    list.append(el('h2', '', g.name));
    for (const s of g.states) { const b = el('button', 'state'); b.dataset.state = s.id; b.append(el('span', '', s.name)); if (s.verdict !== 'same') b.append(el('i', `chip ${s.verdict}`, WORDS[s.verdict])); b.append(el('small', s.verdict, s.says)); b.onclick = () => go(s.id); list.append(b); }
  }
  for (const text of [...DATA.notes, DATA.compared, DATA.source]) list.append(el('p', '', text));
  for (const [text, whole] of DATA.notices) { const d = el('details'); d.append(el('summary', '', text), el('pre', '', whole)); list.append(d); }
  again.onclick = $('#again').onclick = () => go(picked);
  next.onclick = () => { const at = ids.indexOf(picked); go(odd.find((id) => ids.indexOf(id) > at) || odd[0]); };
  $('#back').onclick = () => go(ids[ids.indexOf(picked) - 1]); $('#on').onclick = () => go(ids[ids.indexOf(picked) + 1]);
  $('#name').onclick = () => open(list.hidden);
  listen(window, 'keydown', (e) => { if (e.key === 'Escape') open(false); });
  listen(window, 'pointerdown', (e) => { if (!list.hidden && !fromBar(e)) open(false); }, true);

  root.append(host);
  new native.ResizeObserver(() => {
    const h = bar.offsetHeight; if (!h || h === barHeight) return; barHeight = h; shape();
    if (run) { window.dispatchEvent(new Event('resize')); window.visualViewport?.dispatchEvent(new Event('resize')); }
  }).observe(bar);
  // the address may name a state, as it does for the page with two frames
  go(ids.find((id) => states.get(id).hash === asked) || odd[0] || ids[0]);
}
