// react-query.js — what an app on React Query has going on that no screen shows:
// which writes are not done yet, which reloads they still wait for, and which
// lists would load again when the person comes back to the tab. Two moments that
// look the same and differ in one of these go on differently.
//
//   const read = unseen(queryClient, () => mock.lastWrite());
//   installMock({ …, hidden: () => read() })
//
// What a write waits for is read off the very promises that refetchQueries waits
// for, so a reload that was replaced by another is handled as the library does it.

export function unseen(client, lastWrite = () => null) {
  const waits = new Set(); let collect = null;
  const watched = new WeakSet();
  const watch = (query) => {
    const proto = query && Object.getPrototypeOf(query); if (!proto || watched.has(proto)) return; watched.add(proto);
    const { fetch } = proto;
    proto.fetch = function (...args) { const p = fetch.apply(this, args); collect?.push([this.queryHash, p]); return p; };
  };
  const refetch = client.refetchQueries.bind(client);
  client.refetchQueries = (...args) => {
    watch(client.getQueryCache().getAll()[0]);
    const outer = collect; collect = [];
    let all; let mine; try { all = refetch(...args); } finally { mine = collect; collect = outer; }
    const wait = { after: lastWrite()?.name ?? null, for: new Set(mine.map(([hash]) => hash)) };
    if (wait.for.size) waits.add(wait);
    for (const [hash, p] of mine) { const done = () => { wait.for.delete(hash); if (!wait.for.size) waits.delete(wait); }; p.then(done, done); }
    return all;
  };
  return () => ({
    writes: client.getMutationCache().getAll().filter((m) => m.state.status === 'pending').map((m) => m.state.variables ?? null),
    waits: [...waits].map((w) => [w.after, [...w.for].sort()]),
    queries: client.getQueryCache().getAll().map((q) => [q.queryHash, q.state.status, q.state.fetchStatus, !!q.state.isInvalidated]).sort((a, b) => (a[0] < b[0] ? -1 : 1)),
  });
}
