// react-query.js — what an app on React Query has going on that no screen shows:
// which writes are not done yet, which reloads they still wait for, and which
// lists would load again when the person comes back to the tab. Two moments that
// look the same and differ in one of these go on differently.
//
//   const read = unseen(queryClient, mock);      // before the app first renders
//   installMock({ …, hidden: () => read() })
//
// What a write waits for is read off the very promises that refetchQueries waits
// for, so a reload that was replaced by another is handled as the library does it.
// The library ignores the answer to a request it replaced: the mock lets go of it.

export function unseen(client, mock) {
  const waits = new Set(); let collect = null;
  const calls = new WeakMap(); // query -> the calls its last load made
  let watched = null;
  const watch = (query) => {
    const proto = query && Object.getPrototypeOf(query); if (!proto || watched === proto) return; watched = proto;
    const { fetch } = proto;
    proto.fetch = function (...args) {
      const before = mock.made(); const p = fetch.apply(this, args); const after = mock.made();
      if (after > before) { mock.forget(calls.get(this) || []); calls.set(this, Array.from({ length: after - before }, (_, i) => before + 1 + i)); }
      collect?.push([this.queryHash, p]); return p;
    };
  };
  const cache = client.getQueryCache(); watch(cache.getAll()[0]); cache.subscribe((e) => watch(e.query));
  const refetch = client.refetchQueries.bind(client);
  client.refetchQueries = (...args) => {
    const outer = collect; collect = [];
    let all; let mine; try { all = refetch(...args); } finally { mine = collect; collect = outer; }
    const wait = { after: mock.lastWrite()?.name ?? null, for: new Set(mine.map(([hash]) => hash)) };
    if (wait.for.size) waits.add(wait);
    for (const [hash, p] of mine) { const done = () => { wait.for.delete(hash); if (!wait.for.size) waits.delete(wait); }; p.then(done, done); }
    return all;
  };
  const sorted = (list) => list.map((x) => [JSON.stringify(x), x]).sort(([a], [b]) => (a < b ? -1 : 1)).map(([, x]) => x);
  return () => ({
    writes: sorted(client.getMutationCache().getAll().filter((m) => m.state.status === 'pending').map((m) => m.state.variables ?? null)),
    waits: sorted([...waits].map((w) => [w.after, [...w.for].sort()])),
    queries: sorted(cache.getAll().map((q) => [q.queryHash, q.state.status, q.state.fetchStatus, !!q.state.isInvalidated])),
  });
}
