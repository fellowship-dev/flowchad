// providers.mjs — turn one analytics provider's export into Flowchad's event
// list. Reads files only: no network, no keys. Node built-ins only.
//
//   import { readExport, ADAPTERS } from './providers.mjs';
//   const events = readExport('posthog', fs.readFileSync(file, 'utf8'));
//
// Every adapter returns the same shape, sorted by time:
//   { person, time, kind, name, path, text, id, walk }
//   person  who did it (used to group, never written out)
//   time    milliseconds since 1970
//   kind    page | click | rage | dead | error | event
//   name    the provider's event name
//   path    the page's path, no query string, or null
//   text    a clicked element's text, or null
//   id      a clicked element's id attribute, or null
//   walk    true when the event came from a Flowchad walk (browser.mjs, WALK_MARK)

import { WALK_MARK } from '../../flow-walk/scripts/browser.mjs';

export class ExportError extends Error {}

const props = (p) => {
  if (p && typeof p === 'object') return p;
  if (typeof p === 'string' && p) { try { return JSON.parse(p); } catch { return {}; } }
  return {};
};
const pathOf = (p) => {
  const direct = p.$pathname;
  if (typeof direct === 'string' && direct) return direct.split(/[?#]/)[0];
  try { return new URL(p.$current_url).pathname; } catch { return null; }
};
// A walk's events carry the mark in the user agent, or in any property the app set from it.
export const isWalk = (p) => Object.entries(p).some(([k, v]) => k.includes('flowchad_walk')
  || (typeof v === 'string' && v.includes(WALK_MARK)));

// PostHog. Two exports are read:
//  - a HogQL query result from POST /api/projects/:project_id/query/
//    (https://posthog.com/docs/api/queries): { columns: [...], results: [[...], ...] },
//    fields per HogQLQueryResponse in https://github.com/PostHog/posthog/blob/master/posthog/schema.py.
//    Select event, timestamp, distinct_id (or person_id), properties and, for clicks, elements_chain.
//  - a list of event objects with the same fields ({ results: [...] } or [...]).
// Event names (https://posthog.com/docs/product-analytics/autocapture): $pageview,
// $autocapture with properties.$event_type "click", $rageclick, $dead_click, $exception.
// Paths: $pathname, else $current_url (https://posthog.com/docs/data/events).
// The user agent: $raw_user_agent (posthog-js, packages/browser-common/src/utils/event-utils.ts).
const POSTHOG_KIND = { $pageview: 'page', $rageclick: 'rage', $dead_click: 'dead', $exception: 'error' };

// The clicked element is the first in elements_chain, written by elements_to_string in
// https://github.com/PostHog/posthog/blob/master/posthog/models/element/element.py:
// tag.class1.class2:attr_id="x"nth-child="1"text="Join";parent...  (quotes escaped as \")
// A class may hold a colon (md:px-4), so the attributes start at the first colon
// followed by key=, as split_class_attributes in that file does.
export function firstElement(chain) {
  const out = {};
  if (typeof chain !== 'string' || !chain) return out;
  const colon = chain.search(/:(?=[A-Za-z0-9_-]*=)/);
  const semi = chain.indexOf(';');
  if (colon < 0 || (semi >= 0 && semi < colon)) return out;
  let i = colon + 1;
  while (i < chain.length && chain[i] !== ';') {
    const eq = chain.indexOf('="', i);
    if (eq < 0) break;
    const key = chain.slice(i, eq);
    let j = eq + 2; let value = '';
    while (j < chain.length && chain[j] !== '"') {
      if (chain[j] === '\\' && chain[j + 1] === '"') { value += '"'; j += 2; } else value += chain[j++];
    }
    out[key] = value;
    i = j + 1;
  }
  return out;
}

function posthogRows(text) {
  let data;
  try { data = JSON.parse(text); } catch (e) { throw new ExportError(`posthog: not JSON (${e.message})`); }
  if (data && Array.isArray(data.columns) && Array.isArray(data.results)) {
    return data.results.map((row) => Object.fromEntries(data.columns.map((c, i) => [c, row[i]])));
  }
  const list = Array.isArray(data) ? data : data && Array.isArray(data.results) ? data.results : null;
  if (!list) throw new ExportError('posthog: expected a query result ({ columns, results }) or a list of events');
  return list;
}

function posthog(text) {
  return posthogRows(text).map((r) => {
    const p = props(r.properties);
    const el = firstElement(r.elements_chain);
    const name = r.event;
    const kind = POSTHOG_KIND[name] || (name === '$autocapture' && p.$event_type === 'click' ? 'click' : 'event');
    return {
      person: String(r.person_id ?? r.distinct_id ?? p.distinct_id ?? ''),
      time: Date.parse(r.timestamp),
      kind, name, path: pathOf(p),
      text: kind === 'click' || kind === 'rage' || kind === 'dead' ? (p.$el_text ?? el.text ?? null) : null,
      id: kind === 'click' || kind === 'rage' || kind === 'dead' ? (el.attr_id ?? null) : null,
      walk: isWalk(p),
    };
  });
}

// Mixpanel raw event export, GET https://data.mixpanel.com/api/2.0/export
// (https://docs.mixpanel.com/reference/raw-event-export): one JSON object per line,
// { "event": ..., "properties": { "time": <seconds, or ms with time_in_ms=true>, "distinct_id": ..., ... } }.
// Autocapture (https://docs.mixpanel.com/docs/tracking-methods/autocapture): $mp_web_page_view,
// $mp_click, $mp_rage_click, $mp_dead_click. Click properties $el_text and $el_id, and $pathname
// (https://github.com/mixpanel/mixpanel-js/blob/master/src/autocapture/utils.js); $current_url and
// the user agent, $mp_raw_user_agent (https://docs.mixpanel.com/docs/data-structure/property-reference/default-properties).
const MIXPANEL_KIND = { $mp_web_page_view: 'page', $mp_click: 'click', $mp_rage_click: 'rage', $mp_dead_click: 'dead' };

function mixpanel(text) {
  const trimmed = text.trim();
  let rows;
  if (trimmed.startsWith('[')) {
    try { rows = JSON.parse(trimmed); } catch (e) { throw new ExportError(`mixpanel: not JSON (${e.message})`); }
  } else {
    rows = trimmed.split(/\r?\n/).filter((l) => l.trim()).map((l, n) => {
      try { return JSON.parse(l); } catch (e) { throw new ExportError(`mixpanel: line ${n + 1} is not JSON (${e.message})`); }
    });
  }
  return rows.map((r) => {
    const p = props(r.properties);
    const kind = MIXPANEL_KIND[r.event] || 'event';
    const t = Number(p.time);
    const clicked = kind === 'click' || kind === 'rage' || kind === 'dead';
    return {
      person: String(p.distinct_id ?? ''),
      time: t < 1e12 ? t * 1000 : t,
      kind, name: r.event, path: pathOf(p),
      text: clicked ? (p.$el_text ?? null) : null,
      id: clicked ? (p.$el_id ?? null) : null,
      walk: isWalk(p),
    };
  });
}

export const ADAPTERS = { posthog, mixpanel };

export function readExport(provider, text) {
  const adapter = ADAPTERS[provider];
  if (!adapter) throw new ExportError(`no adapter for "${provider}"; known: ${Object.keys(ADAPTERS).join(', ')}`);
  const events = adapter(String(text));
  const bad = events.findIndex((e) => !e.person || !Number.isFinite(e.time) || typeof e.name !== 'string');
  if (bad >= 0) throw new ExportError(`${provider}: event ${bad + 1} lacks a person, a time or a name`);
  return events.sort((a, b) => a.time - b.time);
}
