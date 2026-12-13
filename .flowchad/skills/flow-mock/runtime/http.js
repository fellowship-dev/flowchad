// http.js — for an app that asks its server with plain fetch(), usually through one
// small module of its own. That module stays the app's: its headers, its reading of
// an answer and its words for an error are part of what a person sees. Only the
// network below it is made up: a request becomes a call by name, as a server
// function does, so it can be answered, failed and waited for.
//
//   installMock({ …, network: askedWith({ 'GET /api/account': 'previewDeletion', 'PATCH /api/teams/:id': 'renameTeam' }) })
//
// The call gets { params, query, body }, each only when there is one. What it
// returns is sent as JSON, undefined as 204. An AbortSignal is not followed.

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

const some = (o) => (o && Object.keys(o).length ? o : undefined);

// fetch() over the made-up server. Away from the flow's page the app may ask for
// anything, and waits; on it, a request without a route is a gap in the mockup.
export const askedWith = (routes) => ({ call, onPage, complain }) => async (input, init = {}) => {
  const url = new URL(typeof input === 'string' ? input : input.url ?? String(input), 'https://app.invalid');
  const method = (init.method ?? input.method ?? 'GET').toUpperCase(); const hit = routed(routes, method, url.pathname);
  if (!hit) {
    if (!onPage()) return new Promise(() => {});
    complain(`The page asked for ${method} ${url.pathname}, which nothing answers`);
    throw new TypeError('Failed to fetch');
  }
  let body = init.body; if (typeof body === 'string') try { body = JSON.parse(body); } catch { /* sent as text */ }
  const data = some(Object.fromEntries(Object.entries({ params: some(hit.params), query: some(Object.fromEntries(url.searchParams)), body }).filter(([, v]) => v !== undefined)));
  try {
    const answer = await call(hit.name, data);
    return answer === undefined ? new Response(null, { status: 204 }) : Response.json(answer);
  } catch (e) {
    return e.body === undefined ? new Response('', { status: e.status ?? 500 }) : Response.json(e.body, { status: e.status });
  }
};
