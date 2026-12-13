// http.js — for an app that asks its server with plain fetch(), usually through one
// small module of its own. That module stays the app's: its headers, its reading of
// an answer and its words for an error are part of what a person sees. Only the
// network below it is made up: a request becomes a call by name, as a server
// function does, so it can be answered, failed and waited for.
//
//   installMock({ …, network: askedWith({ 'GET /api/account': 'previewDeletion', 'PATCH /api/teams/:id': 'renameTeam' }) })
//
// The call gets { params, query, body }, each only when there is one. A form is told by
// its fields, a name that comes twice as a list, a file by its name, type and size. What
// the call returns is sent as JSON, undefined as 204. A server under another address is
// named in the route: 'GET https://api.example/teams'.

// A no from the server, with what it says: throw refuse(409, { error: '…' }). A call
// that is failed from outside, or throws anything else, is an empty 500.
export const refuse = (status, body) => Object.assign(new Error(`refused with ${status}`), { status, body });

// Which call a request is, the first route that fits; null when none does.
export function routed(routes, method, pathname) {
  const parts = pathname.split('/');
  for (const [route, name] of Object.entries(routes)) {
    const [verb, way] = route.split(' '); const want = way.split('/');
    if (verb !== method || want.length !== parts.length || !want.every((w, i) => w.startsWith(':') || w === parts[i])) continue;
    return { name, params: Object.fromEntries(want.flatMap((w, i) => (w.startsWith(':') ? [[w.slice(1), decodeURIComponent(parts[i])]] : []))) };
  }
  return null;
}

// the fields of a query or a form
const fields = (pairs) => {
  const out = {};
  for (const [name, value] of pairs) { const v = typeof value === 'string' ? value : { name: value.name, type: value.type, size: value.size }; out[name] = name in out ? [out[name], v].flat() : v; }
  return out;
};
// what the app sent, as the made-up server reads it
async function sent(input, init) {
  if (init.body == null) {
    if (!input.body) return undefined;
    if (/^(multipart\/form-data|application\/x-www-form-urlencoded)/.test(input.headers.get('content-type') ?? '')) return fields(await input.clone().formData());
  }
  const body = init.body ?? await input.clone().text();
  if (typeof body === 'string') try { return JSON.parse(body); } catch { return body; }
  if (body instanceof FormData || body instanceof URLSearchParams) return fields(body);
  throw new TypeError(`a body of the kind ${body.constructor.name}`);
}

const HOME = 'https://app.invalid';
const some = (o) => (o && Object.keys(o).length ? o : undefined);

// fetch() over the made-up server. Away from the flow's page the app may ask for
// anything, and waits; on it, a request without a route is a gap in the mockup.
export const askedWith = (routes) => ({ call, onPage, complain }) => async (input, init = {}) => {
  const url = new URL(typeof input === 'string' ? input : input.url ?? String(input), HOME);
  const own = !/^https?:/.test(url.protocol) || [HOME, globalThis.document?.baseURI, globalThis.flowWindow?.location.href].some((at) => at && new URL(at).host === url.host);
  const asked = own ? url.pathname : url.origin + url.pathname;
  const method = (init.method ?? input.method ?? 'GET').toUpperCase(); const hit = routed(routes, method, asked);
  if (!hit) {
    if (!onPage()) return new Promise(() => {});
    complain(`The page asked for ${method} ${asked}, which nothing answers`);
    throw new TypeError('Failed to fetch');
  }
  const signal = init.signal ?? input.signal;
  let body; try { body = await sent(input, init); } catch (e) { complain(`The page sent ${method} ${asked} with ${e.message}, which this mockup does not read`); throw new TypeError('Failed to fetch'); }
  const data = some(Object.fromEntries(Object.entries({ params: some(hit.params), query: some(fields(url.searchParams)), body }).filter(([, v]) => v !== undefined)));
  signal?.throwIfAborted();
  // a request the app gave up on is over for the app; the server still has it
  const givenUp = signal && new Promise((_, no) => signal.addEventListener('abort', () => no(signal.reason), { once: true }));
  try {
    const answer = await (givenUp ? Promise.race([call(hit.name, data), givenUp]) : call(hit.name, data));
    return answer === undefined ? new Response(null, { status: 204 }) : Response.json(answer);
  } catch (e) {
    if (signal?.aborted) throw signal.reason;
    return e.body === undefined ? new Response('', { status: e.status ?? 500 }) : Response.json(e.body, { status: e.status });
  }
};
