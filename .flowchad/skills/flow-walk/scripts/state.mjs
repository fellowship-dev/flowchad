// state.mjs — is the walk in the state of the flow file this step names?
//
//   import { landIn, stillIn, shotName } from './scripts/state.mjs';
//   stepResult.state = await landIn(page, step.state);          // after the action
//   await page.screenshot({ path: `${dir}/${shotName(step.state, { width })}` });
//   stepResult.state = await stillIn(page, stepResult.state);   // after the last width
//
// The page names its state in an attribute, `data-flow-state="book.times"`, on
// <html> or on any one element (`state_marker` in config.yml renames it).
// Reads only: no clicks, no network. Node built-ins only; the page is a
// Playwright page.

import { STATE_ID } from './flowfile.mjs';

export const MARKER = 'data-flow-state';

const checked = (id, marker) => {
  if (!STATE_ID.test(String(id))) throw new Error(`not a state id: ${JSON.stringify(id)} (write <flow>.<state>, as in the flow file)`);
  if (!/^data-[a-z0-9-]+$/.test(marker)) throw new Error(`not a marker attribute: ${JSON.stringify(marker)} (write data-something)`);
};

// The states the page names now. Two different ones are two answers, and the
// caller treats them as such: a page is in one state.
async function named(page, marker) {
  const values = await page.locator(`[${marker}]`).evaluateAll((els, m) => els.map((el) => el.getAttribute(m).trim()), marker);
  return [...new Set(values.filter(Boolean))];
}

// { expected, seen }: seen is the state the page names, null when it names
// none. The two are equal only when the page says it is where the step should be.
const result = (expected, names) => ({ expected, seen: names.length ? names.join(', ') : null });

// Waits until the page names the state, then says what it names.
export async function landIn(page, expected, { marker = MARKER, timeout = 10000 } = {}) {
  checked(expected, marker);
  try {
    await page.locator(`[${marker}="${expected}"]`).first().waitFor({ state: 'attached', timeout });
  } catch (e) {
    if (e.name !== 'TimeoutError') throw e;
  }
  return result(expected, await named(page, marker));
}

// After the pictures: a page that has moved on was photographed somewhere
// else, so the step's answer changes to where it is now.
export async function stillIn(page, state, { marker = MARKER } = {}) {
  checked(state.expected, marker);
  return state.seen === state.expected ? result(state.expected, await named(page, marker)) : state;
}

// The picture's name is the state's, so two walks and two builds can be set
// side by side. `visit` is 2 when the walk comes to the state a second time.
export function shotName(state, { width, theme = 'light', visit = 1 }) {
  checked(state, MARKER);
  return `${state}${visit > 1 ? `-visit${visit}` : ''}-${width}-${theme}.png`;
}
