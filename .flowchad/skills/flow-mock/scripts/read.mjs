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
// The time of day and random numbers are the same on every visit, so that a clock shows
// the same time on both sides.

export function eyes(at) {
  const Real = window.Date;
  window.Date = new Proxy(Real, { construct: (d, args, as) => Reflect.construct(d, args.length ? args : [at], as), apply: () => new Real(at).toString(), get: (d, key) => (key === 'now' ? () => at : Reflect.get(d, key)) });
  let seed = 1; const random = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; }; Math.random = random;
  const fill = (list) => { for (let i = 0; i < list.length; i++) list[i] = random() * 2 ** 32; return list; };
  Object.defineProperty(crypto, 'getRandomValues', { value: fill, configurable: true });
  Object.defineProperty(crypto, 'randomUUID', { value: () => '10000000-1000-4000-8000-100000000000'.replace(/[018]/g, (c) => (+c ^ (random() * 16 >> (+c / 4))).toString(16)), configurable: true });

  const closed = new WeakMap(); const attach = Element.prototype.attachShadow;
  Element.prototype.attachShadow = function (how) { const root = attach.call(this, how); closed.set(this, root); return root; };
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
  function hasOf(el, all) {
    const has = {}; const named = (id) => { const to = el.getRootNode().getElementById?.(id); return to ? what(to) : 'nothing'; };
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
  const shown = (el) => el.getClientRects().length > 0 && getComputedStyle(el).visibility === 'visible';
  function pressable(el) {
    if (!shown(el)) return false; if (el.matches(PRESS)) return true;
    if (tagOf(el) === 'label') return !!TYPES[el.control?.type];
    // nothing else says that an element answers a press: the cursor does, where it starts
    const up = above(el); const hand = (x) => getComputedStyle(x).cursor === 'pointer';
    return hand(el) && !(up instanceof Element && hand(up)) && !holds(document.body, el.closest(PRESS));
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
    const nodes = []; const full = []; const gaps = new Set(); const at = new Map(); const hands = new Set(pressables().map((p) => p.el)); const holder = focused();
    const walk = (el, depth) => {
      const tag = tagOf(el); const s = getComputedStyle(el); if (NOT.test(tag) || s.display === 'none') return;
      if (/^(iframe|object|embed|frame)$/.test(tag) && shown(el)) gaps.add('what is inside a frame of another page');
      const seen = s.visibility === 'visible'; const has = hasOf(el, false); if (hands.has(el) && !el.matches(PRESS) && tag !== 'label') has['a hand for a cursor'] = '';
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
    return { nodes, controls, gaps: [...gaps], full: JSON.stringify(full), keyboard: holder && { at: at.get(holder) ?? -1, what: what(holder) }, typing: !!holder && (holder.isContentEditable || tagOf(holder) === 'textarea' || (tagOf(holder) === 'input' && !TYPES[holder.type])) };
  }
  // The colours and sizes of everything that is drawn, as one text.
  const DRAWN = ['color', 'backgroundColor', 'backgroundImage', 'borderTopColor', 'borderRightColor', 'borderBottomColor', 'borderLeftColor', 'borderWidth', 'borderRadius', 'outlineColor', 'boxShadow', 'textShadow', 'textDecorationColor', 'fill', 'stroke', 'opacity', 'filter', 'fontSize', 'fontFamily', 'fontWeight', 'transform', 'content'];
  const drawn = () => JSON.stringify(every(document.body).filter(shown).map((el) => { const r = el.getBoundingClientRect(); return [r.width, r.height, ...[null, '::before', '::after', '::placeholder'].map((part) => { const s = getComputedStyle(el, part); return DRAWN.map((k) => s[k]); })]; }));

  // ---------- a press ----------

  let pressed = null; let arrived = false; let left = null;
  window.addEventListener('click', (e) => { if (pressed && e.isTrusted && e.composedPath().includes(pressed)) arrived = true; }, true);
  // a link out of the page is not followed, but it is known that it leads there
  window.addEventListener('click', (e) => { const a = pressed && !e.defaultPrevented && e.composedPath().find((x) => x instanceof Element && x.matches('a[href]')); if (a && !a.getAttribute('href').startsWith('#')) { left = a.getAttribute('href'); e.preventDefault(); } });
  const open = window.open; window.open = function (...args) { if (!pressed) return open.apply(this, args); left = String(args[0]); return null; };
  const now = () => { const { nodes, full, keyboard } = read(); return { nodes, full, keyboard, arrived, left, c: keep(() => globalThis.flowMock.configuration()) }; };
  // Everything up to the press: scrolled to, and how the page is then.
  async function ready(key) {
    const el = pressables().find((p) => p.key === key)?.el; if (el) spot(el); await globalThis.flowMock.settled();
    const point = el && spot(el); const was = now(); pressed = el; arrived = false; left = null; return { was, point };
  }
  globalThis.flowEyes = { read, drawn, every, now, ready, focus: () => pressed.focus({ preventScroll: true }) };
}
