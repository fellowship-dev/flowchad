// state.mjs — is the walk in the state of the flow file this step names?
//
//   import { landIn, stillIn, shotName } from './scripts/state.mjs';
//   stepResult.state = await landIn(page, step.state);          // after the action
//   await page.screenshot({ path: `${dir}/${shotName(step.state, { width })}` }); // when seen === expected
//   stepResult.state = await stillIn(page, stepResult.state);   // after the last width
//
// The page names its state in an attribute, `data-flow-state="book.times"`, on
// <html> or on any one element that is shown (`state_marker` in config.yml renames it).
// Reads only: no clicks, no network. Node built-ins only; the page is a
// Playwright page.

import { STATE_ID } from './flowfile.mjs';

export const MARKER = 'data-flow-state';

const checked = (id, marker) => {
  if (!STATE_ID.test(String(id))) throw new Error(`not a state id: ${JSON.stringify(id)} (write <flow>.<state>, as in the flow file)`);
  if (!/^data-[a-z0-9-]+$/.test(marker)) throw new Error(`not a marker attribute: ${JSON.stringify(marker)} (write data-something)`);
};

// The states the page shows now. Two different ones are two answers, and the
// caller treats them as such: a page is in one state. A closed dialog or a
// hidden section is in the page and not on the screen, so it names nothing. One
// moved off the screen or clipped to nothing is not recognised as hidden.
const named = (page, marker) => page.locator(`[${marker}]`).evaluateAll((els, m) => {
  // display: contents draws no box of its own; its parent decides
  const shown = (el) => (getComputedStyle(el).display === 'contents' && el.parentElement ? shown(el.parentElement) : el.checkVisibility({ visibilityProperty: true, opacityProperty: true }));
  return [...new Set(els.filter(shown).map((el) => el.getAttribute(m).trim()).filter(Boolean))];
}, marker);

// Reads until the answer is `enough` or the time is up. A page that navigates
// while it is read breaks the read, not the walk: the next page is read. A page
// that gives no answer at all in that time (a script that never ends, an open
// alert) is an error, not a wait without end.
async function read(page, marker, timeout, enough) {
  const end = Date.now() + timeout;
  let last = null; let broken = null;
  do {
    let timer;
    const late = new Promise((_, no) => { timer = setTimeout(() => no(new Error(`the page did not answer in ${timeout} ms`)), Math.max(end - Date.now(), 0)); });
    try {
      last = await Promise.race([named(page, marker), late]);
      if (enough(last)) return last;
    } catch (e) {
      if (page.isClosed()) throw e;
      broken = e;
    } finally { clearTimeout(timer); }
    await new Promise((r) => setTimeout(r, 50));
  } while (Date.now() < end);
  if (last === null) throw broken;
  return last;
}

// { expected, seen }: seen is the state the page names, null when it names
// none. The two are equal only when the page says it is where the step should be.
const result = (expected, names) => ({ expected, seen: names.length ? names.join(', ') : null });

// Waits until the page names the state and no other, then says what it names.
export async function landIn(page, expected, { marker = MARKER, timeout = 10000 } = {}) {
  checked(expected, marker);
  return result(expected, await read(page, marker, timeout, (names) => names.length === 1 && names[0] === expected));
}

// After the pictures: a page that has moved on was photographed somewhere
// else, so the step's answer changes to where it is now. A marker that is gone for
// a moment, while the page draws itself again, is waited for.
export async function stillIn(page, state, { marker = MARKER, timeout = 5000 } = {}) {
  checked(state.expected, marker);
  return state.seen === state.expected ? result(state.expected, await read(page, marker, timeout, (names) => names.length > 0)) : state;
}

// The picture's name is the state's, so two walks and two builds can be set
// side by side. `visit` is 2 when the walk comes to the state a second time.
export function shotName(state, { width, theme = 'light', visit = 1 }) {
  checked(state, MARKER);
  return `${state}${visit > 1 ? `-visit${visit}` : ''}-${width}-${theme}.png`;
}
