// inn.js — the made-up inn at the two places where the page reaches the real one:
// fetch and WebSocket. The page calls them itself, so nothing in it is replaced.
// Also what this browser kept from an earlier visit: the key, the name and the room.
import { everyoneHears, store } from './server.js';

const INN = 'https://brightwater.example'; const ID = 'mockup';
const number = (text) => (text === null ? null : Number(text));
const ROOM = '/api/rooms/([^/]+)';
// [method, path, the call, what it is asked with]
const DOORS = [
  ['GET', '/api/info', 'info'], ['POST', '/api/hello', 'hello'], ['GET', '/api/names', 'names'],
  ['GET', '/api/rooms', 'rooms', (m, q) => ({ archived: q.get('archived') === '1' })],
  ['GET', '/api/friends', 'friends'], ['POST', '/api/invites', 'invite'], ['GET', '/api/dm/setting', 'dms'], ['POST', '/api/dm', 'openDm'], ['GET', '/api/tags', 'tags'],
  ['GET', `${ROOM}/note`, 'getNote'], ['POST', `${ROOM}/note`, 'saveNote'],
  ['GET', `${ROOM}/who`, 'who'], ['GET', `${ROOM}/contracts`, 'contracts'], ['GET', `${ROOM}/taking`, 'taking'],
  ['GET', `${ROOM}/search`, 'search', (m, q) => ({ q: q.get('q') || '' })],
  ['GET', `${ROOM}/messages`, 'messages', (m, q) => ({ before: number(q.get('before')), after: number(q.get('after')), limit: number(q.get('limit')) ?? 200 })],
  ['POST', `${ROOM}/messages`, 'say'], ['POST', `${ROOM}/reactions`, 'react'], ['POST', `${ROOM}/leave`, 'leave'],
].map(([method, path, ...rest]) => [method, new RegExp(`^${path}$`), ...rest]);

export function openInn(mock) {
  const nowhere = window.fetch; // flow-mock's: it says on the page that nothing answers this
  const answer = (data, status) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } });
  let notes = 0;
  window.fetch = async (url, { method = 'GET', body } = {}) => {
    const { origin, pathname, searchParams } = new URL(url, INN);
    for (const [verb, path, name, asked] of origin === INN ? DOORS : []) {
      const m = verb === method && pathname.match(path); if (!m) continue;
      const data = { ...(m[1] ? { room: decodeURIComponent(m[1]) } : {}), ...(asked ? asked(m, searchParams) : {}), ...(typeof body === 'string' && body ? JSON.parse(body) : {}) };
      let call = name; if (name === 'messages' && data.before !== null) call = 'getEarlier';
      // somebody in a hurry is in nobody's way: only the first load of the note waits to be told
      if (store.hasty && (name === 'saveNote' || (name === 'getNote' && notes++))) call = `${name}AtOnce`;
      // The real inn says no more than this when it fails (src/index.ts).
      try { return answer(await mock.call(call, data), 200); } catch { return answer({ error: 'server error' }, 500); }
    }
    return nowhere(url);
  };

  // A closed frame has no service worker, and the page falls over asking for it.
  delete Navigator.prototype.serviceWorker;

  const open = new Set();
  window.WebSocket = class {
    constructor(url) { this.room = decodeURIComponent(new URL(url).pathname.split('/')[3]); open.add(this); setTimeout(() => { if (open.has(this)) this.onopen?.({}); }, 0); }
    close() { open.delete(this); }
    send() {}
  };
  everyoneHears((room, message) => { const data = JSON.stringify({ type: 'message', message }); for (const one of open) if (one.room === room) one.onmessage?.({ data }); });

  const kept = {
    key: 'mockup', base: INN, inns: JSON.stringify([{ id: ID, root: true, base: INN, key: 'mockup', name: 'Brightwater', inn: 'inn_mockup', nick: store.who, tint: 'hall', logo: null }]),
    [`name.${ID}`]: store.who, [`room.${ID}`]: store.room,
    [`seen.${ID}`]: JSON.stringify(Object.fromEntries(Object.entries(store.lines).map(([room, lines]) => [room, lines.at(-1).seq - (room === 'ops' ? 1 : 0)]))),
  };
  if (!store.door) for (const [name, value] of Object.entries(kept)) localStorage.setItem(`pony.${name}`, value);
}
