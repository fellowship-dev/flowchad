// read.mjs — what a page holds, all of it, for sides.mjs to hold two pages against each
// other. `eyes` runs inside the page, before the app, and leaves globalThis.flowEyes.
//
// Everything that is rendered is read: each element with its attributes and what it is
// now (value, checked, type, disabled, open), and the text between them, in shadow trees
// too. Left out, because it varies without anything being different, or shows elsewhere:
//   class, style                 what they do is in the picture. They are read to tell
//                                whether a press changed anything
//   id, nonce, data-test…        names for the code. What refers to an id is read as the
//                                element it leads to, and React's own ids as "made up"
//   data-hover, data-focus…      where the mouse and the keyboard are: read by itself
//   blob: addresses              made anew on each visit
//   a div or span with nothing   it only groups
//   display: none, head, script, style   not rendered
// Random numbers are the same on every visit; the time is clock.mjs's, which runs first.

export function eyes() {
  let seed = 1; const random = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; }; Math.random = random;
  const fill = (list) => { for (let i = 0; i < list.length; i++) list[i] = random() * 2 ** 32; return list; };
  Object.defineProperty(crypto, 'getRandomValues', { value: fill, configurable: true });
  Object.defineProperty(crypto, 'randomUUID', { value: () => '10000000-1000-4000-8000-100000000000'.replace(/[018]/g, (c) => (+c ^ (random() * 16 >> (+c / 4))).toString(16)), configurable: true });

  const closed = new WeakMap(); const attach = Element.prototype.attachShadow;
  Element.prototype.attachShadow = function (how) { const root = attach.call(this, how); closed.set(this, root); globalThis.flowTime.watch(root); return root; };
  const within = (el) => closed.get(el) || el.shadowRoot;
  const above = (n) => n.parentNode || n.host || null;
  const holds = (el, n) => { for (; n; n = above(n)) if (n === el) return true; return false; };
  const every = (root = document.documentElement) => { const out = []; const walk = (el) => { out.push(el); for (const c of within(el)?.children || []) walk(c); for (const c of el.children) walk(c); }; walk(root); return out; };
  const focused = () => { let el = document.activeElement; while (el && within(el)?.activeElement) el = within(el).activeElement; return el === document.body || el === document.documentElement ? null : el; };

  const tidy = (text) => (text ?? '').replace(/\s+/g, ' ').trim();
  const ROLES = { a: 'link', select: 'combobox', textarea: 'textbox', summary: 'summary' }; const TYPES = { checkbox: 'checkbox', radio: 'radio', button: 'button', submit: 'button', reset: 'button', image: 'button', range: 'slider', file: 'file' };
  const tagOf = (el) => el.tagName.toLowerCase();
  const roleOf = (el) => el.getAttribute('role') || (tagOf(el) === 'input' ? TYPES[el.type] || 'textbox' : ROLES[tagOf(el)] || tagOf(el));
  function nameOf(el) {
    const by = (el.getAttribute('aria-labelledby') || '').split(/\s+/).map((id) => id && el.getRootNode().getElementById?.(id)).filter(Boolean).map((x) => tidy(x.innerText)).join(' ');
    return tidy(el.getAttribute('aria-label') || by || (el.labels?.length && el.labels[0].innerText) || (tagOf(el) === 'select' || tagOf(el) === 'textarea' ? '' : el.innerText) || (roleOf(el) === 'button' && el.value) || el.getAttribute('alt') || el.getAttribute('placeholder') || el.getAttribute('title')).slice(0, 60);
  }
  const what = (el) => { const name = nameOf(el); return `${roleOf(el)}${name ? ` “${name}”` : ''}`; };

  const NOT = /^(head|script|style|link|meta|template|noscript)$/; const NAMES = /^(id|nonce|data-(test.*|cy|qa|hover|hovered|focus|focused|focus-visible))$/;
  const REFERS = /^(for|form|list|headers|popovertarget|aria-(labelledby|controls|describedby|owns|activedescendant|details|errormessage|flowto))$/;
  const MADE_UP = /:[rR][0-9a-z]*:|«[rR][0-9a-z]+»|_[rR]_[0-9a-z]+_/g;
  // The browser's own questions hold a page up until a person answers. Here they are written
  // down and answered at once: yes after a press, and before it no, as in the search for the
  // ways. What was said and the address are read as what the page as a whole has.
  const asked = []; let before = 0; let pressed = null;
  window.alert = (text = '') => { asked.push(`says “${tidy(String(text))}”`); };
  window.confirm = (text = '') => { asked.push(`asks “${tidy(String(text))}”`); return !!pressed; };
  window.prompt = (text = '', or = '') => { asked.push(`asks “${tidy(String(text))}”`); return pressed ? String(or) : null; };
  const [began] = location.href.split('#'); const address = () => (location.href.startsWith(began) ? location.href.slice(began.length) : location.pathname.split('/').at(-1) + location.search + location.hash);
  function hasOf(el, all) {
    const has = {}; if (el === document.documentElement) { if (address()) has.address = address(); if (asked.length && !all) has['message of the browser'] = asked.join(', '); } const named = (id) => { const to = el.getRootNode().getElementById?.(id); return to ? what(to) : 'nothing'; };
    for (const { name, value } of el.attributes) {
      if (all ? /^data-(hover|hovered|focus|focused|focus-visible)$/.test(name) : NAMES.test(name) || name === 'class' || name === 'style') continue;
      has[name] = all ? value : REFERS.test(name) ? value.split(/\s+/).map(named).join(', ') : value.replace(/url\(["']?#[^)]*\)/g, 'url(#)').replace(MADE_UP, 'made up').replace(/blob:\S+/g, 'blob:');
    }
    if (/^(input|textarea|select)$/.test(tagOf(el))) { has.value = el.type === 'file' ? String(el.files.length) : el.value; has.type = el.type; if (el.multiple) has.selected = [...(el.selectedOptions || [])].map((o) => o.value).join(', '); }
    const is = { checked: el.checked === true, indeterminate: el.indeterminate === true, disabled: el.matches(':disabled'), open: el.open === true || el.matches(':popover-open'), playing: el.paused === false };
    for (const [name, yes] of Object.entries(is)) if (yes) has[name] = ''; else delete has[name];
    if (all) has.scrolled = `${Math.round(el.scrollLeft)} ${Math.round(el.scrollTop)}`;
    return Object.fromEntries(Object.entries(has).sort(([a], [b]) => (a < b ? -1 : 1)));
  }

  // ---------- what can be pressed ----------

  const PRESS = 'a[href], button, input:not([type=hidden]), textarea, select, summary, [onclick], [contenteditable]:not([contenteditable=false]), [tabindex]:not([tabindex^="-"]), [role=button], [role=link], [role=option], [role^=menuitem], [role=tab], [role=switch], [role=checkbox], [role=radio], [role=treeitem]';
  // what listens for a press itself: told by the listeners it is given, or by the one React
  // leaves on whatever has an onClick. What listens for nearly everything passes it on.
  const told = new WeakMap(); const { addEventListener: listen, removeEventListener: leave } = EventTarget.prototype;
  EventTarget.prototype.addEventListener = function (type, ...more) { if (this instanceof Element) { if (!told.has(this)) told.set(this, new Set()); told.get(this).add(type); } return listen.call(this ?? window, type, ...more); };
  EventTarget.prototype.removeEventListener = function (type, ...more) { told.get(this)?.delete(type); return leave.call(this ?? window, type, ...more); };
  const DOWN = ['click', 'mousedown', 'pointerdown', 'mouseup', 'pointerup']; const answers = (el) => DOWN.some((type) => el[`on${type}`] || (told.get(el)?.has(type) && told.get(el).size < 20));
  const hand = (el) => getComputedStyle(el).cursor === 'pointer';
  const shown = (el) => el.getClientRects().length > 0 && getComputedStyle(el).visibility === 'visible';
  function pressable(el) {
    if (!shown(el)) return false; if (el.matches(PRESS)) return true;
    if (tagOf(el) === 'label') return !!TYPES[el.control?.type];
    if (el.closest(PRESS)) return false;
    // nothing else says that an element answers a press: the cursor does, where it starts,
    // and a listener, unless there are other things to press in it
    const up = above(el); if (hand(el) && !(up instanceof Element && hand(up))) return true;
    return holds(document.body, el) && el !== document.body && answers(el) && !el.querySelector(PRESS);
  }
  // By a name that is the same on every visit and on both sides. Every row counts.
  function pressables() {
    const times = new Map();
    return every().filter(pressable).map((el) => { const plain = `${roleOf(el)}:${nameOf(el)}`; const n = (times.get(plain) || 0) + 1; times.set(plain, n); return { el, key: n === 1 ? plain : `${plain} #${n}` }; });
  }
  // Where a press would land on it, scrolled no further than it needs; null when none would.
  function spot(el) {
    if (el.matches(':disabled, [aria-disabled=true]') || el.closest('[inert]')) return null;
    el.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' });
    const r = [...el.getClientRects()].find((x) => x.width >= 2 && x.height >= 2); if (!r) return null;
    const point = [r.left + r.width / 2, r.top + r.height / 2]; let top = document.elementFromPoint(...point);
    for (let root; top && (root = within(top)) && (root = root.elementFromPoint(...point)) && root !== top;) top = root;
    return top && (holds(el, top) || [...(el.labels || [])].some((l) => holds(l, top))) ? point : null;
  }
  function keep(fn) { // whatever it scrolls is put back
    const were = every().filter((el) => el.scrollHeight > el.clientHeight || el.scrollWidth > el.clientWidth).map((el) => [el, el.scrollLeft, el.scrollTop]);
    try { return fn(); } finally { for (const [el, left, top] of were) if (el.scrollLeft !== left || el.scrollTop !== top) el.scrollTo({ left, top, behavior: 'instant' }); }
  }

  // ---------- reading ----------

  // In order: { tag, what, depth, has } for an element, { text, depth } for words.
  function read({ reach = false } = {}) {
    const nodes = []; const full = []; const gaps = new Set(); const at = new Map(); const hands = new Set(every().filter(pressable)); const holder = focused();
    const walk = (el, depth) => {
      const tag = tagOf(el); const s = getComputedStyle(el); if (NOT.test(tag) || s.display === 'none') return;
      if (/^(iframe|object|embed|frame)$/.test(tag) && shown(el)) gaps.add('what is inside a frame of another page');
      const seen = s.visibility === 'visible'; const has = hasOf(el, false); if (hands.has(el) && !el.matches(PRESS) && tag !== 'label') has[hand(el) ? 'hand for a cursor' : 'listener for a press'] = '';
      full.push([tag, s.visibility, hasOf(el, true)]); let below = depth;
      if (el === holder || (seen && (!/^(div|span)$/.test(tag) || Object.keys(has).length))) { const node = { tag, what: hands.has(el) || /^(h\d|img|label)$/.test(tag) || el.hasAttribute('role') || el === holder ? what(el) : tag, depth, has }; at.set(el, nodes.length); nodes.push(node); below++; }
      let words = ''; const say = () => { const text = tidy(words); words = ''; if (!text) return; full.push(text); if (seen) nodes.push({ text: text.replace(MADE_UP, 'made up'), depth: below }); };
      for (const child of [...(within(el)?.childNodes || []), ...el.childNodes]) { if (child.nodeType === Node.TEXT_NODE) words += child.textContent; else if (child.nodeType === Node.ELEMENT_NODE) { say(); walk(child, below); } }
      say();
    };
    walk(document.documentElement, 0);
    const controls = [];
    // only now: to see whether a press would land, it is scrolled to
    if (reach) keep(() => { for (const { el, key } of pressables()) if (spot(el)) controls.push(key); else if (at.has(el) && !el.matches(':disabled')) nodes[at.get(el)].has['out of reach'] = ''; });
    // these two go on in real time, whatever the page's clock says
    const moves = every().some((el) => shown(el) && (tagOf(el) === 'img' ? /^data:image\/gif|\.gif([?#]|$)/i.test(el.currentSrc) : el.paused === false));
    return { nodes, controls, moves, gaps: [...gaps], full: JSON.stringify(full), keyboard: holder && { at: at.get(holder) ?? -1, what: what(holder) }, typing: !!holder && (holder.isContentEditable || tagOf(holder) === 'textarea' || (tagOf(holder) === 'input' && !TYPES[holder.type])) };
  }
  // The colours, places and sizes of everything that is drawn, as one text.
  const DRAWN = ['color', 'backgroundColor', 'backgroundImage', 'borderTopColor', 'borderRightColor', 'borderBottomColor', 'borderLeftColor', 'borderWidth', 'borderRadius', 'outlineColor', 'boxShadow', 'textShadow', 'textDecorationColor', 'fill', 'stroke', 'opacity', 'filter', 'fontSize', 'fontFamily', 'fontWeight', 'transform', 'content'];
  const drawn = () => JSON.stringify(every(document.body).filter(shown).map((el) => { const r = el.getBoundingClientRect(); return [r.left, r.top, r.width, r.height, ...[null, '::before', '::after', '::placeholder'].map((part) => { const s = getComputedStyle(el, part); return DRAWN.map((k) => s[k]); })]; }));

  // ---------- a press ----------

  let arrived = false; let left = null; let came = false;
  // asked of the window and, since a closed shadow tree is not told there, of the thing itself
  const arrive = (e) => { if (pressed && e.isTrusted && (e.currentTarget === pressed || e.composedPath().includes(pressed))) arrived = true; }; window.addEventListener('click', arrive, true);
  // a link out of the page is not followed, but it is known that it leads there
  window.addEventListener('click', (e) => { const a = pressed && !e.defaultPrevented && e.composedPath().find((x) => x instanceof Element && x.matches('a[href]')); if (a && !a.getAttribute('href').startsWith('#')) { left = a.getAttribute('href'); e.preventDefault(); } });
  const open = window.open; window.open = function (...args) { if (!pressed) return open.apply(this, args); left = String(args[0]); return null; };
  // Nor does the page's own script or a form take it away, or load it again: the same goes
  // for that. The two builds lie in folders of their own, so an address in there is told
  // from that folder on. A file that is only downloaded leaves the page where it is.
  const folder = new URL('.', location.href).href; const fromHere = (url) => (url.startsWith(folder) ? `./${url.slice(folder.length)}` : url);
  window.navigation?.addEventListener('navigate', (e) => { if (!pressed || !e.cancelable || e.destination.sameDocument || e.downloadRequest != null) return; left = e.navigationType === 'reload' ? 'this page again' : fromHere(e.destination.url); e.preventDefault(); });
  // A finger's press comes from the browser a moment after it was sent, unless the page
  // takes the touch for itself: then nothing more comes, and that is known too.
  for (const type of ['mouseup', 'click', 'pointercancel', 'touchstart', 'touchend']) window.addEventListener(type, (e) => { if (!e.isTrusted) return; if (/^touch/.test(type)) globalThis.flowTime.turn().then(() => { came ||= e.defaultPrevented; }); else came = true; }, true);
  // For 150 ms after a finger's press, by a clock of its own, the browser shows the thing as
  // held down, and then puts the pointer back on it: a mouse that went away before that
  // would still be there. So the press is over when nothing is held down any more.
  const tapped = () => globalThis.flowTime.until(() => came && !document.querySelector(':active'), 5000);
  // Where the mouse is off everything that can be pressed: the first such corner.
  function off() {
    const [w, h] = [innerWidth - 1, innerHeight - 1];
    const free = ([x, y]) => { for (let n = document.elementFromPoint(x, y); n; n = above(n)) if (n instanceof Element && pressable(n)) return false; return true; };
    return [[0, 0], [w, 0], [0, h], [w, h]].find(free) || [0, 0];
  }
  // How it is once it had its time. `all` adds the colours and sizes from top to bottom.
  async function now(all) {
    await globalThis.flowTime.rest(); const { nodes, full, keyboard, gaps } = read();
    return { nodes, full, keyboard, gaps, arrived, left, asked: asked.slice(before), drawn: all ? drawn() : null, c: keep(() => globalThis.flowMock.configuration()) };
  }
  // Everything up to the press: scrolled to, and how the page is then.
  async function ready(key, all) {
    const el = pressables().find((p) => p.key === key)?.el; if (el) spot(el); const was = await now(all); const point = el && spot(el); pressed = el; if (el) listen.call(el, 'click', arrive, true); before = asked.length; arrived = false; left = null; came = false; return { was, point };
  }
  // What was still due when it was read, and changes the page. The timers of some seconds
  // that mock.js holds go to the page's clock first, so that one there lets all of them come.
  const goesOn = () => { globalThis.flowMock.letTimeRun(); return globalThis.flowTime.goesOn(); };
  globalThis.flowEyes = { read, drawn, every, now, goesOn, ready, off, tapped, focus: () => pressed.focus({ preventScroll: true }) };
}
