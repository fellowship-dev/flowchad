// address.js — an address that lives in memory, for an app that keeps its place in
// the address bar (a hash router). A page that is written into a frame has none: its
// origin is "null", and the browser refuses to change it. The app's files stay as they
// are; its build puts this in place of what they read:
//
//   define: {                                                    // buildMock's `vite`
//     'window.location': 'globalThis.flowWindow.location',
//     'window.history': 'globalThis.flowWindow.history',
//     'document.defaultView': 'globalThis.flowWindow',
//   }
//   globalThis.flowWindow = memoryWindow('https://app.example/');   // before any of the app's code
//
// React Router takes its window from document.defaultView. The mockup's own files are
// built the same way, so there too `window.location` is this one. Only the part after
// the "#" can change by itself; anything else would leave the page, and is an error that
// the mockup shows. A reload is told to the window as `flow-mock:reload`: entry.js starts the app again.
// A plain link to "#…" is followed here too. Code that says `location` or `history` without
// `window.` needs these two names in `define` as well; one that changes the browser's own
// address past this one is an error that the mockup shows.

export function memoryWindow(start) {
  const kept = [{ url: new URL(start), state: null }]; let at = 0;
  const here = () => kept[at].url;
  // as a browser tells it: popstate at once, hashchange a moment later
  const tell = (was) => {
    window.dispatchEvent(Object.assign(new Event('popstate'), { state: kept[at].state }));
    const [oldURL, newURL] = [was.href, here().href];
    if (here().hash !== was.hash) window.setTimeout(() => window.dispatchEvent(Object.assign(new Event('hashchange'), { oldURL, newURL })), 0);
  };
  const keep = (url, state, over) => { const next = { url: new URL(url ?? here(), here()), state }; if (over) kept[at] = next; else kept.splice(++at, Infinity, next); };
  const go = (to, over) => {
    const was = here(); const next = new URL(to, was);
    if (next.href.split('#')[0] !== was.href.split('#')[0]) throw new Error(`the app left for ${next.href}, which this mockup does not have`);
    if (next.href !== was.href) { keep(next, null, over); tell(was); }
  };

  const location = { assign: (to) => go(to), replace: (to) => go(to, true), reload: () => window.dispatchEvent(new Event('flow-mock:reload')), toString: () => here().href };
  for (const part of ['href', 'origin', 'protocol', 'host', 'hostname', 'port', 'pathname', 'search', 'hash']) {
    Object.defineProperty(location, part, { enumerable: true, get: () => here()[part], set: (to) => { const next = new URL(here()); if (part === 'href') go(to); else { next[part] = to; go(next); } } });
  }
  const history = {
    get length() { return kept.length; }, get state() { return kept[at].state; }, scrollRestoration: 'auto',
    pushState: (state, _, url) => keep(url, state), replaceState: (state, _, url) => keep(url, state, true),
    go: (n) => window.setTimeout(() => { if (!n) { location.reload(); return; } if (!kept[at + n]) return; const was = here(); at += n; tell(was); }, 0),
    back: () => history.go(-1), forward: () => history.go(1),
  };
  window.addEventListener('click', (e) => {
    const a = e.target.closest?.('a[href^="#"]'); if (!a || e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || (a.target && a.target !== '_self')) return;
    e.preventDefault(); go(a.getAttribute('href'));
  });
  window.addEventListener('hashchange', (e) => { if (e.isTrusted) throw new Error(`the app changed the browser's own address, not the one in memory: does it say "location" without "window."?`); });
  return { get location() { return location; }, set location(to) { go(to); }, history, document: window.document, addEventListener: window.addEventListener.bind(window), removeEventListener: window.removeEventListener.bind(window) };
}
