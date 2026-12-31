// scan_test.mjs — flow-scan/scripts/scan.mjs: each rule has a case that must
// fire and a near miss that must not.
// Node built-ins only: node tests/scan_test.mjs [--only <regex>]
// It splits itself over the cores, since each test starts scans of its own: `--part 2/4` runs one share.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { worse } from '../.flowchad/skills/flow-scan/scripts/scan.mjs';
import { looseJson } from '../.flowchad/skills/flow-scan/scripts/source.mjs';
import { Machine, lit } from '../.flowchad/skills/flow-scan/scripts/machine.mjs';

const SKILL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../.flowchad/skills/flow-scan');
const SCRIPT = path.join(SKILL, 'scripts/scan.mjs');
const asked = (name) => { const i = process.argv.indexOf(name); return i < 0 ? null : process.argv[i + 1]; };
const ONLY = new RegExp(asked('--only') || ''); const [PART, PARTS] = (asked('--part') || '').split('/').map(Number);
if (!PARTS) {
  const n = Math.max(1, Math.min(8, os.availableParallelism())); const ends = await Promise.all(Array.from({ length: n }, (_, i) => new Promise((done) => {
    const p = spawn('node', [fileURLToPath(import.meta.url), '--part', `${i + 1}/${n}`, '--only', ONLY.source], { stdio: ['ignore', 'pipe', 'inherit'] }); let out = '';
    p.stdout.on('data', (d) => { out += d; }); p.on('close', (code) => { process.stdout.write(out); done({ code, ran: (out.match(/^(?:ok  |FAIL) /gm) || []).length, failed: (out.match(/^FAIL /gm) || []).length, of: Number(out.match(/^share done, of (\d+)$/m)?.[1] ?? NaN) }); });
  })));
  const sum = (k) => ends.reduce((t, e) => t + e[k], 0); const bad = ends.some((e) => e.code !== 0 || e.of !== sum('ran')) || !sum('ran'); // each share says how many there are in all, so one that ended early shows
  console.log(`\n${sum('ran')} tests${bad ? `, ${sum('failed') || 'one share'} failed` : ', all passed'}`); process.exit(bad ? 1 : 0);
}
if (!(PART >= 1 && PART <= PARTS)) { console.log('--part takes 1/4 to 4/4'); process.exit(2); }
let failures = 0; let nth = 0;
const test = (name, fn) => {
  if (!ONLY.test(name) || nth++ % PARTS !== PART - 1) return;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'scan-'));
  const put = (file, text) => { const f = path.join(dir, file); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, typeof text === 'string' ? text : JSON.stringify(text)); };
  const run = (...args) => spawnSync('node', [SCRIPT, '.', ...args], { cwd: dir, encoding: 'utf8' });
  const scan = () => { const r = run('--json'); const j = JSON.parse(r.stdout || '{}'); assert.equal(r.status, j.headline?.partial ? 4 : 0, r.stderr || r.stdout); return j; };
  // A React app around one or more files; gives back the faults found.
  const app = (files, deps = { react: '19', '@tanstack/react-query': '5' }) => {
    put('package.json', { dependencies: deps });
    const all = typeof files === 'string' ? { 'src/App.tsx': files } : files;
    if (deps['@tanstack/react-query'] && !/QueryClient/.test(JSON.stringify(all))) put('src/query-client.ts', "import { QueryClient } from '@tanstack/react-query';\nexport const client = new QueryClient();\n");
    for (const [f, t] of Object.entries(all)) put(f, t);
    return scan().findings;
  };
  try { fn({ dir, put, run, scan, app }); console.log(`ok   ${name}`); } catch (e) { failures++; console.log(`FAIL ${name}\n     ${e.message}`); }
  fs.rmSync(dir, { recursive: true });
};
const kinds = (list) => list.map((f) => f.kind);
const only = (list, kind) => { assert.deepEqual(kinds(list), [kind], JSON.stringify(list.map((f) => f.says))); return list[0]; };
const none = (list) => assert.deepEqual(list.map((f) => f.says), []);

const DROP = (url) => `<button onClick={() => { fetch('${url}', { method: 'DELETE' }); }}>Drop it</button>`;
const TELLS = "export const Tells = () => <button onClick={() => { fetch('/api/x').then((r) => { if (!r.ok) alert('no'); }, () => alert('no')); }}>x</button>;"; // nothing wrong with it
const HINGED = /only on a condition/; const hinged = (s) => s.unsure.filter((u) => HINGED.test(u.why)).map((u) => u.where);

const HOOKS = "import { useState, useEffect } from 'react';\n";
const QUERY = "import { useQuery, useMutation } from '@tanstack/react-query';\nconst send = async (url, o) => { const r = await fetch(url, o); if (!r.ok) throw new Error('refused'); return r; };\n";

// ---------- 1, 2: what a screen shows when its request fails ----------

const LIST = (inside) => `${QUERY}export function Orders() {
  const { data, error, isPending } = useQuery({ queryKey: ['orders'], queryFn: () => fetch('/api/orders').then((r) => r.json()) });
  if (isPending) return <p>Loading…</p>;
  ${inside}
}`;

test('1: a list that is gone when its request fails fires, and one that says so does not', ({ app }) => {
  const rows = "return <section><h2>Open orders</h2><ul>{data.map((o) => <li key={o.id}>{o.name}</li>)}</ul></section>;";
  const f = only(app(LIST(`if (!data?.length) return null; ${rows}`)), 'gone');
  assert.equal(f.rule, 1); assert.match(f.says, /Open orders/); assert.equal(f.line, 4); assert.equal(f.component, 'Orders');
  none(app(LIST(`if (error) return <p>Could not load your orders.</p>; if (!data?.length) return null; ${rows}`)));
});

test('a line whose fixed words stay is not called missing: only its value is', ({ app, scan }) => {
  const rows = '{data?.users?.map((u) => <p key={u.id}>{u.name}<button>Migrate</button></p>)}'; const says = (inside, kind) => { const found = app(LIST(inside)); return only(kind === 'blank' ? scan().aside : found, kind).says; };
  const bare = says(`return <div><h2>Passwordless users: {data?.total}</h2>${rows}</div>;`, 'gone');
  assert.match(bare, /“Passwordless users: …” is shown without its value, the list is not on the screen, and nothing says why\.$/);
  assert.match(says('return <div><p>Members so far: {data?.total}</p></div>;', 'blank'), /“Members so far: …” is shown without its value and nothing says why\.$/);
  assert.match(says('return <div><p>{data?.total} members</p></div>;', 'blank'), /“… members” is shown without its value/); // the fixed words come after it
  // Drawn only with the data, the heading does go.
  assert.match(says(`if (!data?.users?.length) return null; return <div><h2>Passwordless users: {data.total}</h2>${rows}</div>;`, 'gone'), /“Passwordless users: …” is simply not on the screen, the same as when/);
  // Of two lines that begin alike, one goes.
  assert.match(says('return <div><h2>Total orders: {data?.total}</h2>{data && <p>Total orders: {data.open}</p>}</div>;', 'blank'), /the part with “Total orders: …” is missing/);
  // The same word elsewhere is another line.
  assert.match(says('return <div><p>By the way</p>{data && <p>By {data.name}</p>}</div>;', 'blank'), /the part with “By …” is missing/);
  // Where one line keeps its words and another goes, the one that goes is named.
  assert.match(says('return <div><p>Members so far: {data?.total}</p>{data && <p>Last invoice {data.when}</p>}</div>;', 'blank'), /the part with “Last invoice …” is missing/);
});

test('3: a busy flag that a store holds stays on when this part of the screen is closed', ({ app }) => {
  const page = (held) => `import { useState } from 'react'; import { create } from 'zustand'; const useCup = create((set) => ({ busy: false, setBusy: (busy) => set({ busy }) }));\nexport function Cup() { ${held} return <button disabled={busy} onClick={async () => { setBusy(true); const r = await fetch('/api/cup', { method: 'POST' }); if (r.ok) setBusy(false); }}>Save cup</button>; }`;
  assert.match(only(app(page('const { busy, setBusy } = useCup();'), { react: '19', zustand: '4' }), 'stuck').says, /switched off until the page is reloaded, and/);
  assert.match(only(app(page('const [busy, setBusy] = useState(false);'), { react: '19', zustand: '4' }), 'stuck').says, /switched off until the part of the screen that keeps it so is closed or the page is reloaded, and/);
});

test('2: an empty state shown after a failure fires, and one behind an error check does not', ({ app }) => {
  const body = '{data?.length ? data.map((o) => <p key={o.id}>{o.name}</p>) : <p>No orders yet</p>}';
  const f = only(app(LIST(`return <div>${body}</div>;`)), 'none');
  assert.equal(f.rule, 2); assert.match(f.says, /No orders yet/);
  none(app(LIST(`return <div>{error ? <p role="alert">{error.message}</p> : ${body.slice(1, -1)}}</div>;`)));
});

test('2: the same through a hook and an error component of the repository, two files away', ({ app }) => {
  const hook = "import { useQuery } from '@tanstack/react-query';\nimport { get } from './http';\nexport const useOrders = () => useQuery({ queryKey: ['orders'], queryFn: () => get('/api/orders') });\n";
  const http = "export async function get(url) { const r = await fetch(url); if (!r.ok) throw new Error('no'); return r.json(); }\n";
  const state = "export function Shown({ of, children }) { if (of.isPending) return <p>Loading…</p>; if (of.isError) return <p>Something went wrong</p>; return children(of.data); }\n";
  const says = "export function Page() { const orders = useOrders(); return <Shown of={orders}>{(d) => (d.length ? d.map((o) => <p key={o.id}>{o.name}</p>) : <p>No orders yet</p>)}</Shown>; }\n";
  const lies = "export function Page() { const { data = [] } = useOrders(); return data.length ? data.map((o) => <p key={o.id}>{o.name}</p>) : <p>No orders yet</p>; }\n";
  const both = { 'src/http.ts': http, 'src/hook.ts': hook, 'src/shown.tsx': state };
  none(app({ ...both, 'src/page.tsx': `import { useOrders } from './hook';\nimport { Shown } from './shown';\n${says}` }));
  assert.match(only(app({ ...both, 'src/page.tsx': `import { useOrders } from './hook';\n${lies}` }), 'none').says, /also says so while it is still loading/);
});

test('2: plain state and fetch in an effect', ({ app }) => {
  const page = (after) => `${HOOKS}export function People() {
  const [people, setPeople] = useState([]); const [bad, setBad] = useState(false);
  useEffect(() => { fetch('/api/people').then((r) => r.json()).then(setPeople)${after}; }, []);
  if (bad) return <p>Could not load people</p>;
  return people.length ? people.map((p) => <p key={p.id}>{p.name}</p>) : <p>Nobody is here yet</p>;
}`;
  assert.equal(only(app(page('.catch(() => {})')).filter((f) => f.rule !== 5), 'none').rule, 2);
  none(app(page('.catch(() => setBad(true))')));
});

test('2: an answer read before it can be there is loaded somewhere else first, so it is a doubt', ({ app, scan }) => {
  const page = (guard) => `${QUERY}export function Alerts() {
  const { data, isPending } = useQuery({ queryKey: ['alerts'], queryFn: () => send('/api/alerts').then((r) => r.json()) });
  ${guard} const [first] = data.alerts; return <p>{first}</p>;
}`;
  none(app(page(''))); assert.match(JSON.stringify(scan().unsure), /takes for granted/);
  only(app(page('if (isPending) return <p>Loading</p>;')), 'crash');
});

test('a query told of by the whole app (a global onError that shows a toast) is not a fault', ({ app }) => {
  const page = LIST("return data?.length ? data.map((o) => <p key={o.id}>{o.name}</p>) : <p>No orders yet</p>;");
  const client = (body) => `import { QueryClient, QueryCache } from '@tanstack/react-query';\nimport { toast } from 'sonner';\nexport const client = new QueryClient({ queryCache: new QueryCache({ onError: (e) => { ${body} } }) });\n`;
  none(app({ 'src/page.tsx': page, 'src/client.ts': client('toast.error(e.message);') }));
  only(app({ 'src/page.tsx': page, 'src/client.ts': client('console.error(e);') }), 'none');
});

// ---------- 1, 7: what a person is told after acting ----------

const SAVE = (handler, more = '') => `${HOOKS}export function Profile() {
  const [name, setName] = useState(''); const [error, setError] = useState(''); const [saved, setSaved] = useState(false);
  ${handler}
  return <form onSubmit={save}><input value={name} onChange={(e) => setName(e.target.value)} />{error && <p role="alert">{error}</p>}{saved && <p>Saved</p>}${more}<button>Save</button></form>;
}`;
const PUT = "await fetch('/api/me', { method: 'PUT', body: name })";

test('7: an empty catch after a person saves fires, and one that shows the error does not', ({ app }) => {
  const f = only(app(SAVE(`async function save(e) { e.preventDefault(); try { const r = ${PUT}; if (!r.ok) throw new Error('no'); setSaved(true); } catch {} }`)), 'quiet');
  assert.equal(f.rule, 7); assert.match(f.says, /Save/); assert.equal(f.file, 'src/App.tsx');
  none(app(SAVE(`async function save(e) { e.preventDefault(); try { const r = ${PUT}; if (!r.ok) throw new Error('no'); setSaved(true); } catch (x) { setError(x.message); } }`)));
});

test('1: an error answer nobody looks at fires, even when a lost connection is told', ({ app }) => {
  const f = app(SAVE(`async function save(e) { e.preventDefault(); try { ${PUT}; setSaved(true); } catch (x) { setError('Could not save'); } }`));
  assert.equal(f.length, 1, JSON.stringify(f)); assert.match(f[0].says, /the server answers with an error/);
});

test('7: "saved" shown although the request failed', ({ app }) => {
  const page = (then) => `import { toast } from 'sonner';\nexport const Copy = ({ text }) => <button onClick={async () => { ${then} }}>Copy</button>;`;
  assert.match(only(app(page("await navigator.clipboard.writeText(text).catch(() => {}); toast.success('Copied');")), 'done').says, /Copied/);
  none(app(page("try { await navigator.clipboard.writeText(text); toast.success('Copied'); } catch { toast.error('Could not copy'); }")));
});

test('7: “Copied” drawn without waiting for the copy fires; a copy that only stays quiet is listed apart', ({ app, scan }) => {
  const page = (body) => `${HOOKS}export function Copy({ text }) { const [done, setDone] = useState(false); return <button onClick={() => { ${body} }}>{done ? 'Copied!' : 'Copy'}</button>; }`;
  assert.match(only(app(page('navigator.clipboard.writeText(text); setDone(true); setTimeout(() => setDone(false), 2000);')), 'done').says, /still says it worked: “Copied!”/);
  none(app(page('navigator.clipboard.writeText(text).then(() => setDone(true));'))); assert.equal(scan().aside.length, 1);
});

test('7: a copy given a promise fails when the promise does, so what waits for it is told', ({ app }) => {
  const page = (body, send = "fetch('/api/text').then((r) => { if (!r.ok) throw new Error('no'); return r.text(); })") => `import { toast } from 'sonner';\nexport const Copy = () => <button onClick={async () => { const text = ${send}; ${body} }}>Copy</button>;`;
  const item = "new ClipboardItem({ 'text/plain': text.then((t) => new Blob([t])) })"; const told = (write) => `try { ${write}; toast.success('Copied'); } catch { toast.error('Could not copy'); }`;
  none(app(page(told(`await navigator.clipboard.write([${item}])`))));
  none(app(page(told(`const item = ${item}; const all = [item]; await navigator.clipboard.write(all)`))));
  none(app(page(told("await navigator.clipboard.write([new window.ClipboardItem({ 'text/html': new Blob(['a']), 'text/plain': text })])"))));
  none(app(page(`navigator.clipboard.write([${item}]).then(() => toast.success('Copied'), () => toast.error('Could not copy'));`)));
  // Not waited for, a failure caught on the way, and an error answer nobody looks at are still said to have worked.
  assert.match(only(app(page(`navigator.clipboard.write([${item}]).catch(() => {}); toast.success('Copied');`)), 'done').says, /Copied/);
  assert.match(only(app(page(told("await navigator.clipboard.write([new ClipboardItem({ 'text/plain': text.catch(() => '') })])"))), 'done').says, /Copied/);
  assert.match(only(app(page(told(`await navigator.clipboard.write([${item}])`), "fetch('/api/text').then((r) => r.text())")), 'done').says, /the server answers with an error/);
});

test('7: “saved” said before a second, smaller request fails was about the first', ({ app }) => {
  const page = (between) => `import { toast } from 'sonner';\nexport const Save = () => <button onClick={async () => { const r = await fetch('/api/me', { method: 'PUT' }).catch(() => null); if (!r || !r.ok) return toast.error('Not saved'); ${between} }}>Save</button>;`;
  none(app(page("toast.success('Saved'); try { const p = await fetch('/probe'); if (!p.ok) throw new Error('x'); } catch { toast.warning('No access to the store'); }")));
  assert.equal(app(page("toast.success('Saved'); await fetch('/api/log', { method: 'POST' }).catch(() => {});")).filter((f) => f.kind === 'done').length, 0);
  assert.equal(app(page("await fetch('/api/roles', { method: 'PUT' }).catch(() => {}); toast.success('Saved');")).filter((f) => f.kind === 'done').length, 1);
});

test('1: a heading with a value in it is not a wait', ({ app }) => {
  const page = (head) => LIST(`return <div><h2>${head}</h2>{data?.length ? <ul>{data.map((o) => <li key={o.id}>{o.name}</li>)}</ul> : null}</div>;`).replace('if (isPending) return <p>Loading…</p>;', 'const step = data ? 2 : location.hash;');
  assert.ok(!kinds(app(page('Step {step}'))).includes('stuck'));
});

test('1: a failed mutation nobody shows, against one the page shows and one the whole app toasts', ({ app }) => {
  const page = (shown) => `${QUERY}export function Remove({ id }) {
  const remove = useMutation({ mutationFn: () => send('/api/x/' + id, { method: 'DELETE' }) });
  return <div><button disabled={remove.isPending} onClick={() => remove.mutate()}>Remove</button>${shown}</div>;
}`;
  assert.equal(only(app(page('')), 'quiet').rule, 1);
  none(app(page('{remove.isError && <p>Could not remove it</p>}')));
  none(app({ 'src/App.tsx': page(''), 'src/client.ts': "import { QueryClient, MutationCache } from '@tanstack/react-query';\nimport { toast } from 'sonner';\nexport const client = new QueryClient({ mutationCache: new MutationCache({ onError: () => toast.error('That did not work') }) });\n" }));
});

test('a request sent on the way out (keepalive) is not judged', ({ app }) => {
  const page = (o) => `export const Out = () => <button onClick={() => { fetch('/api/seen', { method: 'POST'${o} }).catch(() => {}); }}>Close</button>;`;
  none(app(page(', keepalive: true')));
  only(app(page('')), 'quiet');
});

test('1: what an axios client does with every failure is heard', ({ app }) => {
  const api = (bad) => `import axios from 'axios';\nimport { toast } from 'sonner';\nexport const api = axios.create({});\napi.interceptors.response.use((r) => r.data, (e) => { ${bad} return Promise.reject(e); });\n`;
  const page = "import { api } from './api';\nexport const Remove = ({ id }) => <button onClick={() => { api.delete('/x/' + id); }}>Remove</button>;";
  only(app({ 'src/api.ts': api('console.error(e);'), 'src/App.tsx': page }), 'quiet');
  none(app({ 'src/api.ts': api("toast.error('That did not work');"), 'src/App.tsx': page }));
});

// A fetch wrapper that tells of the server's errors and throws (bulletproof-react's nextjs app): only a lost connection goes untold.
const STORE = "import { create } from 'zustand';\nexport const useNotifications = create((set) => ({ notifications: [], addNotification: (n) => set((s) => ({ notifications: [...s.notifications, n] })) }));\n";
const WRAP = (get) => `import { useNotifications } from '../notifications';
async function fetchApi(url, options = {}) {
  ${get}
  if (!response.ok) { const message = response.statusText; useNotifications.getState().addNotification({ type: 'error', title: 'Error', message }); throw new Error(message); }
  return response.json();
}
export const api = { get: (url) => fetchApi(url), delete: (url) => fetchApi(url, { method: 'DELETE' }) };
`;
const BARE = "const response = await fetch('/api' + url, options);";
const NET = "let response; try { response = await fetch('/api' + url, options); } catch (e) { useNotifications.getState().addNotification({ type: 'error', title: 'Error', message: 'No connection' }); throw e; }";
const REMOVE = "import { api } from './lib/api-client';\nexport const Remove = ({ id }) => <button onClick={() => { api.delete(`/x/${id}`); }}>Remove</button>;";
const ZUSTAND = { react: '19', zustand: '4' };

test('a button left busy by a lost connection alone says so, and one left busy by any failure names the request', ({ app }) => {
  const page = (body) => `import { useState } from 'react'; import { toast } from 'sonner'; export function Cup() { const [busy, setBusy] = useState(false); return <button disabled={busy} onClick={async () => { setBusy(true); ${body} }}>{busy ? 'Saving…' : 'Save cup'}</button>; }`;
  const send = "const r = await fetch('/api/cup', { method: 'POST' });"; const deps = { react: '19', sonner: '2' };
  assert.match(only(app(page(`${send} setBusy(false); if (!r.ok) toast.error('Could not save it.');`), deps), 'stuck').says, /: if the connection fails, the button stays switched off.* until the part of the screen that keeps it so is closed or the page is reloaded, and nothing says why; the server's own errors are shown\.$/);
  assert.match(only(app(page(`${send} setBusy(false);`), deps), 'stuck').says, /: if the connection fails, .* and nothing says why\.$/);
  assert.match(only(app(page(`${send} if (r.ok) setBusy(false);`), deps), 'stuck').says, /: if the request fails, .* and nothing says why\.$/);
  assert.match(only(app(page(`${send} if (!r.ok) { toast.error('Could not save it.'); return; } setBusy(false);`), deps), 'stuck').says, /: if the request fails, .* and over a lost connection nothing says why\.$/);
});
test('a press that sends several requests: the report names the one that fails without a word', ({ app }) => {
  const page = (after) => `import { toast } from 'sonner'; const api = { removeCup: async () => { const r = await fetch('/api/cup', { method: 'DELETE' }); if (!r.ok) throw new Error('no'); }, restock: async () => { const r = await fetch('/api/stock', { method: 'POST' }); if (!r.ok) throw new Error('no'); } };\nexport const Cup = () => <button onClick={async () => { ${after} }}>Delete cup</button>;`; const deps = { react: '19', sonner: '2' };
  assert.match(only(app(page("try { await api.removeCup(); } catch { toast.error('Could not delete it.'); return; } await api.restock();"), deps), 'quiet').says, /restock/);
  const two = `import { removeCup, restock } from './api'; import { toast } from 'sonner';\nexport const Cup = () => <button onClick={async () => { try { await removeCup('/api/cup'); } catch { toast.error('Could not delete it.'); return; } await restock('/api/stock'); }}>Delete cup</button>;`;
  const api = "const send = async (url, method) => { const r = await fetch(url, { method }); if (!r.ok) throw new Error('no'); };\nexport const removeCup = (url) => send(url, 'DELETE');\nexport const restock = (url) => send(url, 'POST');";
  const f = only(app({ 'src/api.ts': api, 'src/App.tsx': two }, deps), 'quiet'); assert.equal(f.says, 'Pressing “Delete cup”: if “restock” fails, nothing on the screen says so.');
  assert.equal(only(app({ 'src/api.ts': api, 'src/App.tsx': two.replace("await restock('/api/stock');", '').replace(" } catch { toast.error('Could not delete it.'); return; }", ' } catch {}') }, deps), 'quiet').says, 'Pressing “Delete cup”: if the request fails, nothing on the screen says so.');
});
test('several requests below one call are each named by where they part, not by what holds them all', ({ app }) => {
  const deps = { react: '19', '@tanstack/react-query': '5', sonner: '2' };
  const api = "const ROOT = process.env.API; const call = async (url, method) => { const r = await fetch(url, { method }); if (!r.ok) throw new Error('no'); };\nexport const dropAccount = () => call(ROOT + '/account', 'DELETE');\nexport const signOut = () => call(ROOT + '/session', 'DELETE');\nexport const send = (url) => call(url, 'POST');";
  const page = (hook, says = 'Delete account') => app({ 'src/api.ts': api, 'src/hook.ts': `import { useMutation } from '@tanstack/react-query'; import { toast } from 'sonner'; import { dropAccount, signOut, send } from './api';\n${hook}`, 'src/App.tsx': `import { useAccount } from './hook';\nconst Danger = ({ onDrop }) => <button onClick={() => onDrop()}>${says}</button>;\nexport function Account() { const { onDeleteAccount } = useAccount(); return <Danger onDrop={() => onDeleteAccount()} />; }` }, deps);
  const after = (then) => `export function useAccount() { const drop = useMutation({ mutationFn: () => dropAccount(), onSuccess: () => { ${then} }, onError: () => toast.error('Could not delete it.') }); return { onDeleteAccount: () => drop.mutate() }; }`;
  const out = only(page(after('signOut().catch(() => undefined);')), 'quiet').says; assert.match(out, /“sign out” fails/); assert.doesNotMatch(out, /on delete account/); // deleting is told
  // The same where the one that is told has its address written out, and so a place of its own.
  assert.match(only(page(after('signOut().catch(() => undefined);').replace('dropAccount()', "send('/api/account')")), 'quiet').says, /“sign out” fails/);
  // Side by side, whichever of the two is silent.
  const both = (a, b) => `export function useAccount() { return { onDeleteAccount: async () => { ${a} ${b} } }; }`; const tell = (x) => `try { await ${x}; } catch { toast.error('Could not do it.'); }`; const hush = (x) => `await ${x}.catch(() => undefined);`;
  assert.match(only(page(both(tell('dropAccount()'), hush('signOut()'))), 'quiet').says, /“sign out” fails/);
  assert.match(only(page(both(hush('dropAccount()'), tell('signOut()'))), 'quiet').says, /“drop account” fails/);
  // The same call twice: its name tells nothing apart, the address does; where that is not known, no name is given.
  const twice = (a, b) => `const [one, two] = [${a}, ${b}];\n${both(tell('send(one)'), hush('send(two)'))}`;
  assert.match(only(page(twice("'/api/cups'", "'/api/lids'")), 'quiet').says, /“lids” fails/);
  assert.match(only(page(twice("'/api/cups/1'", "'/api/cups/2'")), 'quiet').says, /: if the request fails/);
  // In a loop, or beside each other in one Promise.all, what goes over them is no name.
  assert.match(only(page(both(tell('dropAccount()'), "await Promise.all([1, 2].map((id) => signOut(id))).catch(() => undefined);")), 'quiet').says, /“sign out” fails/);
  // Two letters say nothing.
  assert.match(only(page(`const e = () => signOut(); const t = () => send('/api/' + Math.random());\n${both(tell('dropAccount()'), hush('t()'))}`), 'quiet').says, /: if the request fails/);
});

test('“it worked” is false of one request: it goes by the request it is about, once', ({ app }) => {
  const api = "export const saveSettings = (url) => fetch(url, { method: 'PUT' }).catch(() => null);";
  const page = (label) => app({ 'src/api.ts': api, 'src/App.tsx': `import { saveSettings } from './api'; import { toast } from 'sonner';\nexport const Bell = () => <button onClick={async () => { await saveSettings('/api/settings'); toast.success('Notifications are on'); }}>${label}</button>;` }, { react: '19', sonner: '2' });
  assert.equal(only(page('Turn on'), 'done').says, 'Pressing “Turn on”: if “save settings” fails, the screen still says it worked: “Notifications are on”.');
  assert.equal(only(page('Save settings'), 'done').says, 'Pressing “Save settings”: if the request fails, the screen still says it worked: “Notifications are on”.');
});

test('a list read page by page with useSWRInfinite does not go by the name of the hook', ({ app }) => {
  const page = "import useSWRInfinite from 'swr/infinite'; const get = (url) => fetch(url).then((r) => r.json()); const useAPIInfinite = (key, get) => useSWRInfinite(key, get);\nexport function Notes() { const { data } = useAPIInfinite((i) => `/api/notes?page=${i}`, get); return data?.length ? <ul>{data.map((n) => <li key={n.id}>{n.title}</li>)}</ul> : <p>No notes yet</p>; }";
  assert.doesNotMatch(only(app(page, { react: '19', swr: '2' }), 'none').says, /swr|infinite/i);
});

test('a server\'s error kept where the answer goes is a fault; one kept as an error and shown is told', ({ app }) => {
  const page = (first, bad, good, shows) => `import { useState } from 'react'; export function Cup() { const [state, setState] = useState(${first}); const [error, setError] = useState(null); return <><button onClick={async () => { try { const r = await fetch('/api/cup', { method: 'POST' }); ${bad} ${good} } catch { alert('No connection.'); } }}>Pour</button>{error && <p>{error}</p>}${shows}</>; }`; const deps = { react: '19' };
  const text = "const body = await r.text();";
  assert.deepEqual(app(page("{ kind: 'idle' }", `if (!r.ok) { ${text} setState({ kind: 'error', message: \`\${r.status}: \${body}\` }); return; }`, "setState({ kind: 'done' });", "{state.kind === 'error' && <p>{state.message}</p>}{state.kind === 'done' && <p>Enjoy.</p>}"), deps).map((f) => f.says), []);
  assert.deepEqual(app(page('null', `if (!r.ok) { ${text} setError(body); return; }`, 'setState(await r.json());', '{state && <p>{state.name}</p>}'), deps).map((f) => f.says), []);
  only(app(page('null', '', 'setState(await r.json());', '{state && <p>{state.name}</p>}'), deps), 'body');
  only(app(page('{}', '', 'const cup = await r.json(); setState({ cup });', '{state.cup && <p>{state.cup.name}</p>}'), deps), 'body');
});
test('a server\'s error in an object unlike an answer is a fault when the screen draws it as one, or not at all', ({ app }) => {
  const page = (set, shows, caught = "alert('No connection.');") => `import { useState } from 'react'; export function Cup() { const [st, setSt] = useState({ kind: 'idle' }); return <><button onClick={async () => { try { const r = await fetch('/api/cup', { method: 'POST' }); const data = await r.json(); ${set} } catch { ${caught} } }}>Pour</button>${shows}</>; }`;
  only(app(page('setSt({ ok: r.ok, data });', '{st.data && <p>{st.data.name}</p>}'), { react: '19' }), 'body');
  assert.doesNotMatch(app(page('setSt({ ok: r.ok, data });', '{st.data && <p>{st.data.name}</p>}', ''), { react: '19' }).map((f) => f.says).join(), /server's own errors are shown/);
  const kind = "setSt(r.ok ? { kind: 'done' } : { kind: 'broken', data });"; assert.equal(app(page(kind, "{st.kind === 'taken' && <p>That cup is taken.</p>}{st.kind === 'done' && <p>Enjoy.</p>}"), { react: '19' }).length, 1);
  for (const [use, more] of [['{null}', "useEffect(() => { if (st.kind === 'broken') toast.error('Could not pour it.'); }, [st]);"], ["<input aria-invalid={st.kind === 'broken'} />", ''], ['<Result state={st} />', ''], ['{null}', 'useTell(st);'], ["<Result item={() => (st.kind === 'broken' ? <p>Could not pour it.</p> : null)} />", '']]) none(app(page(kind, use).replace("import { useState } from 'react';", "import { useEffect, useState } from 'react'; import { toast } from 'sonner'; import { Result } from 'some-kit'; const useTell = (st) => useEffect(() => { if (st.kind === 'broken') toast.error('Could not pour it.'); }, [st]);").replace('return <>', `${more} return <>`), { react: '19', sonner: '2' }));
  for (const only1 of ["{st.kind === 'done' && <Card cup={st.data} />}", "{st.kind === 'done' && <img src={st.data.img} />}", "<input disabled={st.kind === 'done'} />", "<Card render={() => (st.kind === 'done' ? <p>Enjoy.</p> : null)} />"]) assert.equal(app(page(kind, only1).replace("import { useState } from 'react';", "import { useState } from 'react'; import { Card } from 'some-kit';"), { react: '19' }).length, 1, only1);
  for (const hook of ["useQuery({ queryKey: ['cups'], queryFn: async () => 1, enabled: st.kind === 'idle' });", 'useForm({ defaultValues: { name: st.kind } });']) assert.equal(app(page(kind, "{st.kind === 'done' && <p>Enjoy.</p>}").replace("import { useState } from 'react';", "import { useState } from 'react'; import { useQuery } from '@tanstack/react-query'; import { useForm } from 'react-hook-form';").replace('return <>', `${hook} return <>`), { react: '19', '@tanstack/react-query': '5', 'react-hook-form': '7' }).length, 1, hook);
  none(app(page(kind, "{st.kind === 'broken' && <p>Could not pour it: {st.data.why}</p>}{st.kind === 'done' && <p>Enjoy.</p>}"), { react: '19' }));
});
test('a button is named by what it says before the press', ({ app }) => {
  assert.match(only(app("import { useState } from 'react'; export function Copy({ text }) { const [copied, setCopied] = useState(false); return <button onClick={() => { navigator.clipboard.writeText(text); setCopied(true); }}><span>{copied ? 'Copied' : 'Copy'}</span></button>; }", { react: '19' }), 'done').says, /^Pressing “Copy”: if the browser refuses, the screen still says it worked: “Copied”\.$/);
});
test('a translated text is read from the app\'s own file of texts', ({ app, scan }) => {
  const deps = { react: '19', 'react-i18next': '15', sonner: '2' }; const cup = (use, key, more = '') => `import { useTranslation } from 'react-i18next'; import { toast } from 'sonner'; export function Cup({ name }) { ${use} return <button onClick={async () => { try { const r = await fetch('/api/cup', { method: 'DELETE' }); if (!r.ok) throw new Error('no'); } catch (e) { ${more} } }}>{t(${key})}</button>; }`;
  const texts = { 'src/locales/en/cups.json': '{ "delete": { "one": "Delete cup" }, "delete.all": "Delete all", "named": "Delete {{name}}" }', 'src/locales/en/common.json': '{ "delete": { "one": "Remove" }, "count_other": "Delete them" }', 'src/locales/es/cups.json': '{ "delete": { "one": "Borrar" } }' };
  for (const [use, key, label] of [["const { t } = useTranslation('cups');", "'delete.one'", 'Delete cup'], ["const { t } = useTranslation(['common', 'cups']);", "'cups:delete.one'", 'Delete cup'], ["const { t } = useTranslation(['common', 'cups']);", "'delete.one'", 'Remove'], ["const [t] = useTranslation('cups');", "'delete.all'", 'Delete all'], ["const { t } = useTranslation('cups', { keyPrefix: 'delete' });", "'one'", 'Delete cup'],
    ["const { t } = useTranslation('common');", "'count', { count: 2 }", 'Delete them'], ["const { t } = useTranslation();", "'nowhere', 'Delete it'", 'Delete it'], ["const { t } = useTranslation('cups');", "'named', { name: 'Ada' }", 'Delete Ada']]) assert.match(only(app({ ...texts, 'src/App.tsx': cup(use, key) }, deps), 'quiet').says, new RegExp(`^Pressing “${label}”`), key);
  assert.match(only(app({ ...texts, 'src/App.tsx': cup("const { t } = useTranslation('cups');", "'nowhere'") }, deps), 'quiet').says, /^Pressing a button in Cup/); // a name no file holds is no text
  assert.deepEqual(app({ ...texts, 'src/App.tsx': cup("const { t } = useTranslation('cups');", "'delete.one'", "toast.error(t('failed'));") }, deps).map((f) => f.says), []);
  assert.deepEqual(app({ ...texts, 'src/App.tsx': "import { useTranslations } from 'next-intl'; export function Cup() { const t = useTranslations('delete'); return <button onClick={async () => { try { const r = await fetch('/api/cup', { method: 'DELETE' }); if (!r.ok) throw new Error('no'); } catch (e) { alert(t('one')); } }}>{t('one')}</button>; }" }, { react: '19', 'next-intl': '4' }).map((f) => f.says), []);
});
test('a hint to the browser is no request, a reset button does not send, and a link needs no language', ({ app, put, scan }) => {
  const told = "<button onClick={async () => { try { const r = await fetch('/api/pot', { method: 'DELETE' }); if (!r.ok) throw new Error('no'); } catch { alert('Could not delete it.'); } }}>Delete pot</button>";
  none(app(`import { preconnect } from 'react-dom'; const warm = () => { preconnect('https://api.cups.example', { crossOrigin: 'anonymous' }); }; export const Cup = () => <>${told}<button onMouseEnter={warm} onClick={warm}>Open</button></>;`, { react: '19' }));
  const form = (send) => `${HOOKS}function Send({ busy, children }) { return <button aria-busy={busy} onClick={(e) => { if (busy) e.preventDefault(); }}>{children}</button>; } export function Cup() { const [busy, setBusy] = useState(false); return <form onSubmit={async () => { setBusy(true); try { const r = await fetch('/api/cups', { method: 'POST' }); if (!r.ok) throw new Error('no'); } catch { alert('Could not add it.'); } finally { setBusy(false); } }}>${send}<button type="reset">Create another</button></form>; }`;
  assert.deepEqual(kinds(app(form('<Send busy={busy}>Add cup</Send>'), { react: '19' })), []); assert.match(only(app(form('<button>Add cup</button>'), { react: '19' }), 'twice').says, /Add cup/); only(app(form('<button aria-busy={busy}>Add cup</button>'), { react: '19' }), 'twice'); // saying it is busy stops nobody
  put('package.json', { dependencies: { react: '19', next: '16', 'next-intl': '4' } }); put('src/App.tsx', `export const Pot = () => ${told};`); for (const p of ['page', 'cups/page', 'cups/new/page', 'pots/page']) put(`app/[locale]/${p}.tsx`, "import { Pot } from '../src/App'; export default function Page() { return <Pot />; }");
  put('app/nav.tsx', "import Link from 'next/link'; export const Nav = () => <><Link href=\"/cups/new\">New</Link><Link href=\"/cups/old/er\">Old</Link></>;"); assert.deepEqual(scan().findings.filter((f) => f.kind === 'link').map((f) => f.says.match(/to (\S+),/)[1]), ['/cups/old/er']);
  put('package.json', { dependencies: { react: '19', next: '16' } }); assert.equal(scan().findings.filter((f) => f.kind === 'link').length, 2); // where nothing puts the language there
});
test('requests through one home-made client are judged each where the app calls it: a doubt about one is none about the others', ({ put, scan }) => {
  put('package.json', { dependencies: { react: '19' } }); put('src/api.ts', "async function go(url, o) {\n  const r = await fetch(url, o); if (!r.ok) throw new Error('no'); return r.json(); }\nexport default { delete: (u) => go('/api/' + u, { method: 'DELETE' }) };");
  put('src/cups.ts', "import api from './api'; const base = 'shelf';\nexport const deleteCup = (id) => api.delete(`${base}/cups/${id}`);\nexport const deletePot = (id) => api.delete(`${base}/pots/${id}`);\nexport const deleteTray = (id) => api.delete(`${base}/trays/${id}`);");
  put('src/App.tsx', "import { deleteCup, deletePot, deleteTray } from './cups'; import { passOn } from 'some-kit';\nexport const App = () => <><button onClick={async () => { try { await deleteCup(1); } catch { alert('Could not delete it.'); } }}>Delete cup</button><button onClick={async () => { try { await deletePot(1); } catch {} }}>Delete pot</button><button onClick={async () => { try { await deleteTray(1); } catch (e) { passOn(e); } }}>Delete tray</button></>;");
  const r = scan(); assert.deepEqual(r.findings.map((f) => [f.kind, f.says.match(/“([^”]*)”/)[1]]), [['quiet', 'Delete pot']], JSON.stringify(r.findings)); assert.deepEqual(r.unsure.flatMap((u) => u.where).length, 1, JSON.stringify(r.unsure)); assert.ok(r.read.followed >= 2 && r.read.followed === r.read.asks - 1, JSON.stringify(r.read));
});
test('what is put on an error is shown to nobody, and can still be read from it', ({ app }) => {
  const page = (caught) => ({ 'src/api.ts': "export const del = async (u) => { const r = await fetch(u, { method: 'DELETE' }); if (!r.ok) { const err = new Error('no'); err.status = r.status; err.info = await r.json(); throw err; } };", 'src/App.tsx': `import { del } from './api'; export const Cup = () => <button onClick={async () => { ${caught} }}>Delete cup</button>;` });
  for (const caught of ["await del('/api/cups/1');", "try { await del('/api/cups/1'); } catch (e) { e.seen = true; }"]) assert.match(only(app(page(caught), { react: '19' }), 'quiet').says, /if the request fails, nothing/, caught);
  none(app(page("try { await del('/api/cups/1'); } catch (e) { alert(e.status ? 'The server said no.' : 'No connection.'); }"), { react: '19' }));
});
test('a tree that draws itself for its children is worked through, and what stands beside it is pressed', ({ app, scan }) => {
  const page = (told) => `import { toast } from 'sonner'; function Row({ item }) { return <li>{item.name}<button onClick={async () => { try { const r = await fetch('/api/cups/' + item.id, { method: 'DELETE' }); if (!r.ok) throw new Error('no'); } catch { ${told ? "toast.error('Could not delete it.');" : ''} } }}>Delete cup</button>{item.children?.length ? <ul>{item.children.map((x) => (x.last ? <Row key={x.id} item={x} /> : <Shelf key={x.id} item={x} />))}</ul> : null}</li>; }
function Shelf({ item }) { return <Row item={item} />; } export const Cups = ({ cups }) => <ul>{cups.map((x) => <Row key={x.id} item={x} />)}</ul>;`;
  assert.match(only(app(page(false), { react: '19', sonner: '2' }), 'quiet').says, /Delete cup/); none(app(page(true), { react: '19', sonner: '2' })); assert.deepEqual(scan().unsure, []);
  const box = (inside) => `const Box = ({ children }) => <div>{children}</div>; export const Cup = () => <Box><Box><Box><Box><Box>${inside}</Box></Box></Box></Box></Box>;`;
  assert.match(only(app(box("<button onClick={async () => { try { await fetch('/api/cup', { method: 'DELETE' }); } catch {} }}>Delete cup</button>"), { react: '19' }), 'quiet').says, /Delete cup/); // a box in a box is no tree
  const stack = (caught, shown) => `${HOOKS}const Flex = ({ children }) => <div>{children}</div>; const Stack = ({ children }) => <Flex>{children}</Flex>; export function Cup() { const [bad, setBad] = useState(false); return <Stack><button onClick={async () => { try { const r = await fetch('/api/pot', { method: 'DELETE' }); if (!r.ok) throw new Error('no'); } catch { setBad(true); } }}>Delete pot</button><Stack><Stack>${shown}<button onClick={async () => { try { const r = await fetch('/api/cup', { method: 'DELETE' }); if (!r.ok) throw new Error('no'); } catch { ${caught} } }}>Delete cup</button></Stack></Stack></Stack>; }`;
  assert.match(only(app(stack('', '{bad && <p role="alert">Could not delete it.</p>}'), { react: '19' }), 'quiet').says, /Delete cup/); none(app(stack('setBad(true);', '{bad && <p role="alert">Could not delete it.</p>}'), { react: '19' })); // nor is a stack in a stack that stands on one more
  const table = (caught) => `const Cell = ({ render }) => <td>{render()}</td>; const Table = ({ rows, render }) => <table>{rows.map((r) => <Cell key={r.id} render={() => render(r)} />)}</table>; export const Shops = ({ shops }) => <Table rows={shops} render={(s) => <Table rows={s.cups} render={(c) => <button onClick={async () => { try { const r = await fetch('/api/cups/' + c.id, { method: 'DELETE' }); if (!r.ok) throw new Error('no'); } catch { ${caught} } }}>Delete cup</button>} />} />;`;
  assert.match(only(app(table(''), { react: '19' }), 'quiet').says, /Delete cup/); none(app(table("alert('Could not delete it.');"), { react: '19' })); // nor a table in a table, whose cells are drawn by a function handed in
  const tree = "const List = ({ rows, render }) => <ul>{rows.map((r) => <li key={r.id}>{render(r)}</li>)}</ul>; const Row = ({ cup }) => <>{cup.name}<List rows={cup.cups} render={(c) => <Row cup={c} />} /></>; export const Cups = ({ cup }) => <><Row cup={cup} /><button onClick={async () => { try { await fetch('/api/cup', { method: 'DELETE' }); } catch {} }}>Delete cup</button></>;";
  only(app(tree, { react: '19' }), 'quiet'); assert.deepEqual(scan().unsure, []); // a row that writes that function itself is one
});
test('a list whose name holds "form" or "table" is a list', ({ app }) => {
  for (const name of ['platforms', 'tables']) only(app(`export function Shelf({ ${name} }) { return <ul>{${name}.map((x) => <li key={x.id}><button onClick={async () => { await fetch('/api/cup/' + x.id, { method: 'DELETE' }); }}>Delete cup</button></li>)}</ul>; }`, { react: '19' }), 'quiet');
});
test('a button in a cell of a table, or an entry of a menu, is pressed too', ({ app }) => {
  const press = (told) => `async () => { try { const r = await fetch('/api/cup', { method: 'DELETE' }); if (!r.ok) throw new Error('no'); } catch (e) { ${told ? "toast.error('Could not delete it.');" : ''} } }`; const T = "import { toast } from 'sonner';\n";
  const grid = `import { useReactTable, getCoreRowModel, flexRender } from '@tanstack/react-table'; export function Grid({ columns, data }) { const table = useReactTable({ data, columns, getCoreRowModel: getCoreRowModel() }); return <table><thead>{table.getHeaderGroups().map((g) => <tr key={g.id}>{g.headers.map((h) => <th key={h.id}>{flexRender(h.column.columnDef.header, h.getContext())}</th>)}</tr>)}</thead><tbody>{table.getRowModel().rows.map((row) => <tr key={row.id}>{row.getVisibleCells().map((cell) => <td key={cell.id}>{flexRender(cell.column.columnDef.cell, cell.getContext())}</td>)}</tr>)}</tbody></table>; }`;
  const ways = {
    'render of a column': (told) => ({ 'src/App.tsx': `${T}import { Table } from 'antd'; export function Cups({ cups }) { const columns = [{ title: 'Name', dataIndex: 'name' }, { title: 'Actions', render: (_, cup) => <button onClick={${press(told)}}>Delete cup</button> }]; return <Table columns={columns} dataSource={cups} />; }` }),
    'cell of a column': (told) => ({ 'src/Grid.tsx': grid, 'src/columns.tsx': `${T}export const columns = [{ accessorKey: 'name', header: 'Name' }, { id: 'actions', cell: ({ row }) => <button onClick={${press(told)}}>Delete cup</button> }];`, 'src/App.tsx': "import { Grid } from './Grid'; import { columns } from './columns'; export const Cups = ({ cups }) => <Grid columns={columns} data={cups} />;" }),
    'cell from the helper': (told) => ({ 'src/Grid.tsx': grid, 'src/App.tsx': `${T}import { createColumnHelper } from '@tanstack/react-table'; import { Grid } from './Grid'; const helper = createColumnHelper(); export const Cups = ({ cups }) => <Grid data={cups} columns={[helper.accessor('name', { header: 'Name' }), helper.display({ id: 'actions', cell: () => <button onClick={${press(told)}}>Delete cup</button> })]} />;` }),
    'cell of version 9': (told) => ({ 'src/Grid.tsx': "import { FlexRender } from '@tanstack/react-table'; export const Grid = ({ table }) => <table><tbody>{table.getRowModel().rows.map((row) => <tr key={row.id}>{row.getVisibleCells().map((cell) => <td key={cell.id}><FlexRender cell={cell} /></td>)}</tr>)}</tbody></table>;", 'src/App.tsx': `${T}import { createColumnHelper, useTable } from '@tanstack/react-table'; import { Grid } from './Grid'; const helper = createColumnHelper(); export function Cups({ cups }) { const table = useTable({ data: cups, columns: helper.columns([helper.accessor('name', { header: 'Name' }), helper.display({ id: 'actions', cell: () => <button onClick={${press(told)}}>Delete cup</button> })]), other: helper.unheardOf() }); return <Grid table={table} />; }` }),
    'cell of the table itself': (told) => ({ 'src/App.tsx': `${T}import { useTable } from '@tanstack/react-table'; export function Cups({ cups }) { const table = useTable({ data: cups, columns: [{ id: 'actions', cell: () => <button onClick={${press(told)}}>Delete cup</button> }] }); return <table><tbody>{table.getRowModel().rows.map((row) => <tr key={row.id}>{row.getVisibleCells().map((cell) => <td key={cell.id}><table.FlexRender cell={cell} /></td>)}</tr>)}</tbody></table>; }` }),
    'entry under another, named by its label': (told) => ({ 'src/App.tsx': `${T}import { Menu } from 'antd'; export const Cup = () => <Menu items={[{ name: 'more', label: 'More', children: [{ type: 'divider' }, { name: 'del-cup', onClick: ${press(told)}, label: <span>Delete cup</span> }] }]} />;` }),
    'entry of a menu': (told) => ({ 'src/App.tsx': `${T}import { Dropdown } from 'antd'; export const Cup = () => <Dropdown menu={{ items: [{ key: 'gone', label: 'Delete cup', onClick: ${press(told)} }] }}><button>More</button></Dropdown>;` }),
  };
  for (const [name, files] of Object.entries(ways)) { const deps = { react: '19', antd: '5', sonner: '2', '@tanstack/react-table': '8' }; assert.match(only(app(files(false), deps), 'quiet').says, /^Pressing “Delete cup”/, name); assert.deepEqual(app(files(true), deps).map((f) => f.says), [], name); }
});
test('a press that opens the file chooser sends nothing itself, and a listener taken off is not called', ({ app }) => {
  const pick = (body) => `export function Upload() { return <div onClick={() => { const input = document.getElementById('cups'); if (input) { const change = async () => { const r = await fetch('/api/cups', { method: 'POST' }); if (!r.ok) alert('Could not upload them.'); }; ${body} } }}>Upload cups</div>; }`;
  assert.deepEqual(app(pick("input.removeEventListener('change', change); input.addEventListener('change', change); input.click();"), { react: '19' }).filter((f) => f.kind === 'twice').map((f) => f.says), []);
  assert.equal(app(pick('change();'), { react: '19' }).filter((f) => f.kind === 'twice').length, 1);
});
test('a translated text that could be another, or is none, is not guessed', ({ app }) => {
  const deps = { react: '19', 'react-i18next': '15' }; const cup = (use, label, inside = '') => `import { useState } from 'react'; import { useTranslation } from 'react-i18next'; export function Cup() { ${use} const [bad, setBad] = useState(''); return <>{bad && <p>{bad}</p>}<button onClick={async () => { try { const r = await fetch('/api/cup', { method: 'DELETE' }); if (!r.ok) throw new Error('no'); } catch { ${inside} } }}>{t('${label}')}</button></>; }`;
  const says = (files, use, label) => only(app({ ...files, 'src/App.tsx': cup(use, label) }, deps), 'quiet').says; const two = { 'src/locales/en/common.json': '{ "drop": "Drop the cup" }', 'src/locales/en/admin.json': '{ "drop": "Drop the user", "ban": "Ban the user" }' };
  assert.match(says(two, 'const { t } = useTranslation();', 'drop'), /^Pressing a button in Cup/); assert.match(says(two, "const { t } = useTranslation('common');", 'ban'), /^Pressing a button in Cup/); assert.match(says(two, "const { t } = useTranslation('admin');", 'drop'), /“Drop the user”/);
  assert.match(says(two, 'const { t } = useTranslation(globalThis.part);', 'ban'), /^Pressing a button in Cup/);
  assert.match(says({ ...two, 'src/locales/en/translation.json': '{ "drop": "Drop it" }' }, 'const { t } = useTranslation();', 'drop'), /“Drop it”/); assert.match(says({ 'src/locales/en/ui.json': '{ "ban": "Ban them" }' }, "const { t } = useTranslation('ui');", 'ban'), /“Ban them”/);
  assert.match(says({ 'src/locales/en/translation.json': '{ "drop": "Drop {n, plural, one {# cup} other {# cups}}" }' }, 'const { t } = useTranslation();', 'drop'), /^Pressing a button in Cup/);
});
test('an empty text falls back to its name, so a failure told by it is told', ({ app }) => {
  none(app({ 'src/locales/en/translation.json': '{ "Could not delete the cup": "" }', 'src/App.tsx': "import { useState } from 'react'; import { useTranslation } from 'react-i18next'; export function Cup() { const { t } = useTranslation(); const [bad, setBad] = useState(''); return <>{bad && <p>{bad}</p>}<button onClick={async () => { try { const r = await fetch('/api/cup', { method: 'DELETE' }); if (!r.ok) throw new Error('no'); } catch { setBad(t('Could not delete the cup')); } }}>Delete</button></>; }" }, { react: '19', 'react-i18next': '15' }));
});
test('a cell that needs more than the scan can give it costs that cell, not the page; an entry switched off is not pressed', ({ app }) => {
  const deps = { react: '19', antd: '5', sonner: '2' }; const T = "import { toast } from 'sonner'; import { Table, Menu } from 'antd';\n"; const send = (then) => `async () => { try { const r = await fetch('/api/cup', { method: 'DELETE' }); if (!r.ok) throw new Error('no'); ${then} } catch { toast.error('Could not delete it.'); } }`;
  const other = "<button onClick={async () => { try { await fetch('/api/pot', { method: 'DELETE' }); } catch {} }}>Delete pot</button>"; const page = (columns) => `${T}export const Cups = ({ cups }) => <><Table dataSource={cups} columns={[${columns}]} />${other}</>;`; // what stands after the table is lost with a page that breaks at it
  none(app(`${T}export const Cups = ({ cups }) => <Table dataSource={cups} columns={[{ render: (_, cup, __, action) => <a onClick={${send("action.reload(); toast.success('Gone.');")}}>Delete</a> }]} />;`, deps));
  for (const column of ["{ render: (_, cup, __, { loading }) => <i>{String(loading)}</i> }", '{ render: () => { throw new Error("not here"); } }', '{ render: () => undefined.name }']) assert.match(only(app(page(column), deps), 'quiet').says, /Delete pot/, column);
  none(app(`${T}export const Cup = () => <Menu items={[{ label: 'Delete cup', disabled: true, onClick: async () => { try { await fetch('/api/cup', { method: 'DELETE' }); } catch {} } }, { label: 'Delete pot', onClick: ${send('')} }]} />;`, deps));
});
test('a router, a form and a table are no lists, and a text comes from the nearest app', ({ app, put, scan }) => {
  none(app("import { useForm } from 'some-forms'; export function Cup() { const form = useForm(); return <button onClick={async () => { const r = await fetch('/api/cup', { method: 'POST' }).catch(() => null); if (!r?.ok) form.some((x) => alert('Could not save it.')); }}>Save cup</button>; }", { react: '19' }));
  put('package.json', { dependencies: { react: '19', 'react-i18next': '15' } }); put('src/App.tsx', 'export const App = () => null;'); put('cups/locales/en.json', '{ "drop": "Drop the cup" }'); put('users/locales/en.json', '{ "drop": "Drop the user", "ban": "Ban the user" }');
  const button = (key) => `import { useTranslation } from 'react-i18next'; export function Cup() { const { t } = useTranslation(); return <button onClick={async () => { await fetch('/api/cup', { method: 'DELETE' }); }}>{t('${key}')}</button>; }`;
  put('cups/Cup.tsx', button('drop')); assert.match(only(scan().findings, 'quiet').says, /“Drop the cup”/); put('cups/Cup.tsx', button('ban')); assert.match(only(scan().findings, 'quiet').says, /^Pressing a button in Cup/);
});
test('an empty state in a translated text is an empty state', ({ app }) => {
  assert.match(only(app({ 'src/messages/en.json': '{ "cups": { "none": "No cups yet" } }', 'src/App.tsx': "import { useQuery } from '@tanstack/react-query'; import { useTranslation } from 'react-i18next'; export function Cups() { const { t } = useTranslation(); const { data, isLoading } = useQuery({ queryKey: ['cups'], queryFn: async () => { const r = await fetch('/api/cups'); if (!r.ok) throw new Error('no'); return r.json(); } }); if (isLoading) return <p>Loading…</p>; const cups = data ?? []; return cups.length ? <ul>{cups.map((c) => <li key={c.id}>{c.name}</li>)}</ul> : <p>{t('cups.none')}</p>; }" }, { react: '19', '@tanstack/react-query': '5', 'react-i18next': '15' }), 'none').says, /the screen says “No cups yet”/);
});
test('1: the !ok path tells and throws, the rejected fetch reaches no catch: the fault names the lost connection and not the server', ({ app }) => {
  const f = only(app({ 'src/notifications.ts': STORE, 'src/lib/api-client.ts': WRAP(BARE), 'src/App.tsx': REMOVE }, ZUSTAND), 'quiet');
  assert.equal(f.rule, 1); assert.equal(f.harm, 4);
  assert.match(f.says, /^Pressing “Remove”: if the connection fails, nothing on the screen says so; the server's own errors are shown\.$/);
  assert.doesNotMatch(f.says, /the (?:request fails|server answers with an error)/);
  // the same wrapper behind a mutation, named by its function (“delete comment”)
  const del = "import { useMutation } from '@tanstack/react-query';\nimport { api } from './lib/api-client';\nexport const deleteComment = ({ commentId }) => api.delete(`/comments/${commentId}`);\nexport const useDeleteComment = () => useMutation({ mutationFn: deleteComment });\n";
  const page = "import { useDeleteComment } from './delete-comment';\nexport const Comment = ({ id }) => { const del = useDeleteComment(); return <button onClick={() => del.mutate({ commentId: id })}>Delete</button>; };";
  const g = only(app({ 'src/notifications.ts': STORE, 'src/lib/api-client.ts': WRAP(BARE), 'src/delete-comment.ts': del, 'src/App.tsx': page }, { ...ZUSTAND, '@tanstack/react-query': '5' }), 'quiet');
  assert.equal(g.rule, 1); assert.match(g.says, /^“delete comment” can fail without a word when the connection fails: the person goes on as if it had worked; the server's own errors are shown\. It runs after pressing “Delete”\.$/);
  assert.doesNotMatch(g.says, /the (?:request fails|server answers with an error)/);
});

test('1: the same wrapper with a try/catch around fetch that tells reaches the catch path: no fault', ({ app }) => {
  none(app({ 'src/notifications.ts': STORE, 'src/lib/api-client.ts': WRAP(NET), 'src/App.tsx': REMOVE }, ZUSTAND));
});

test('1: an axios response-error interceptor that tells, through the same store: no fault', ({ app }) => {
  const api = "import axios from 'axios';\nimport { useNotifications } from '../notifications';\nexport const api = axios.create({});\napi.interceptors.response.use((r) => r.data, (error) => { const message = error.response?.data?.message || error.message; useNotifications.getState().addNotification({ type: 'error', title: 'Error', message }); return Promise.reject(error); });\n";
  none(app({ 'src/notifications.ts': STORE, 'src/lib/api-client.ts': api, 'src/App.tsx': REMOVE }, { ...ZUSTAND, axios: '1' }));
});

// A read pressed from a button (a screen's opening loads are judged apart, in loadsOf, and never reach shown()).
test('1: a list loaded by a press through the !ok-telling wrapper reaches the untold lost connection: the read wording names it; through plain fetch it does not', ({ app }) => {
  const page = `${HOOKS}import { loadOrders } from './orders';\nexport function Orders() { const [orders, setOrders] = useState(null); return <button onClick={() => { loadOrders().then(setOrders); }}>Show orders</button>; }`;
  const f = only(app({ 'src/notifications.ts': STORE, 'src/lib/api-client.ts': WRAP(BARE), 'src/orders.ts': "import { api } from './lib/api-client';\nexport const loadOrders = () => api.get('/orders');\n", 'src/App.tsx': page }, ZUSTAND), 'quiet-read');
  assert.match(f.says, /^If “orders” cannot be loaded over a lost connection, the page keeps what it had, or stays empty, and nothing says so; the server's own errors are shown\. It runs after pressing “Show orders”\.$/);
  const g = only(app({ 'src/orders.ts': "export const loadOrders = () => fetch('/orders').then((r) => { if (!r.ok) throw new Error('no'); return r.json(); });\n", 'src/App.tsx': page }, ZUSTAND), 'quiet-read');
  assert.match(g.says, /^If “orders” cannot be loaded, the page keeps what it had, or stays empty, and nothing says so\. It runs after pressing “Show orders”\.$/); assert.doesNotMatch(g.says, /lost connection|server's own errors/);
});

test('1: a plain fetch that tells of nothing keeps the plain wording, with no word of the server', ({ app }) => {
  const f = only(app("export const Remove = ({ id }) => <button onClick={() => { fetch(`/x/${id}`, { method: 'DELETE' }); }}>Remove</button>;"), 'quiet');
  assert.match(f.says, /^Pressing “Remove”: if the request fails, nothing on the screen says so\.$/); assert.doesNotMatch(f.says, /server's own errors|connection/);
});

test('1: a toast of the app\'s own making is heard', ({ app }) => {
  const page = "import { say } from './say';\nexport const Remove = () => <button onClick={async () => { try { await fetch('/x', { method: 'DELETE' }).then((r) => { if (!r.ok) throw new Error('no'); }); } catch { say('Could not remove it'); } }}>Remove</button>;";
  const made = (body) => `import { Toast } from '@base-ui/react/toast';\nconst toasts = Toast.createToastManager();\nexport const say = (title) => { ${body} };\n`;
  none(app({ 'src/say.ts': made('toasts.add({ title });'), 'src/App.tsx': page }));
  none(app({ 'src/say.ts': made('toasts.add({ title });').replace('const say', 'const plain') + "export const say = Object.assign(plain, { error: plain });\n", 'src/App.tsx': page.replace("say('Could", "say.error('Could") }));
  only(app({ 'src/say.ts': made('console.log(title);'), 'src/App.tsx': page }), 'quiet');
});

test('7: a catch that says why it is silent is listed apart; a note to come back to it is not', ({ app, scan }) => {
  const page = (why) => `export const Leave = () => <button onClick={async () => { try { await fetch('/out', { method: 'POST' }); } catch { // ${why}\n } }}>Leave</button>;`;
  none(app(page('leaving this device matters more than telling the server'))); assert.equal(scan().aside.length, 1);
  only(app(page('TODO: show the person an error here')), 'quiet');
});

test('1: a failure that comes inside the answer, from code the scan cannot see, is a doubt', ({ app, scan }) => {
  const page = (then) => `${QUERY}export function Save({ api }) {
  const [error, setError] = useState(null); const save = useMutation({ mutationFn: () => api.save(), onSuccess: (res) => { ${then} } });
  return <div>{error && <p>{error}</p>}<button disabled={save.isPending} onClick={() => save.mutate()}>Save</button></div>;
}`.replace('import {', "import { useState } from 'react';\nimport {");
  none(app(page("if (!res.ok) setError('Could not save');"))); assert.match(JSON.stringify(scan().unsure), /passed on to code that is not in this repository/);
  only(app(page('')), 'quiet');
});

test('opening an address elsewhere is not a request', ({ app }) => {
  const page = (act) => `import { shell } from 'some-kit';\nexport const Out = () => <button onClick={() => { ${act} fetch('/x').then((r) => { if (!r.ok) alert('no'); }, () => alert('no')); }}>Guide</button>;`;
  none(app(page("shell.openInBrowser('https://example.com/guide');")));
  only(app(page("shell.ask('https://example.com/guide');")), 'quiet-read');
});

test('a cache refresh is not a request of its own', ({ app }) => {
  const page = (act) => `import useSWR, { mutate } from 'swr';\nexport const Again = () => <button onClick={() => { ${act} }}>Again</button>;`;
  none(app(page("mutate('/api/rooms'); fetch('/api/x', { method: 'DELETE' }).then((r) => { if (!r.ok) alert('That did not work'); }, () => alert('That did not work'));"), { react: '19', swr: '2' }));
  only(app(page("fetch('/api/rooms', { method: 'POST' });"), { react: '19', swr: '2' }), 'quiet');
});

// A Redux Toolkit thunk: what the slice keeps of its failure, and what the page does with what dispatch gives back.
const REDUX = { react: '19', 'react-redux': '9', '@reduxjs/toolkit': '2' };
const thunks = (cases, press, { options = '', label = 'Save' } = {}) => ({
  'src/notes.ts': `import { createAsyncThunk, createSlice, isRejected } from '@reduxjs/toolkit';
export const save = createAsyncThunk('notes/save', async (text, { rejectWithValue }) => {
  try { const r = await fetch('/api/notes', { method: 'POST', body: text }); if (!r.ok) throw new Error('refused'); return await r.json(); } catch (e) { return rejectWithValue(e.message); }
}${options});
const notes = createSlice({ name: 'notes', initialState: { list: [] }, reducers: {}, extraReducers: ${cases} });
export default notes.reducer;
function selectIsLoading(state) { return state.notes.status === 'loading'; }`,
  'src/App.tsx': `import { useDispatch } from 'react-redux';\nimport { toast } from 'sonner';\nimport { save } from './notes';\nexport function Note() { const dispatch = useDispatch(); return <button onClick={async () => { ${press} }}>${label}</button>; }`,
});
const FULFILLED = '(builder) => { builder.addCase(save.fulfilled, (state, action) => { state.list.push(action.payload); }); }';
const REJECTED = '(builder) => { builder.addCase(save.fulfilled, (state, action) => { state.list.push(action.payload); }).addCase(save.rejected, (state, action) => { state.error = action.payload; }); }';

test('1: a thunk whose failure no slice keeps and no caller unwraps is told of nowhere', ({ app, run, scan }) => {
  const f = only(app(thunks(FULFILLED, "dispatch(save('hi'));"), REDUX), 'quiet'); assert.equal(f.rule, 1);
  const { read } = scan(); assert.deepEqual([read.followed, read.asks], [1, 1]); assert.doesNotMatch(run().stdout, /Not scanned/);
});

test('a thunk failure kept in a slice is told through the store: a doubt, not a fault, in either form', ({ app, scan }) => {
  const kept = () => scan().unsure.filter((u) => /kept in the store/.test(u.why)).map((u) => u.where);
  none(app(thunks(REJECTED, "dispatch(save('hi'));"), REDUX)); assert.deepEqual(kept(), [['src/notes.ts:3']]);
  none(app(thunks('{ [save.rejected]: (state, action) => { state.error = action.payload; } }', "dispatch(save('hi'));"), REDUX)); assert.deepEqual(kept(), [['src/notes.ts:3']]);
  none(app(thunks('(builder) => { builder.addMatcher(isRejected(save), (state, action) => { state.error = action.payload; }); }', "dispatch(save('hi'));"), REDUX)); assert.deepEqual(kept(), [['src/notes.ts:3']]);
  only(app(thunks("(builder) => { builder.addMatcher((action) => action.type.endsWith('/pending'), (state) => { state.busy = true; }); }", "dispatch(save('hi'));"), REDUX), 'quiet'); // a matcher that cannot take the failure
  none(app(thunks(REJECTED, "dispatch(save('hi'));"), REDUX)); const { read } = scan(); assert.deepEqual([read.followed, read.asks], [1, 1]); // followed to the store
});

// realworld's common.js: a matcher on other slices' actions, by their `.type`, does not take a thunk's failure.
const VIEWS = {
  'src/views.ts': `import { createAction, createSlice } from '@reduxjs/toolkit';
export const homeUnloaded = createAction('home/unloaded');
const page = createSlice({ name: 'page', initialState: {}, reducers: { pageUnloaded: () => ({}) } });
export const { pageUnloaded } = page.actions;
export default page.reducer;`,
  'src/common.ts': `import { createSlice } from '@reduxjs/toolkit';
import { homeUnloaded, pageUnloaded } from './views';
const common = createSlice({ name: 'common', initialState: { views: 0 }, reducers: {}, extraReducers: (builder) => {
  builder.addMatcher((action) => [pageUnloaded.type, homeUnloaded.type].includes(action.type), (state) => { state.views++; });
  builder.addMatcher((action) => /auth\\/.*\\/pending/.test(action.type), (state) => { state.busy = true; });
} });
export default common.reducer;`,
};
test('1: matchers on other actions by their type, or on pending, leave a silent thunk a fault', ({ app }) => {
  assert.equal(only(app({ ...thunks(FULFILLED, "dispatch(save('hi'));"), ...VIEWS }, REDUX), 'quiet').rule, 1);
});

test('a matcher the scan cannot read hides only the failures of thunks its slice is about', ({ app, scan }) => {
  const mystery = (where) => ({ [where]: `import { createSlice } from '@reduxjs/toolkit';\nimport { judge } from 'mystery-kit';\nconst other = createSlice({ name: 'other', initialState: {}, reducers: {}, extraReducers: (builder) => { builder.addMatcher((action) => judge(action), (state) => { state.n = 1; }); } });\nexport default other.reducer;` });
  assert.equal(only(app({ ...thunks(FULFILLED, "dispatch(save('hi'));"), ...mystery('src/other.ts') }, { ...REDUX, 'mystery-kit': '1' }), 'quiet').rule, 1);
  const own = thunks("(builder) => { builder.addMatcher((action) => judge(action), (state) => { state.n = 1; }); }", "dispatch(save('hi'));"); own['src/notes.ts'] = `import { judge } from 'mystery-kit';\n${own['src/notes.ts']}`;
  none(app(own, { ...REDUX, 'mystery-kit': '1' })); assert.deepEqual(scan().unsure.filter((u) => /kept in the store/.test(u.why)).map((u) => u.where), [['src/notes.ts:4']]);
});

test('a thunk chosen by a condition is dispatched either way, and followed', ({ app, scan }) => {
  only(app(thunks(FULFILLED, "dispatch(navigator.language === 'es' ? save('hola') : save('hi'));"), REDUX), 'quiet');
  const { read } = scan(); assert.deepEqual([read.followed, read.asks], [1, 1]);
});

test('4: a thunk whose condition reads the loading state is guarded against a second send; any other condition is a doubt', ({ app, scan }) => {
  const press = "dispatch(save('hi'));";
  assert.equal(only(app(thunks(REJECTED, press, { label: 'Post' }), REDUX), 'twice').rule, 4);
  none(app(thunks(REJECTED, press, { label: 'Post', options: ', { condition: (_, { getState }) => !selectIsLoading(getState()) }' }), REDUX));
  none(app(thunks(REJECTED, press, { label: 'Post', options: ', { condition: (_, { getState }) => Boolean(getState().auth.token) }' }), REDUX));
  assert.deepEqual(scan().unsure.filter((u) => /condition/.test(u.why)).map((u) => u.where), [['src/App.tsx:4']]);
  none(app(thunks(REJECTED, press, { label: 'Post', options: ", { condition: (_, { getState }) => getState().auth.status === 'authenticated' }" }), REDUX));
  assert.deepEqual(scan().unsure.filter((u) => /condition/.test(u.why)).map((u) => u.where), [['src/App.tsx:4']]);
  none(app(thunks(REJECTED, press, { label: 'Post', options: ", { condition: (_, { getState }) => getState().notes.status !== 'loading' }" }), REDUX));
  assert.deepEqual(scan().unsure.filter((u) => /condition/.test(u.why)), []);
});

test('7: a thunk awaited without unwrap still says “Saved”; one unwrapped and caught is told', ({ app }) => {
  assert.match(only(app(thunks(FULFILLED, "await dispatch(save('hi')); toast.success('Saved');"), REDUX), 'done').says, /Saved/);
  none(app(thunks(FULFILLED, "try { await dispatch(save('hi')).unwrap(); toast.success('Saved'); } catch (e) { toast.error('Could not save: ' + e); }"), REDUX));
});

// ---------- 3: stuck ----------

// ---------- a request sent by the object a factory returns ----------

// The sender is a default parameter; the factory returns an object whose method sends, behind a lock of its own.
// A regression pin: the factory was followed, and these tests were green, before the ref change of #87.
const SUBMITTER = `export type Outcome = { kind: 'accepted' } | { kind: 'error'; reason: string } | { kind: 'unknown' };
export const postMessage = (payload: unknown) => fetch('/api/contact', { method: 'POST', body: JSON.stringify(payload), signal: AbortSignal.timeout(15000) });
export function interpret(ok: boolean, body: { reason?: string } | null): Outcome {
  if (ok) return { kind: 'accepted' };
  return { kind: 'error', reason: body?.reason || 'The server refused your message.' };
}
export function createSubmitter(post = postMessage) {
  let inFlight = false;
  return {
    get busy() { return inFlight; },
    async submit(payload: unknown): Promise<Outcome | null> {
      if (inFlight) return null;
      inFlight = true;
      try {
        let res: Response;
        try { res = await post(payload); } catch { return { kind: 'unknown' }; }
        const body = await res.json().catch(() => null);
        return interpret(res.ok, body);
      } finally { inFlight = false; }
    },
  };
}
`;
const IN_REF = { hold: 'const engine = useRef<ReturnType<typeof createSubmitter> | null>(null);', send: 'engine.current ??= createSubmitter();\n    const outcome = await engine.current.submit(payload);' };
const CONTACT = ({ top = '', props = '', hold = IN_REF.hold, send = IN_REF.send, unsure = true } = {}) => `'use client';
import { useRef, useState } from 'react';
import { createSubmitter } from './submitter';
${top}
export function ContactForm(${props}) {
  ${hold}
  const [status, setStatus] = useState<'idle' | 'sending' | 'sent' | 'refused' | 'unsure'>('idle');
  const [error, setError] = useState('');
  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const payload = Object.fromEntries(new FormData(event.currentTarget));
    setStatus('sending');
    ${send}
    if (outcome === null) return;
    if (outcome.kind === 'accepted') { setStatus('sent'); return; }
    if (outcome.kind === 'error') { setError(outcome.reason); setStatus('refused'); return; }
    setStatus(${unsure ? "'unsure'" : "'idle'"});
  }
  return (
    <form onSubmit={handleSubmit}>
      <label>Your message<textarea name="message" required /></label>
      <button type="submit">Send message</button>
      {status === 'sent' && <p role="status">Thanks, your message is on its way.</p>}
      {status === 'refused' && <p role="alert">{error}</p>}
      ${unsure ? "{status === 'unsure' && <p role=\"alert\">We could not confirm whether your message was sent. Please try again in a moment.</p>}" : ''}
    </form>
  );
}
`;
// What the scan made of it: the places that ask, how many it followed, each fault and each doubt.
const made = (j) => ({ asks: j.read.asks, followed: j.read.followed, faults: [...j.findings, ...j.aside].map((f) => f.says), unsure: j.unsure.map((u) => `${u.why}: ${u.where.join(', ')}`) });
const UNLED = 'a request the scan did not follow from a screen to its failure: src/submitter.ts:2';
const contact = (app, scan, form, more = {}) => { app({ 'src/submitter.ts': SUBMITTER, 'src/ContactForm.tsx': form, ...more }, { react: '19' }); return scan(); };

test('a request sent by a method of the object a factory returns, kept in a ref and given its sender as a default, is followed: every failure is told and a second send is locked out, so there is no fault', ({ app, scan }) => {
  assert.deepEqual(made(contact(app, scan, CONTACT())), { asks: 1, followed: 1, faults: [], unsure: [] });
});

test('7: the same request, when the form shows nothing for an outcome it could not confirm, fails without a word over a lost connection', ({ app, scan }) => {
  const j = contact(app, scan, CONTACT({ unsure: false })); const f = only(j.findings, 'quiet');
  assert.deepEqual([f.rule, f.file, j.read.followed, j.aside.length], [7, 'src/submitter.ts', 1, 0], JSON.stringify(made(j)));
  assert.match(f.says, /^“submit” can fail without a word when the connection fails: the person goes on as if it had worked; the server's own errors are shown\./);
});

test('the same object made once for the whole file, and not kept in a ref, is followed the same', ({ app, scan }) => {
  const form = CONTACT({ top: 'const engine = createSubmitter();', hold: '', send: 'const outcome = await engine.submit(payload);' });
  assert.deepEqual(made(contact(app, scan, form)), { asks: 1, followed: 1, faults: [], unsure: [] });
});

test('a submit() of something else is not taken for the factory\'s: the request stays not followed, and the call is named', ({ app, scan }) => {
  const form = CONTACT({ top: "import { queue } from 'outbox-kit';", hold: '', send: 'const outcome = await queue.submit(payload);' });
  const j = contact(app, scan, form, { 'src/tells.tsx': TELLS });
  assert.deepEqual(made(j), { asks: 2, followed: 1, faults: [], unsure: [UNLED] });
  assert.deepEqual(j.read.outside.map((c) => c.call), ['queue.submit']);
});

test('a sender handed to the factory from where the scan cannot see is not guessed to be the default: the request stays not followed', ({ app, scan }) => {
  const form = CONTACT({ props: 'props: { post?: (payload: unknown) => Promise<Response> }', send: 'engine.current ??= createSubmitter(props.post);\n    const outcome = await engine.current.submit(payload);' });
  assert.deepEqual(made(contact(app, scan, form, { 'src/tells.tsx': TELLS })), { asks: 2, followed: 1, faults: [], unsure: [UNLED] });
});

test('a ref filled after a test of its own, with or without braces, holds what was made as well: the lock is seen', ({ app, scan }) => {
  const fill = (test) => CONTACT({ send: `${test}\n    const outcome = await engine.current.submit(payload);` });
  for (const test of ['if (!engine.current) engine.current = createSubmitter();', 'if (engine.current === null) { engine.current = createSubmitter(); }']) assert.deepEqual(made(contact(app, scan, fill(test))), { asks: 1, followed: 1, faults: [], unsure: [] }, test);
});

// A reply read into one of two outcomes: the request that fails ends in the same outcome as an answer that is not the
// expected one. The failure's value is then one a run that worked can leave too, on one of its two paths.
const BREW_LIB = (thrown = '{ kind: "spilled" }') => `export type Brew = { kind: "hot" | "spilled" };
export function readReply(ok: boolean, body: unknown): Brew {
  const b = (body ?? {}) as { verdict?: unknown };
  if (ok && b.verdict === "hot") return { kind: "hot" };
  return { kind: "spilled" };
}
export async function pourKettle(cups: number): Promise<Brew> {
  try {
    const res = await fetch("/api/kettle", { method: "POST", body: JSON.stringify({ cups }) });
    const body: unknown = await res.json().catch(() => null);
    return readReply(res.ok, body);
  } catch {
    return ${thrown};
  }
}
`;
const BREW_BUTTON = (spilled = 'if (state === "spilled") return <p role="status">The kettle spilled, nothing was poured.</p>;', pour = 'const brew = await pourKettle(2);\n    setState(brew.kind === "spilled" ? "spilled" : "hot");', ready = 'Tea is ready.') => `"use client";
import { useState } from "react";
import { pourKettle } from "../lib/kettle";
export default function KettleButton() {
  const [state, setState] = useState<"idle" | "hot" | "spilled">("idle");
  async function onPour() {
    ${pour}
  }
  ${spilled}
  if (state === "hot") return <p role="status">${ready}</p>;
  return <button onClick={onPour}>Pour Tea</button>;
}
`;
const brew = (app, scan, button, lib = BREW_LIB()) => { app({ 'lib/kettle.ts': lib, 'components/KettleButton.tsx': button, 'app/page.tsx': 'import KettleButton from "../components/KettleButton";\nexport default function Page() { return <main><KettleButton /></main>; }\n' }, { react: '19', next: '15' }); return scan(); };

const ALIKE = /^a failure that leaves the screen as an answer that is not the expected one does/;
const SPILLED = (says) => `if (state === "spilled") return <p role="status">${says}</p>;`;

test('a failure that ends in an outcome an unexpected answer gives too is told, when the screen of that outcome says something went wrong', ({ app, scan }) => {
  assert.deepEqual(made(brew(app, scan, BREW_BUTTON(SPILLED('We could not pour the tea. Try again.')))), { asks: 1, followed: 1, faults: [], unsure: [] });
});

test('when that screen has no word of failure and none of success, it is a doubt: not a fault, and not a pass', ({ app, scan }) => {
  const j = brew(app, scan, BREW_BUTTON()); none([...j.findings, ...j.aside]);
  assert.equal(j.unsure.length, 1, JSON.stringify(made(j))); assert.match(j.unsure[0].why, ALIKE);
});

test('a failure that ends in the outcome the expected answer gives: a fault when that screen says it worked, a doubt when it says neither', ({ app, scan }) => {
  const lib = BREW_LIB('{ kind: "hot" }'); const could = SPILLED('We could not pour the tea. Try again.'); // the other outcome's screen says it failed, so any doubt here is about the “hot” screen
  const said = brew(app, scan, BREW_BUTTON(could, undefined, 'Tea is ready, thanks.'), lib);
  assert.equal(said.findings.length, 1, JSON.stringify(made(said))); assert.ok(!said.unsure.some((u) => ALIKE.test(u.why)), JSON.stringify(made(said)));
  const j = brew(app, scan, BREW_BUTTON(could), lib); none([...j.findings, ...j.aside]);
  assert.equal(j.unsure.length, 1, JSON.stringify(made(j))); assert.match(j.unsure[0].why, ALIKE);
});

test('7: that doubt does not stand in for a fault the same press shows: “Sent” said whether or not it worked is still reported', ({ app, scan }) => {
  const button = BREW_BUTTON(undefined, 'const brew = await pourKettle(2);\n    setState(brew.kind === "spilled" ? "spilled" : "hot");\n    toast.success("Sent");').replace('import { useState } from "react";', 'import { useState } from "react";\nimport { toast } from "sonner";');
  const j = brew(app, scan, button); const f = only(j.findings, 'done');
  assert.match(f.says, /still says it worked/); assert.ok(!j.unsure.some((u) => ALIKE.test(u.why)), JSON.stringify(made(j)));
});

test('a screen that adds a line of failure and a line of success is a doubt, whichever outcome the failure ends in', ({ app, scan }) => {
  const both = '<div><p role="status">Tea is ready, thanks.</p><p>Something went wrong? Reload the page.</p></div>';
  const button = BREW_BUTTON(SPILLED('We could not pour the tea. Try again.')).replace('<p role="status">Tea is ready.</p>', both); assert.ok(button.includes(both));
  const j = brew(app, scan, button, BREW_LIB('{ kind: "hot" }')); none([...j.findings, ...j.aside]);
  assert.equal(j.unsure.length, 1, JSON.stringify(made(j))); assert.match(j.unsure[0].why, ALIKE);
});

// A known miss, pinned so that whoever closes it flips this: the catch returns the outcome of the expected answer, and
// the screen of that outcome happens to hold a word of failure ("reload") and none of success. It has the shape of the
// kettle that tells, and the scan takes it for told. The true answer is a fault.
test('known miss: a failure that ends in the good outcome, whose screen holds a word of failure, is passed', ({ app, scan }) => {
  const button = BREW_BUTTON(SPILLED('We could not pour the tea. Try again.'), undefined, 'Reload to pour again');
  assert.deepEqual(made(brew(app, scan, button, BREW_LIB('{ kind: "hot" }'))), { asks: 1, followed: 1, faults: [], unsure: [] });
});

// The same kettle grown into a form, one habit of real forms at a time: more outcomes, a helper that settles them, words
// merged from layers, checks before sending, a sender with a lock kept in a ref, a widget from a package, a wrapper.
const TEA_LIB = ({ four, lock }) => `export type Brew = { kind: "hot" } | { kind: "iced" } | { kind: "refused"; why: string } | { kind: "spilled" };
export function readReply(ok: boolean, body: unknown): Brew {
  const b = (typeof body === "object" && body !== null ? body : {}) as { verdict?: unknown; why?: unknown };
  if (ok && b.verdict === "hot") return { kind: "hot" };
${four ? '  if (ok && b.verdict === "iced") return { kind: "iced" };\n  if (!ok && b.verdict === "refused") return { kind: "refused", why: typeof b.why === "string" ? b.why : "busy" };' : ''}
  return { kind: "spilled" };
}
export const postKettle = (cups: string): Promise<Response> => fetch("/api/kettle", { method: "POST", body: JSON.stringify({ cups }) });
${lock ? `export function createPourer(post: (cups: string) => Promise<Response> = postKettle) {
  let pouring = false;
  return {
    get busy() { return pouring; },
    async pour(cups: string): Promise<Brew | null> {
      if (pouring) return null;
      pouring = true;
      try {
        let res: Response;
        try { res = await post(cups); } catch { return { kind: "spilled" }; }
        const body: unknown = await res.json().catch(() => null);
        return readReply(res.ok, body);
      } finally { pouring = false; }
    },
  };
}` : `export async function pourKettle(cups: string): Promise<Brew> {
  try {
    const res = await postKettle(cups);
    const body: unknown = await res.json().catch(() => null);
    return readReply(res.ok, body);
  } catch { return { kind: "spilled" }; }
}`}
`;
const TEA_WORDS = (many) => `const WORDS = {
${many ? Array.from({ length: 13 }, (_, i) => `  label${i}: "Label ${i}",`).join('\n') : ''}
  pour: "Pour Tea", again: "Pour another", closed: "The kitchen is closed.",
  hot: "Your tea is on the tray.", iced: "Iced tea set aside. Nothing was poured hot.",
  error: "Something went wrong. Please try again.", many: "That is too many cups.",
  spilled: "We could not tell whether your tea went out. Ask at the counter; it may have been sent.",
};`;
const MERGE = `function mergeWords(...layers: Array<Record<string, unknown> | undefined>) {
  const merged: Record<string, string> = { ...WORDS };
  for (const layer of layers) {
    if (!layer) continue;
    for (const key of Object.keys(WORDS)) { const v = layer[key]; if (typeof v === "string" && v.trim()) merged[key] = v; }
  }
  return merged;
}`;
const TEA_FORM = ({ helper, copy, early, lock, widget }) => {
  const settle = (to) => `if (${to}.kind === "spilled") { setSeal(""); setStatus("spilled"); } else if (${to}.kind === "refused") { setError(${to}.why); setStatus("error"); resetLid(); } else { setStatus(${to}.kind); setCups(""); resetLid(); }`;
  return `"use client";
import { useRef, useState } from "react";
${copy ? 'import { useNotes } from "note-kit";' : ''}
${widget ? 'import { Lid } from "lid-kit";' : ''}
import { ${lock ? 'createPourer' : 'pourKettle'}, type Brew } from "../lib/kettle";
${TEA_WORDS(copy === 'many')}
${copy ? MERGE : ''}
export default function KettleForm(props: { kitchen: { state: string }; words?: Record<string, unknown> }) {
  const words = ${copy ? 'mergeWords(useNotes().kettle, props.words)' : 'WORDS'};
  const pourer = useRef<ReturnType<typeof ${lock ? 'createPourer' : 'Object'}> | null>(null);
  const lid = useRef<{ reset(): void }>(null);
  const [status, setStatus] = useState("idle");
  const [cups, setCups] = useState("");
  const [seal, setSeal] = useState("");
  const [error, setError] = useState("error");
  const closed = props.kitchen.state === "closed";
  const resetLid = () => { setSeal(""); ${widget ? 'lid.current?.reset();' : ''} };
  const busy = status === "pouring";
  function finish(brew: Brew) {
    ${settle('brew')}
  }
  async function onPour(e: { preventDefault(): void }) {
    e.preventDefault();
    ${lock ? 'if (pourer.current?.busy) return;' : ''}
    ${early ? 'if (/\\d\\d/.test(cups)) { setError("many"); setStatus("error"); return; }' : ''}
    ${lock ? 'pourer.current ??= createPourer();\n    const pending = pourer.current.pour(cups);' : 'const pending = pourKettle(cups);'}
    setError("error");
    setStatus("pouring");
    const brew = await pending;
    ${helper ? 'if (brew) finish(brew);' : `if (!brew) return;\n    ${settle('brew')}`}
  }
  if (closed) return <p role="status">{words.closed}</p>;
  if (status === "spilled") return <div role="status">{words.spilled}</div>;
  if (status === "hot" || status === "iced")
    return (
      <div>
        <p role="status">{status === "hot" ? words.hot : words.iced}</p>
        <button type="button" onClick={() => setStatus("idle")}>{words.again}</button>
      </div>
    );
  return (
    <form onSubmit={onPour} aria-busy={busy}>
      <label htmlFor="cups">Cups *</label>
      <input id="cups" name="cups" required disabled={busy} value={cups} onChange={(e) => setCups(e.target.value)} />
      ${widget ? '<Lid ref={lid} onSuccess={(t: string) => setSeal(t)} onExpire={resetLid} />' : ''}
      <button type="submit" disabled={busy}>{busy ? "..." : words.pour}</button>
      {status === "error" && <p role="alert">{words[error]}</p>}
    </form>
  );
}
`;
};
const TEA_ALL = { four: true, helper: true, copy: 'many', early: true, lock: true, widget: true, wrapper: true };
const tea = (o) => ({
  'lib/kettle.ts': TEA_LIB(o), 'components/KettleForm.tsx': TEA_FORM(o),
  ...(o.wrapper ? {
    'lib/kitchen.ts': 'export function kitchenState(env: Record<string, string | undefined> = process.env): { state: string } {\n  if (!env.KITCHEN_URL) return { state: "closed" };\n  return env.KITCHEN_MODE === "off" ? { state: "closed" } : { state: "open" };\n}\n',
    'components/KettleDesk.tsx': 'import { kitchenState } from "../lib/kitchen";\nimport KettleForm from "./KettleForm";\nexport default function KettleDesk(props: { words?: Record<string, unknown> }) {\n  return <KettleForm {...props} kitchen={kitchenState()} />;\n}\n',
    'app/page.tsx': 'import KettleDesk from "../components/KettleDesk";\nexport default function Page() { return <main><h1>Tea</h1><KettleDesk /></main>; }\n',
  } : {}),
});

test('a form whose lost connection ends in the outcome an unexpected answer gives, and says so in words merged from layers, has no fault: with every habit, and with each one left out', ({ app, scan }) => {
  const table = {};
  for (const [name, o] of [['all', TEA_ALL], ...Object.keys(TEA_ALL).map((k) => [`no ${k}`, { ...TEA_ALL, [k]: false }]), ['few words', { ...TEA_ALL, copy: 'few' }], ['none', { copy: false }]]) {
    try { app(tea(o), { react: '19', next: '16' }); table[name] = made(scan()); } catch (e) { table[name] = { faults: [`the scan did not finish: ${String(e.message).slice(0, 300)}`] }; }
  }
  assert.deepEqual(Object.fromEntries(Object.entries(table).map(([k, v]) => [k, v.faults])), Object.fromEntries(Object.keys(table).map((k) => [k, []])), JSON.stringify(table, null, 1));
});

test('7: the same outcome, when nothing is drawn for it, fails without a word', ({ app, scan }) => {
  const j = brew(app, scan, BREW_BUTTON('')); const f = only(j.findings, 'quiet');
  assert.deepEqual([f.rule, j.read.followed], [7, 1], JSON.stringify(made(j))); assert.match(f.says, /can fail without a word/);
});

test('7: a value every run that worked leaves as well tells nobody, whatever it draws', ({ app, scan }) => {
  const j = brew(app, scan, BREW_BUTTON(undefined, 'try { await pourKettle(2); } catch {}\n    setState("hot");'));
  only(j.findings.filter((f) => f.rule !== 5), 'quiet'); assert.equal(j.read.followed, 1); // rule 5 fires too: this twin never sets “spilled”
});

// A lost connection ends in the outcome an answer that is not the expected one gives (`put`), and `drawn` is what the page then shows.
const COASTER = (drawn, put = "setState(good ? 'kept' : 'spilled')") => `import { useState } from 'react';
const t = (key) => window.words[key];
export function Coaster() {
  const [state, setState] = useState('idle');
  const save = async () => {
    let good = false;
    try { const res = await fetch('/api/coasters', { method: 'POST' }); good = res.ok && (await res.json()).kept; } catch { good = false; }
    ${put};
  };
  return <div><button onClick={save}>Save coaster</button>${drawn}</div>;
}`;
const LAST = '<p>Your last coaster was saved.</p>'; // a word of success that is not about this one
const coaster = (app, scan, ...a) => { app(COASTER(...a), { react: '19' }); const j = scan(); return { faults: j.findings.filter((f) => f.rule !== 4).map((f) => f.kind), doubts: j.unsure.map((u) => u.why.slice(0, 30)) }; }; // rule 4: nothing stops a second press here

test('an alert that only the failure draws tells the person, wherever its words are looked up', ({ app, scan }) => {
  for (const [how, words] of Object.entries({ 'a key': '{t("coaster.lost")}', 'a variable': '{window.lost}', 'a helper': '{t(`coaster.${state}`)}', 'in an element of its own': '<span>{t("coaster.lost")}</span>' })) {
    assert.deepEqual(coaster(app, scan, `{state === "spilled" && <div>${LAST}<div role="alert">${words}</div></div>}`), { faults: [], doubts: [] }, how);
  }
});

test('an alert that only the failure draws is no doubt either, with no other word beside it', ({ app, scan }) => {
  assert.deepEqual(coaster(app, scan, '{state === "spilled" && <p role="alert">{t("coaster.lost")}</p>}'), { faults: [], doubts: [] });
});

test('an alert that is not of this failure alone tells nobody', ({ app, scan }) => {
  const spilled = `{state === "spilled" && ${LAST}}`; const quiet = (name, ...a) => assert.deepEqual(coaster(app, scan, ...a).faults, ['quiet'], name);
  quiet('none at all', spilled);
  quiet('always drawn', `<p role="alert">{t("coaster.hint")}</p>${spilled}`);
  quiet('always drawn, and empty after a failure', `<p role="alert">{state === "kept" ? t("coaster.kept") : ""}</p>${spilled}`);
  quiet('on the success path only', `{state === "kept" && <p role="alert">{t("coaster.kept")}</p>}${spilled}`);
  quiet('whichever way it went', `{state !== "idle" && <p role="alert">{t("coaster.news")}</p>}${spilled}`);
  quiet('filled only at times', `{state === "spilled" && <div>${LAST}<p role="alert">{window.odd && t("coaster.lost")}</p></div>}`);
  quiet('drawn only at times', `{state === "spilled" && <div>${LAST}{window.odd && <p role="alert">{t("coaster.lost")}</p>}</div>}`);
  quiet('its key says that it worked', `{state === "spilled" && <div>${LAST}<p role="alert">{t("coaster.saved")}</p></div>}`);
  quiet('its own words beside a value', `{state === "spilled" && <div>${LAST}<p role="alert">Check your inbox, {window.guest}.</p></div>}`);
  quiet('another role', `{state === "spilled" && <div>${LAST}<p role="status">{t("coaster.lost")}</p></div>}`);
  quiet('empty', `{state === "spilled" && <div>${LAST}<p role="alert"></p></div>}`);
  quiet('it says that it worked', `{state === "spilled" && <p role="alert">Your coaster was saved.</p>}`);
  app({ 'src/App.tsx': `import { Lid } from './Lid';\n${COASTER(spilled + '<Lid />')}`, 'src/Lid.tsx': `import { useState } from 'react';\nexport function Lid() { const [open, setOpen] = useState(false); return <div><button onClick={() => setOpen(true)}>Lift</button>{open && <p role="alert">{window.words.lid}</p>}</div>; }` }, { react: '19' });
  assert.deepEqual(scan().findings.filter((f) => f.rule !== 4).map((f) => f.kind), ['quiet'], 'of another component');
});

// The lost connection comes back as an answer; what is told of a refusal may send it again, and tells what comes of that.
const REFILL = (say, drawn) => `import { useState } from 'react';
export function Refill() {
  const [problem, setProblem] = useState('');
  async function ask(what) { try { const res = await fetch('/api/refill/' + what, { method: 'POST' }); return await res.json(); } catch { return { poured: false, code: undefined }; } }
  async function check() { const answer = await ask('check'); if (!answer.poured) return refused(answer.code); }
  async function pour() { const answer = await ask('pour'); if (!answer.poured) return await refused(answer.code); }
  async function refused(code) { if (code === 'PRICE_CHANGED') return await check(); ${say} }
  return <div><button onClick={pour}>Pour a refill</button>${drawn}</div>;
}`;
test('7: a request met again by going round is judged where it is met first', ({ app, scan }) => {
  const kinds7 = (...a) => { app(REFILL(...a), { react: '19' }); return scan().findings.filter((f) => f.rule === 7).map((f) => f.kind); };
  assert.deepEqual(kinds7('setProblem(window.words[code]);', '{problem && <p role="alert">{problem}</p>}'), []);
  assert.deepEqual(kinds7("setProblem('Could not pour it');", '{problem && <p>{problem}</p>}'), []); // it is the way round that hid it, not the words
  assert.deepEqual(kinds7('', ''), ['quiet']);
});

test('7: a second round that gives up without a word is judged, though the first one tells', ({ app, scan }) => {
  const page = (gives) => `import { useState } from 'react';
export function Refill() {
  const [problem, setProblem] = useState('');
  async function ask(what) { try { const res = await fetch('/api/refill/' + what, { method: 'POST' }); return await res.json(); } catch { return { poured: false, code: undefined }; } }
  async function pour() { const answer = await ask('pour'); if (!answer.poured) return refused(answer.code, 0); }
  async function check(n) { const answer = await ask('check'); if (!answer.poured) { if (n > 1) ${gives} return refused(answer.code, n); } }
  async function refused(code, n) { if (code === 'PRICE_CHANGED') return await check(n + 1); setProblem('Could not pour it.'); }
  return <div><button onClick={pour}>Pour a refill</button>{problem && <p role="alert">{problem}</p>}</div>;
}`;
  const kinds7 = (gives) => { app(page(gives), { react: '19' }); return scan().findings.filter((f) => f.rule === 7).map((f) => f.kind); };
  assert.deepEqual(kinds7("return setProblem('Gave up.');"), []);
  assert.deepEqual(kinds7('return;'), ['quiet']);
});

test('an alert whose own words can be read, on a screen that says it worked, tells of no failure', ({ app, scan }) => {
  assert.deepEqual(coaster(app, scan, '{state === "spilled" && <div><h2>Message sent</h2><p role="alert">Check your inbox.</p></div>}').faults, ['quiet']);
});

test('an alert whose own words can be read and name no failure is a doubt, not told', ({ app, scan }) => {
  assert.equal(coaster(app, scan, '{state === "spilled" && <p role="alert">Check your email for the link.</p>}').doubts.length, 1);
});

test('7: a silent request that only a second round sends is no repeat of a first one', ({ app, scan }) => {
  app(`export function Kettle() {
  async function boil(n) { await pour(n); }
  async function pour(n) { if (n === 1) { try { await fetch('/api/kettle', { method: 'POST' }); } catch {} } await boil(n + 1); }
  return <button onClick={() => boil(0)}>Boil</button>;
}`, { react: '19' });
  assert.deepEqual(scan().findings.filter((f) => f.rule === 7).map((f) => f.kind), ['quiet']);
});

// The same factory with no lock of its own: nothing stops a second send.
const UNLOCKED = SUBMITTER.replace('  let inFlight = false;\n', '').replace('    get busy() { return inFlight; },\n', '').replace('      if (inFlight) return null;\n      inFlight = true;\n', '').replace(' finally { inFlight = false; }', ' catch { return { kind: \'unknown\' }; }');
const twiceOf = (j) => [...j.findings, ...j.aside].filter((f) => f.kind === 'twice').map((f) => f.says);
const FILLS = ['engine.current ??= createSubmitter();', 'engine.current ||= createSubmitter();', 'if (engine.current == null) engine.current = createSubmitter();', 'if (engine.current === undefined) { engine.current = createSubmitter(); }'];
const filled = (fill) => CONTACT({ send: `${fill}\n    const outcome = await engine.current.submit(payload);` });

test('4: a ref filled on first use with an object that has no lock still sends twice, and the scan says so', ({ app, scan }) => {
  assert.ok(!UNLOCKED.includes('inFlight') && UNLOCKED !== SUBMITTER, 'the fixture still has its lock');
  app({ 'src/submitter.ts': UNLOCKED, 'src/ContactForm.tsx': CONTACT() }, { react: '19' });
  const j = scan(); const said = twiceOf(j);
  assert.equal(said.length, 1, JSON.stringify(made(j)));
  assert.match(said[0], /sends it twice/);
  assert.equal(j.read.followed, 1, JSON.stringify(made(j)));
});

test('a ref filled with ||=, or after a test against null with == or against undefined, is filled like ??=: the lock is seen, and its absence too', ({ app, scan }) => {
  for (const fill of FILLS) {
    assert.deepEqual(made(contact(app, scan, filled(fill))), { asks: 1, followed: 1, faults: [], unsure: [] }, fill);
    app({ 'src/submitter.ts': UNLOCKED, 'src/ContactForm.tsx': filled(fill) }, { react: '19' });
    const j = scan();
    assert.match(twiceOf(j).join('\n'), /sends it twice/, `${fill}: ${JSON.stringify(made(j))}`);
  }
});

// The form is on no page by name: a page draws the blocks its content names, each picked from a list of parts.
// A regression pin: the list of parts was followed, and this test was green, before the ref change of #87.
const PICKED = (form) => ({
  'src/app/page.tsx': "import { readPage } from 'content-kit';\nimport { Blocks } from '../look/Blocks';\nexport default async function Home() { const page = await readPage('home'); return <main><Blocks blocks={page.blocks} /></main>; }\n",
  'src/look/Blocks.tsx': `import { look as house } from './index';
export function Blocks({ blocks, look = house }) { return <>{blocks.map((block) => <Block key={block.id} block={block} look={look} />)}</>; }
export function Block({ block, look }) {
  const Part = (block.kind ? look.parts[block.kind] : undefined) ?? (look.plainFirst ? look.parts.plain : undefined);
  if (!Part) throw new Error('nothing draws this block');
  return <Part block={block} />;
}
`,
  'src/look/index.ts': "import { houseLook } from './house';\nexport const look = houseLook;\n",
  'src/look/house.ts': "import { Plain, Enquiry } from '../parts';\nexport const houseLook = { plainFirst: false, parts: { plain: Plain, enquiry: Enquiry } };\n",
  'src/parts/index.tsx': "import { EnquiryPanel } from '../enquiry/EnquiryPanel';\nexport function Plain({ block }) { return <header><h1>{block.title}</h1></header>; }\nexport function Enquiry({ block }) { return <section><h2>{block.title}</h2><EnquiryPanel lead={block.lead} /></section>; }\n",
  'src/enquiry/EnquiryPanel.tsx': "import { readHours } from 'content-kit';\nimport { EnquiryForm } from './EnquiryForm';\nexport async function EnquiryPanel(props) { const hours = await readHours(); return <EnquiryForm {...props} hours={hours} />; }\n",
  'src/enquiry/submitter.ts': SUBMITTER,
  'src/enquiry/EnquiryForm.tsx': form.replace('function ContactForm(', 'function EnquiryForm('),
});

test('a form no page names, drawn as one of a list of parts that the content picks from, is judged on its own: followed, and told or not as it stands', ({ app, scan }) => {
  const props = 'props: { lead?: string; hours: { open: boolean } }'; const deps = { react: '19', next: '15' };
  app(PICKED(CONTACT({ props })), deps); assert.deepEqual(made(scan()), { asks: 1, followed: 1, faults: [], unsure: [] });
  const f = only(app(PICKED(CONTACT({ props, unsure: false })), deps), 'quiet');
  assert.deepEqual([f.rule, f.file], [7, 'src/enquiry/submitter.ts']); assert.match(f.says, /^“submit” can fail without a word when the connection fails/);
});

test('3: a busy flag left on when the request throws fires, and one put back in finally does not', ({ app }) => {
  const page = (body) => `${HOOKS}export function Pay() {
  const [busy, setBusy] = useState(false); const [error, setError] = useState('');
  async function pay() { ${body} }
  return <div>{error && <p>{error}</p>}<button disabled={busy} onClick={pay}>{busy ? 'Paying…' : 'Pay'}</button></div>;
}`;
  const f = only(app(page("setBusy(true); await fetch('/api/pay', { method: 'POST' }); setBusy(false);")), 'stuck');
  assert.equal(f.rule, 3); assert.equal(f.harm, 5); assert.match(f.says, /switched off/);
  none(app(page("setBusy(true); try { const r = await fetch('/api/pay', { method: 'POST' }); if (!r.ok) throw new Error('no'); } catch { setError('Could not pay'); } finally { setBusy(false); }")));
});

test('3: the same with Preact signals kept in a module', ({ app }) => {
  const page = (body) => `import { signal } from '@preact/signals';\nconst busy = signal(false); const said = signal('');\nasync function enter() { ${body} }\nexport const Door = () => <div><p>{said}</p><button disabled={busy.value} onClick={enter}>Enter</button></div>;\n`;
  const deps = { preact: '10', '@preact/signals': '2' };
  assert.match(app(page("busy.value = true; const r = await fetch('/api/door', { method: 'POST' }); if (r.ok) busy.value = false;"), deps).find((f) => f.kind === 'stuck').says, /switched off until the page is reloaded, and/); // no part that closes frees it
  only(app(page("busy.value = true; await fetch('/api/enter', { method: 'POST' }); busy.value = false;"), deps), 'stuck');
  none(app(page("busy.value = true; try { const r = await fetch('/api/enter', { method: 'POST' }); if (!r.ok) throw new Error('x'); } catch (e) { said.value = e.message; } busy.value = false;"), deps));
});

// shadcn-ui/taxonomy components/billing-form.tsx: the flag is turned on as the opposite of what it was.
const BILLING = (start, fetched, before = '') => `import * as React from 'react';\nimport { toast } from 'sonner';\nexport function BillingForm() {
  const [isLoading, setIsLoading] = React.useState<boolean>(${start});
  async function onSubmit(event) {
    event.preventDefault();
    setIsLoading(!isLoading);
    const response = await ${fetched};
    if (!response?.ok) {
      ${before}return toast({ title: 'Something went wrong.', description: 'Please refresh the page and try again.', variant: 'destructive' });
    }
    const session = await response.json();
    if (session) { window.location.href = session.url; }
  }
  return <form onSubmit={onSubmit}><button disabled={isLoading}>{isLoading && <span className="spinner" />} Manage Subscription</button></form>;
}`;
const PLAIN = "fetch('/api/users/stripe')"; const CAUGHT = "fetch('/api/users/stripe').catch(() => null)";

test('3: a busy flag turned on by setIsLoading(!isLoading) and left on after the failure fires, even when the failure is told', ({ app }) => {
  const f = only(app(BILLING('false', PLAIN)), 'stuck');
  assert.equal(f.rule, 3); assert.equal(f.harm, 5); assert.match(f.says, /if the request fails, the (?:screen stays busy|button stays switched off).* nothing says why\.$/); // a lost connection: no toast
  assert.ok(!app(BILLING('false', PLAIN)).some((x) => /if the server answers with an error, .*nothing (?:on the screen says so|says why)/.test(x.says))); // the toast is shown there
  const told = only(app(BILLING('false', CAUGHT)), 'stuck'); // the toast is shown, and the button still spins
  assert.match(told.says, /until the part of the screen that keeps it so is closed or the page is reloaded\.$/); assert.doesNotMatch(told.says, /nothing says why/);
});

test('3: the same flag put back before the toast, or a toggle that starts on, is not left busy', ({ app }) => {
  assert.ok(!kinds(app(BILLING('false', CAUGHT, 'setIsLoading(false); '))).includes('stuck'));
  assert.ok(!kinds(app(BILLING('true', PLAIN))).includes('stuck')); // !true is false: the press turns it off
});

// A state turned on before a request and left on is only stuck when it keeps the screen busy.
const OPENS = (before, after = '', drawn = '') => `import * as React from 'react';\nimport { toast } from 'sonner';\nexport function Menu() {
  const [open, setOpen] = React.useState(false);
  async function show() { ${before} const r = await fetch('/api/x').catch(() => null); if (!r?.ok) return toast.error('Could not load the menu'); ${after} }
  return <div><button onClick={show}>Menu</button>${drawn}</div>;
}`;

test('3: a dialog opened with setOpen(!open) before a request, and never closed, is no fault', ({ app }) => {
  none(app(OPENS('setOpen(!open);', '', '{open && <div role="dialog"><p>Settings</p></div>}')));
});

test('3: a state that is not busy, turned on before a request whose success leaves the page, is no fault', ({ app }) => {
  none(app(OPENS('setOpen(true);', "window.location.href = '/next';", '{open && <p>Details</p>}')));
});

// ---------- 4: sent twice ----------

test('4: a create button live while pending fires; switched off, or guarded, it does not', ({ app }) => {
  const page = (off, guard = '') => `${QUERY}export function New() {
  const create = useMutation({ mutationFn: () => send('/api/rooms', { method: 'POST' }) });
  return <div>{create.isError && <p>Could not create it</p>}<button ${off} onClick={() => { ${guard} create.mutate(); }}>Create room</button></div>;
}`;
  assert.equal(only(app(page('')), 'twice').rule, 4);
  none(app(page('disabled={create.isPending}')));
  none(app(page('', 'if (create.isPending) return;')));
});

test('4: a form from a package may switch its own button off, so it is a doubt', ({ app, scan }) => {
  const page = (from, F, B) => `${QUERY}${from}export function New() {
  const create = useMutation({ mutationFn: () => send('/api/rooms', { method: 'POST' }) });
  return <${F} onSubmit={() => create.mutate()}>{create.isError && <p>Could not create it</p>}<${B} type="submit">Create room</${B}></${F}>;
}`;
  none(app(page("import { Form, SubmitButton } from 'some-kit';\n", 'Form', 'SubmitButton'))); assert.match(JSON.stringify(scan().unsure), /package/);
  only(app(page('', 'form', 'button')), 'twice');
});

test('4: a press that closes its dialog, or covers the page, cannot be repeated', ({ app }) => {
  const page = (first, more = '') => `${HOOKS}import { Dialog, Backdrop } from 'some-kit';\nexport function New() {
  const [open, setOpen] = useState(true); const [busy, setBusy] = useState(false);
  const go = async () => { ${first} try { const r = await fetch('/api/rooms', { method: 'POST' }); if (!r.ok) throw new Error('no'); } catch { alert('Could not create it'); } finally { setBusy(false); } };
  return <div><Dialog open={open}><button onClick={go}>Create room</button></Dialog>${more}<button onClick={() => setOpen(true)}>Open</button></div>;
}`;
  only(app(page('')), 'twice'); none(app(page('setOpen(false);'))); none(app(page('setBusy(true);', '{busy && <Backdrop open={busy} />}')));
});

test('4: a toggle pressed twice is two presses, not a double send', ({ app }) => {
  none(app(`${QUERY}export function Star() { const star = useMutation({ mutationFn: () => send('/api/star', { method: 'POST' }) }); return <div>{star.isError && <p>Could not star it</p>}<button onClick={() => star.mutate()}>Toggle star</button></div>; }`));
});

// ---------- 5: nothing can show it ----------

test('5: a state that is compared and never set fires; set anywhere, or handed on, it does not', ({ app }) => {
  const page = (more) => `${HOOKS}export function Steps({ onReady }) {
  const [step, setStep] = useState('first'); ${more}
  return <div>{step === 'done' ? <p>All done</p> : <button onClick={() => setStep('second')}>Next</button>}</div>;
}`;
  const REQUEST = "\nexport const Other = () => <button onClick={() => fetch('/api/x').catch(() => alert('no'))}>x</button>;";
  const f = app(page('') + REQUEST).filter((x) => x.rule === 5); assert.equal(f.length, 1); assert.match(f[0].says, /“done”/);
  assert.equal(app(page("const end = () => setStep('done');") + REQUEST).filter((x) => x.rule === 5).length, 0);
  assert.equal(app(page('onReady(setStep);') + REQUEST).filter((x) => x.rule === 5).length, 0);
});

test('5: a part can never appear only where something drawn waits for the value', ({ app }) => {
  const page = (view, more = '') => app(`${HOOKS}import { Kit } from 'some-kit';
const Badge = ({ done }) => <p>{done && <b>Saved</b>}</p>; const Tint = ({ done }) => <p className={done ? 'a' : 'b'}>Hi</p>;
export function Save() {
  const [status, setStatus] = useState('idle'); ${more}
  return <div>${view}<button onClick={async () => { try { const r = await fetch('/api/x', { method: 'POST' }); if (!r.ok) throw new Error('no'); setStatus('idle'); } catch { setStatus('error'); } }} disabled={false}>Go</button>{status === 'error' && <p>Could not save it.</p>}</div>;
}`, { react: '19' }).filter((f) => f.kind === 'never').length;
  const silent = (view, more) => assert.equal(page(view, more), 0, `${view} ${more}`); const said = (view, more) => assert.equal(page(view, more), 1, `${view} ${more}`);
  silent('', "useEffect(() => { if (status !== 'loading' && status !== 'success') document.title = status; }, [status]);");
  silent("{status !== 'success' && <b>Not yet</b>}"); silent("{status === 'success' ? null : <b>Not yet</b>}"); silent("<i className={status === 'success' ? 'green' : 'grey'}>x</i>");
  silent('<i>x</i>', "const done = status === 'success'; useEffect(() => { if (done) document.title = 'x'; }, [done]);"); silent("<Tint done={status === 'success'} />"); silent("<Kit tone={status === 'success'} />");
  silent("{(status === 'success' || status === 'error') && <b>Over</b>}"); silent('', "if (status === 'success') return null;");
  said("{status === 'success' && <b>Saved</b>}"); said("{status !== 'success' ? <i>Not yet</i> : <b>Saved</b>}"); said("{status === 'success' ? 'Saved' : 'Save'}"); said("{!(status !== 'success') && <b>Saved</b>}");
  said('{done && <b>Saved</b>}', "const done = status === 'success';"); said('{label}', "const label = status === 'success' ? 'Saved' : 'Save';"); said("<Badge done={status === 'success'} />"); said("<Kit open={status === 'success'}>Saved</Kit>");
  said('', "if (status === 'success') return <b>Saved</b>;"); said('<i>x</i>', "const part = () => { switch (status) { case 'success': return <b>Saved</b>; default: return null; } };");
  said("{status !== 'success' && <i>Not yet</i>}{status === 'success' && <b>Saved</b>}");
  // Words the screen shows by another way: filled in later, given by a function, or handed to a component as its text.
  said('{label}', "let label = 'Save'; if (status === 'success') label = 'Saved!';"); said('{text()}', "const text = () => { switch (status) { case 'success': return 'Saved!'; default: return 'Save'; } };"); said('{text()}', "const text = () => (status === 'success' ? 'Saved!' : 'Save');");
  said('{label}', "const label = useMemo(() => (status === 'success' ? 'Saved!' : 'Save'), [status]);"); said('', "const thanks = () => <b>Thanks</b>; if (status === 'success') return thanks();");
  said("{'The cup ' + (status === 'success' ? 'is saved' : 'waits')}"); said("<Say text={status === 'success' ? 'Saved!' : 'Save'} />", "const Say = ({ text }) => <b>{text}</b>;");
});

// ---------- 6: links ----------

test('6: a link to a page the app does not have fires; a parameter, a file and an outside link do not', ({ app }) => {
  const f = app({ 'src/App.tsx': `import { Routes, Route, Link } from 'react-router-dom';
const Home = () => <div><Link to="/setings">Settings</Link><Link to={'/orders/' + 4}>Order</Link><Link to="/orders/7?tab=a">Seven</Link><a href="/guide.pdf">Guide</a><a href="https://example.com/x">Out</a><button onClick={() => fetch('/api/x').catch(() => alert('no'))}>x</button></div>;
export const App = () => <Routes><Route path="/" element={<Home />} /><Route path="/settings" element={<p>Settings</p>} /><Route path="/orders/:id" element={<p>Order</p>} /></Routes>;` }, { react: '19', 'react-router-dom': '7' }).filter((x) => x.rule === 6);
  assert.deepEqual(f.map((x) => x.says), ['This link goes to /setings, and the app has no such page.']);
});

const SITE = (at, links) => ({ [`${at}package.json`]: JSON.stringify({ dependencies: { react: '19', next: '16' } }), ...Object.fromEntries(['', 'cups/', 'pots/'].map((p) => [`${at}app/${p}page.tsx`, `import { Nav } from '${p ? '../' : './'}nav'; export default function Page() { return <Nav />; }`])),
  [`${at}app/nav.tsx`]: `import Link from 'next/link'; ${TELLS} export const Nav = () => <><Tells />${links.map((l) => (l.startsWith('<') ? l : `<Link href="${l}">Go</Link>`)).join('')}</>;` });
const sentOn = ({ dir, put, scan }) => (files, links, at = '') => {
  fs.rmSync(dir, { recursive: true }); for (const [f, t] of Object.entries({ 'package.json': '{}', ...SITE(at, links), ...files })) put(f, t);
  const r = scan(); return { dead: r.findings.filter((f) => f.kind === 'link').map((f) => f.says.match(/to (\S+),/)[1]).sort(), perhaps: r.unsure.filter((u) => /settings may send on/.test(u.why)).reduce((n, u) => n + u.count, 0) };
};
test('6: a link that the settings of its app send on is not dead, and one beside it still is', (t) => {
  const go = sentOn(t); const rule = (source, destination = 'https://chat.example/x', more = '') => `{ source: '${source}', destination: '${destination}', permanent: false${more} }`;
  const config = (rules, more = '') => ({ 'next.config.mjs': `import { wrap } from 'some-kit'; const settings = { ${more} async redirects() { return [${rules}]; } }; export default wrap(settings);` });
  const is = (got, dead, perhaps = 0) => assert.deepEqual(got, { dead, perhaps });
  is(go(config(rule('/chat')), ['/chat', '/chatt', '/cups']), ['/chatt']);
  is(go(config([rule('/a/:id'), rule('/b/:path*'), rule('/c/(\\\\d+)'), rule('/d/:n(\\\\d{1,})/:rest?'), rule('/e{-:tail}?')].join()), ['/a/1', '/a/1/2', '/b', '/b/1/2', '/c/12', '/c/no', '/d/1', '/d/1/x', '/d/x', '/e', '/e-f', '/eg', '/A/1']), ['/a/1/2', '/c/no', '/d/x', '/eg']);
  is(go(config([rule('/old', '/gone'), rule('/was', '/cups'), rule('/then', '/was'), rule('/v/:id', '/gone/:id')].join()), ['/old', '/was', '/then', '/v/1']), ['/old', '/v/1']); // sent on to a page that is not there either
  is(go(config([rule('/a', '/cups', ", has: [{ type: 'cookie', key: 'k' }]"), rule('/:path*', 'https://www.example/:path*', ", has: [{ type: 'host', value: 'example' }]")].join()), ['/a', '/b']), ['/b'], 1);
  is(go(config([rule('/chat'), rule('/raw', 'https://chat.example/x', ', basePath: false')].join(), "basePath: '/shop',"), ['/chat', '/raw', '<a href="/shop/chat">c</a>']), ['/raw']);
  is(go(config([rule('/chat'), rule('/fr/seul', 'https://chat.example/x', ', locale: false')].join(), "i18n: { locales: ['en', 'fr'], defaultLocale: 'en' },"), ['/chat', '/fr/chat', '/fr/seul', '/en/seul']), ['/en/seul']);
});
test('6: settings that send a link to no page, round in a ring or back to itself do not save it', (t) => {
  const go = sentOn(t); const is = (got, dead, perhaps = 0) => assert.deepEqual(got, { dead, perhaps });
  const config = (kind, ...rules) => ({ 'next.config.mjs': `export default { async ${kind}() { return ${JSON.stringify(rules.map(([source, destination]) => ({ source, destination, permanent: false })))}; } };` });
  is(go(config('redirects', ['/old/:path*', '/gone/:path*'], ['/p/:slug', '/:slug'], ['/a', '/b'], ['/b', '/a']), ['/old/a', '/p/cups', '/p/nope', '/a']), ['/a', '/old/a', '/p/nope']);
  is(go({ ...config('redirects', ['/old/:path*', '/:path*'], ['/jars', '/shop/jars']), 'app/shop/jars/page.tsx': 'export default function Page() { return <b>Jars</b>; }' }, ['/old/jars', '/old/nope']), ['/old/nope']); // two steps, to a longer address
  is(go(config('rewrites', ['/:path*', '/:path*']), ['/cups', '/nope']), ['/nope']);
  is(go({ 'vercel.json': '{ "redirects": [{ "source": "/old", "destination": "/gone" }, { "source": "/was", "destination": "/cups" }] }' }, ['/old', '/was']), ['/old']);
});
test('6: a router in the browser never asks the server, so its settings save no link', ({ app }) => {
  const f = app({ 'vercel.json': '{ "redirects": [{ "source": "/chat", "destination": "https://chat.example/x" }, { "source": "/cups/old", "destination": "https://chat.example/x" }] }', 'src/App.tsx': `import { Routes, Route, Link } from 'react-router-dom'; ${TELLS} const Home = () => <p><Tells /><Link to="/chat">Chat</Link><a href="/cups/old">Old</a></p>;
export const App = () => <Routes><Route path="/" element={<Home />} /><Route path="/cups" element={<Home />} /><Route path="/pots" element={<Home />} /></Routes>;` }, { react: '19', 'react-router-dom': '6' });
  assert.deepEqual(f.filter((x) => x.kind === 'link').map((x) => x.says), ['This link goes to /chat, and the app has no such page.']);
});
test('6: settings kept in a list, in another file, or in vercel.json are read, and what cannot be read is a doubt', (t) => {
  const go = sentOn(t); const is = (got, dead, perhaps = 0) => assert.deepEqual(got, { dead, perhaps }); const one = "{ source: '/chat', destination: 'https://chat.example/x' }"; const links = ['/chat', '/nope'];
  const next = (text) => ({ 'next.config.ts': text });
  is(go(next(`const list = [${one}]; const config: object = { redirects: async () => list }; export default config;`), links), ['/nope']);
  is(go({ ...next("import { list } from './settings/list'; export default { async rewrites() { return { beforeFiles: [], afterFiles: [...list], fallback: [] }; } };"), 'settings/list.ts': `export const list = [${one}];` }, links), ['/nope']);
  is(go({ 'next.config.js': "const list = require('./list.json'); module.exports = { redirects() { return list; } };", 'list.json': '[{ "source": "/chat", "destination": "https://chat.example/x" }]' }, links), ['/nope']);
  is(go(next(`const list = []; list.push(${one}); export default { redirects: async () => list };`), links), ['/nope'], 1);
  is(go(next("export default { async redirects() { return ['a', 'b'].map((x) => ({ source: `/old/${x}`, destination: '/cups' })); } };"), ['/old/a', '/nope']), ['/nope'], 1); // what the list holds is not worked out
  is(go(next("import { load } from 'some-kit'; export default { async redirects() { return load(); } };"), links), [], 2);
  is(go(next("import { load } from 'some-kit'; export default { async rewrites() { return [...(await load())]; } };"), links), [], 2);
  is(go({ ...next("import { list } from './a'; const all = () => [...all(), ...all(), ...list]; export default { redirects: async () => all() };"), 'a.ts': "import { list } from './b'; export { list };", 'b.ts': "import { list } from './a'; export { list };" }, links), [], 2); // files that name each other in a ring
  is(go({ 'vercel.json': '{ "redirects": [{ "source": "/chat", "destination": "https://chat.example/x" }], "rewrites": [{ "source": "/(.*)", "destination": "/index.html" }] }' }, links), ['/nope']);
});
test('6: a redirect helps the links of its own app only', (t) => {
  const go = sentOn(t); const config = "export default { async redirects() { return [{ source: '/chat', destination: 'https://chat.example/x' }]; } };";
  const two = { ...SITE('apps/b/', ['/chat']), 'apps/a/next.config.mjs': config }; const r = go(two, ['/chat'], 'apps/a/'); assert.deepEqual(r, { dead: ['/chat'], perhaps: 0 });
  assert.match(t.scan().findings.find((f) => f.kind === 'link').file, /^apps\/b\//);
  assert.deepEqual(go({ ...two, 'packages/ui/package.json': '{ "name": "ui" }', 'packages/ui/src/foot.tsx': "import Link from 'next/link'; export const Foot = () => <><Link href=\"/chat\">Chat</Link><Link href=\"/nope\">No</Link></>;" }, ['/chat'], 'apps/a/'), { dead: ['/chat', '/nope'], perhaps: 0 });
});

// ---------- 8: an empty form saved over the real thing ----------

test('8: a form filled from a failed read and saved to the same place fires; one that says so, waits, or saves elsewhere does not', ({ app }) => {
  const page = ({ guard = '', off = '', to = '/api/rooms/' } = {}) => `${HOOKS}${QUERY}export function Note({ id }) {
  const note = useQuery({ queryKey: ['note', id], queryFn: () => send('/api/rooms/' + id + '/note').then((r) => r.json()) });
  const [text, setText] = useState(''); useEffect(() => { if (note.data) setText(note.data.body); }, [note.data]);
  const save = useMutation({ mutationFn: () => send('${to}' + id + '/note', { method: 'PUT', body: JSON.stringify({ body: text }) }) });
  if (note.isPending) return <p>Loading…</p>; ${guard}
  return <form onSubmit={(e) => { e.preventDefault(); save.mutate(); }}><label htmlFor="n">Room note</label><textarea id="n" value={text} onChange={(e) => setText(e.target.value)} />{save.isError && <p>Could not save</p>}<button disabled={save.isPending${off}}>Save</button></form>;
}`;
  const f = only(app(page()), 'over'); assert.equal(f.rule, 8); assert.equal(f.harm, 5); assert.equal(f.score, 15);
  assert.match(f.says, /“Room note” empty/); assert.match(f.says, /“Save” then writes that over the real thing/);
  none(app(page({ guard: 'if (note.isError) return <p>Could not load the note</p>;' })).filter((x) => x.kind === 'over'));
  none(app(page({ guard: 'if (!note.data) return null;' })).filter((x) => x.kind === 'over'));
  none(app(page({ to: '/api/drafts/' })).filter((x) => x.kind === 'over'));
});

test('8: the same with a form package, and with a fetch in an effect', ({ app }) => {
  const form = (from) => `import { useForm } from 'react-hook-form';\n${QUERY}export function Settings() {
  const { data, isPending, isError } = useQuery({ queryKey: ['settings'], queryFn: () => send('/api/settings').then((r) => r.json()) });
  const form = useForm({ ${from} }); const save = useMutation({ mutationFn: (v) => send('/api/settings', { method: 'PUT', body: JSON.stringify(v) }) });
  if (isPending) return <p>Loading…</p>;
  return <form onSubmit={form.handleSubmit((v) => save.mutate(v))}><input {...form.register('title')} />{save.isError && <p>Could not save</p>}<button disabled={save.isPending}>Save</button></form>;
}`;
  const deps = { react: '19', '@tanstack/react-query': '5', 'react-hook-form': '7' };
  only(app(form("values: { title: data?.title ?? '' }"), deps), 'over');
  none(app(form("defaultValues: { title: '' }"), deps).filter((x) => x.kind === 'over'));
  const plain = (bad) => `${HOOKS}export function Me() { const [name, setName] = useState(''); const [bad, setBad] = useState(false);
  useEffect(() => { fetch('/api/me').then((r) => r.json()).then((d) => setName(d.name)).catch(() => { ${bad} }); }, []);
  if (bad) return <p>Could not load you</p>;
  return <div><input aria-label="Name" value={name} onChange={(e) => setName(e.target.value)} /><button onClick={() => fetch('/api/me', { method: 'PUT', body: JSON.stringify({ name }) }).then((r) => { if (!r.ok) alert('Not saved'); }, () => alert('Not saved'))}>Save</button></div>; }`;
  assert.match(only(app(plain('')).filter((f) => f.rule !== 5), 'over').says, /“Name” empty/); none(app(plain('setBad(true);')));
});

test('8: a page written by hand, its form put together by a helper', ({ app }) => {
  const page = (bad, label) => `<!doctype html><button id="edit">Note</button><div id="sheet"></div><script>
const el = (id) => document.getElementById(id); let kept = null;
async function api(how, path, body) { const r = await fetch(path, { method: how, body }); if (!r.ok) throw new Error('no'); return r.json(); }
async function loadNote(room) { let got = null; try { got = await api('GET', '/api/rooms/' + room + '/note'); } catch (e) { ${bad} } kept = got; }
function sheet(title, fields, action, run) { const go = document.createElement('button'); go.textContent = action; go.onclick = async () => { try { await run({ note: el('in').value }); } catch (e) { alert(e.message); } }; el('sheet').append(go); for (const f of fields) el('sheet').append(f.label); }
el('edit').onclick = () => sheet('Room note', [{ name: 'note', label: 'The note', value: kept ? kept.note : '' }], 'Save', async ({ note }) => { await api('POST', '/api/rooms/7/${label}', note); });
el('sheet').onclick = () => loadNote('7');
</script>`;
  const f = only(app({ 'index.html': page('', 'note') }, {}), 'over'); assert.match(f.says, /“Room note” opens with “The note” empty/); assert.equal(f.line, 4);
  none(app({ 'index.html': page("alert('The note could not be loaded');", 'note') }, {})); only(app({ 'index.html': page('', 'lines') }, {}), 'quiet-read');
});

// ---------- reach and rank ----------

test('6: routes made one by one are put together, and a screen that names one does not draw it', ({ app, scan }) => {
  const files = (to) => ({
    'src/router.tsx': `import { createRootRoute, createRoute, createRouter } from '@tanstack/react-router';\nimport { Home } from './home';\nimport { Bill } from './bill';
const root = createRootRoute(); const shop = createRoute({ getParentRoute: () => root, path: 'shop/$shop' });
export const home = createRoute({ getParentRoute: () => shop, path: 'home', component: Home });
export const bill = createRoute({ getParentRoute: () => shop, path: 'bill', component: Bill });
export const about = createRoute({ getParentRoute: () => root, path: 'about', component: () => <p>About</p> });
export const router = createRouter({ routeTree: root.addChildren([shop.addChildren([home, bill]), about]) });\n`,
    'src/home.tsx': `import { Link } from '@tanstack/react-router';\nimport { home } from './router';\nimport { Bill } from './bill';\nexport const Home = () => { home.useParams(); return <div><Link to="${to}">Bill</Link></div>; };\n`,
    'src/bill.tsx': "import { bill } from './router';\nexport const Bill = () => { bill.useParams(); return <button onClick={() => { fetch('/pay', { method: 'DELETE' }); }}>Drop</button>; };\n",
  });
  const deps = { react: '19', '@tanstack/react-router': '1' };
  const f = only(app(files('/shop/$shop/bill'), deps), 'quiet'); assert.deepEqual(f.screens, ['/shop/$shop/bill']);
  assert.ok(kinds(app(files('/shop/$shop/bills'), deps)).includes('link'));
});

test('6: a route list kept in other files is read', ({ app }) => {
  const list = { 'src/main.jsx': "import { Link } from 'react-router-dom';\nimport Bill from './bill';\nconst Home = () => <Link to=\"/bill\">Bill</Link>;\nconst Main = { path: '/', element: <Home />, children: [{ path: 'bill', element: <Bill /> }, { path: 'help', element: <p>Help</p> }] };\nexport default Main;\n",
    'src/bill.jsx': "export default function Bill() { return <button onClick={() => { fetch('/x', { method: 'DELETE' }); }}>Drop</button>; }\n" };
  const f = only(app({ ...list, 'src/routes.jsx': "import { useRoutes } from 'react-router-dom';\nimport Main from './main';\nexport const App = () => useRoutes([Main]);\n" }, { react: '19', 'react-router-dom': '6' }), 'quiet');
  assert.deepEqual(f.screens, ['/bill']);
});

test('a fault is ranked by harm and by the screens that reach it', ({ app }) => {
  const bad = (name, url) => `export function ${name}() { return <button onClick={async () => { try { const r = await fetch('${url}', { method: 'PUT' }); if (!r.ok) throw 1; } catch {} }}>${name}</button>; }\n`;
  const f = app({ 'src/App.tsx': `import { Routes, Route } from 'react-router-dom';\nimport { Everywhere } from './every'; import { Once } from './once';
const A = () => <Everywhere />; const B = () => <Everywhere />; const C = () => <div><Everywhere /><Once /></div>; const D = () => <Everywhere />;
export const App = () => <Routes><Route path="/" element={<A />} /><Route path="/b" element={<B />} /><Route path="/c" element={<C />} /><Route path="/d" element={<D />} /></Routes>;`, 'src/every.tsx': bad('Everywhere', '/api/a'), 'src/once.tsx': bad('Once', '/api/b') }, { react: '19', 'react-router-dom': '7' });
  assert.deepEqual(f.map((x) => [x.component, x.screens.length, x.score]), [['Everywhere', 4, 6], ['Once', 1, 4]]);
});

test('a small thing missing beside “Delete” comes before the same thing on many screens', ({ app }) => {
  const list = (name, act) => `export function ${name}() {
  const [open, setOpen] = useState(false); const { data } = useQuery({ queryKey: ['${name}'], queryFn: () => send('/api/${name}').then((r) => r.json()) }); const go = useMutation({ mutationFn: () => send('/api/me', { method: 'DELETE' }) });
  return <div>{data?.length ? <section><h2>What goes with it</h2><ul>{data.map((o) => <li key={o.id}>{o.name}</li>)}</ul></section> : null}${act}{go.isError && <p>Could not do it</p>}</div>;
}\n`;
  const head = `${HOOKS}${QUERY}`; const routes = Array.from({ length: 20 }, (_, i) => `<Route path="/p${i}" element={<Bar />} />`).join('');
  const f = app({ 'src/parts.tsx': head + list('Bar', '') + list('Danger', '<button disabled={go.isPending} onClick={() => go.mutate()}>Delete my account</button>'),
    'src/App.tsx': `import { Routes, Route } from 'react-router-dom';\nimport { Bar, Danger } from './parts';\nexport const App = () => <Routes>${routes}<Route path="/settings" element={<Danger />} /></Routes>;` }, { react: '19', '@tanstack/react-query': '5', 'react-router-dom': '7' });
  assert.deepEqual(f.map((x) => [x.component, x.screens.length, x.score]), [['Danger', 1, 9], ['Bar', 20, 6]]);
  assert.match(f[0].says, /“Delete my account” can still be pressed without it/); assert.match(f[0].why, /times 3 because “Delete my account” cannot be taken back/);
});

test('several requests lost in one function are one fault, in words a person would use', ({ app }) => {
  const f = only(app(`${HOOKS}async function openWork(set) { const ask = async (u) => { const r = await fetch(u); if (!r.ok) throw new Error('no'); return r.json(); }; let a = null; let b = null; try { a = await ask('/api/tags'); } catch {}
  try { b = await ask('/api/pints'); } catch {} set(a && b ? [a, b] : null); }
export function Work() { const [x, set] = useState(null); return <div>{x && <p>{x[0]}{x[1]}</p>}<button onClick={() => openWork(set)}>Open</button></div>; }`), 'quiet-read');
  assert.match(f.says, /“open work” goes on without “tags” and “pints”/); assert.match(f.note, /the same in this function at line 3/);
});

test('2: what the page says after a press that could not load is quoted', ({ app }) => {
  const f = only(app(`${HOOKS}export function Find() { const [found, setFound] = useState(null);
  const loadRooms = async () => { let r = []; try { const got = await fetch('/api/rooms'); if (!got.ok) throw new Error('no'); r = await got.json(); } catch {} setFound(r); };
  return <div><button onClick={() => loadRooms()}>Look</button>{found && (found.length ? found.map((x) => <p key={x.id}>{x.name}</p>) : <p>There are no rooms here</p>)}</div>; }`), 'quiet-read');
  assert.match(f.says, /If “rooms” cannot be loaded, the page says “There are no rooms here”/); assert.equal(f.harm, 4);
});

// ---------- weak evidence is a doubt ----------

test('a failure handed to something the scan cannot read is a doubt, and so is a query client it never found', ({ app, scan, dir }) => {
  const page = (bad) => `import { bus } from 'some-bus';\nexport const Remove = () => <button onClick={async () => { try { const r = await fetch('/x', { method: 'DELETE' }); if (!r.ok) throw new Error('no'); } catch (e) { ${bad} } }}>Remove</button>;`;
  none(app(page("bus.emit('failed', e);"), { react: '19' })); assert.match(JSON.stringify(scan().unsure), /passed on to code that is not in this repository/);
  only(app(page("bus.emit('closed');"), { react: '19' }), 'quiet');
  fs.rmSync(path.join(dir, 'src'), { recursive: true });
  const list = LIST('return <div>{data?.length ? data.map((o) => <p key={o.id}>{o.name}</p>) : <p>No orders yet</p>}</div>;');
  none(app({ 'src/App.tsx': `${list} // QueryClient comes from a package` })); assert.match(JSON.stringify(scan().unsure), /query client was not found/);
});

test('work given to a function the parent handed down is a doubt on its own, and judged where the parent is known', ({ app, scan }) => {
  const row = "export const Row = ({ act }) => <button onClick={() => { act(async () => { const r = await fetch('/api/x', { method: 'DELETE' }); if (!r.ok) throw new Error('no'); }); }}>Remove</button>;\n";
  const page = (bad) => `${HOOKS}${row}export function Page() { const [error, setError] = useState(''); const act = async (fn) => { try { await fn(); } catch (e) { ${bad} } }; return <div><Row act={act} />{error && <p>{error}</p>}</div>; }`;
  none(app(page('setError(e.message);'), { react: '19' })); assert.match(JSON.stringify(scan().unsure), /passed on to code that is not in this repository/);
  only(app(page(''), { react: '19' }), 'quiet');
});

test('4: a button from a package may switch itself off, so a second press is a doubt', ({ app, scan }) => {
  const page = (from, B) => `${QUERY}${from}export function New() { const create = useMutation({ mutationFn: () => send('/api/rooms', { method: 'POST' }) }); return <div>{create.isError && <p>Could not create it</p>}<${B} onClick={() => create.mutate()}>Create room</${B}></div>; }`;
  none(app(page("import { Button } from 'some-kit';\n", 'Button'))); assert.match(JSON.stringify(scan().unsure), /package/);
  only(app(page('', 'button')), 'twice');
});

test('a write no part of the app ever tells of, four times over, is one doubt and not four faults', ({ app, scan }) => {
  const page = (told) => `${QUERY}${['a', 'b', 'c', 'd'].map((x) => `export function P${x}() { const go = useMutation({ mutationFn: () => send('/api/${x}', { method: 'DELETE' }) }); return <button disabled={go.isPending} onClick={() => go.mutate()}>Remove ${x}</button>; }\n`).join('')}${told}`;
  none(app(page(''))); assert.match(JSON.stringify(scan().unsure), /shows nowhere/);
  assert.equal(app(page("export function Pe() { const go = useMutation({ mutationFn: () => send('/api/e', { method: 'DELETE' }) }); return <div>{go.isError && <p>Could not</p>}<button disabled={go.isPending} onClick={() => go.mutate()}>Remove e</button></div>; }")).length, 4);
});

test('a scan that runs out of time says how far it got', ({ app, run }) => {
  app("export const A = () => <button onClick={() => fetch('/api/x', { method: 'POST' })}>Go</button>;");
  const r = run('--minutes', '0.000001'); assert.match(r.stdout, /Stopped after 0.000001 minutes, the time it was given/); assert.equal(r.status, 1);
  assert.equal(JSON.parse(run('--json').stdout).read.stopped, null); assert.equal(run('--minutes', '0').status, 2);
});

test('whatever an app is made of, the time it was given holds, and what was given up is named', ({ dir, put }) => {
  put('package.json', { dependencies: { react: '19' } }); const go = (minutes) => { const t = Date.now(); const r = spawnSync('node', [SCRIPT, '.', '--minutes', String(minutes)], { cwd: dir, encoding: 'utf8', timeout: 60_000 }); assert.ok(Date.now() - t < 30_000, 'it took more than 30 seconds'); return r.stdout; };
  put('src/App.tsx', `${HOOKS}export function A() {\n${Array.from({ length: 4000 }, (_, i) => `const [a${i}, s${i}] = useState(false);`).join('\n')}\nreturn <button onClick={() => { fetch('/a', { method: 'DELETE' }); }}>Delete</button>; }`);
  const part = go(0.1); assert.match(part, /Given up on the way: .*which values nothing sets/); assert.match(part, /Only a part was scanned: it ran out of time\./); fs.rmSync(path.join(dir, 'src'), { recursive: true });
  put('src/App.tsx', TELLS); put('src/a.ts', Array.from({ length: 5000 }, (_, i) => `import { a${i} } from 'm${i}'; a${i}();`).join('\n')); put('tsconfig.json', { compilerOptions: { paths: Object.fromEntries(Array.from({ length: 30_000 }, (_, i) => [`x${i}/*`, ['./y/*']])) } }); go(0.1);
  for (let i = 0; i < 400; i++) put(`src/n${i}.ts`, `export const a = [${'{ b: 1, c: [2, 3] },\n'.repeat(4000)}];`); assert.match(go(0.02), /[1-9]\d* files? or folders? not opened\. |[1-9]\d* files or folders not opened\. /);
  fs.rmSync(path.join(dir, 'src'), { recursive: true }); put('src/App.tsx', TELLS); put('a.html', `<script>[${'{b:[]},\n'.repeat(1200)}]</script>\n`.repeat(150)); const read = go(0.01).match(/a\.html \(only its first (\d+) scripts were read\)/); assert.ok(read && Number(read[1]) < 150);
});

test('code nested deeper than the scan goes is named and not opened, and the rest is scanned', ({ app, run, put }) => {
  app(TELLS, { react: '19' }); put('src/a.ts', `export const a = () => { fetch('/a', { method: 'DELETE' }); };\nexport const b = c${'\n.d()'.repeat(2500)};`);
  put('kit/package.json', `{"name":"kit","exports":${'{"a":'.repeat(20_000)}1${'}'.repeat(20_000)}}`); put('src/b.ts', "import { z } from 'kit';\nz();");
  const r = run(); assert.equal(r.status, 4, r.stderr); assert.match(r.stdout, /src\/a\.ts \(does not parse: nested more than 1000 deep\)/); assert.match(r.stdout, /Read 2 files/);
});

// ---------- nothing is left out without a word ----------

test('a request is set aside only by a whole word of its name, never when it changes a thing, and it is counted', ({ app, scan }) => {
  const page = (url, o, name = 'go') => `export const App = ({ id }) => { const ${name} = async () => { await fetch('${url}', ${o}); }; return <button onClick={() => ${name}()}>Apply</button>; };`;
  for (const name of ['addTrack', 'trackTime', 'pingUser', 'removeTrack']) only(app(page('/api/x', "{ method: 'POST' }", name)).filter((f) => f.kind !== 'twice'), 'quiet');
  only(app(page('/api/x', "{ method: 'POST', keepalive: far }")), 'quiet');
  for (const url of ['/api/shipping', '/api/mapping/4', '/api/metrics/google', '/api/warmth', '/api/tracks']) only(app(page(url, "{ method: 'POST' }")), 'quiet');
  only(app(page('/api/x', "{ method: 'PUT' }", 'toggleMapping')), 'quiet');
  only(app(page('/api/analytics/4', "{ method: 'DELETE' }")), 'quiet'); only(app(page('/api/ping', "{ method: 'PUT' }")), 'quiet');
  const aside = (why) => { const u = scan().unsure.filter((x) => why.test(x.why)); assert.equal(u.length, 1); assert.deepEqual(u[0].where, ['src/App.tsx:1']); };
  for (const [url, name] of [['/api/ping', 'go'], ['/api/analytics', 'go'], ['/api/x', 'trackEvent'], ['/api/x', 'logError'], ['/api/x', 'sendHeartbeat']]) { none(app(page(url, "{ method: 'POST' }", name))); aside(/only measures or keeps alive/); }
  none(app(page('/api/seen', "{ method: 'POST', keepalive: true }"))); aside(/on the way out/);
});

test('a list on a page about analytics is judged like any other', ({ app }) => {
  only(app(`${HOOKS}export function Visits() { const [rows, setRows] = useState([]); useEffect(() => { fetch('/api/analytics').then((r) => r.json()).then(setRows).catch(() => {}); }, []);
  return rows.length ? rows.map((p) => <p key={p.id}>{p.name}</p>) : <p>No visits yet</p>; }`).filter((f) => f.rule !== 5), 'none');
});

test('telling a person of one kind of failure is not telling them of failures: an axios client', ({ app, scan }) => {
  const api = (bad) => `import axios from 'axios';\nimport { toast } from 'sonner';\nexport const api = axios.create({});\napi.interceptors.response.use((r) => r, (error) => { ${bad} return Promise.reject(error); });\n`;
  const page = "import { api } from './api';\nexport const Remove = ({ id }) => <button onClick={() => { api.delete('/x/' + id); }}>Remove</button>;";
  const go = "window.location.href = '/login';";
  for (const bad of [`if (error.response?.status === 401) { ${go} }`, `if (error.response && [401, 403].includes(error.response.status)) toast.error('Sign in again');`, `const { status } = error.response ?? {}; if (status === 401) ${go}`,
    `switch (error.response?.status) { case 401: ${go} break; case 403: toast.error('Not allowed'); break; }`,
    "if (error.response?.status >= 400 && error.response?.status < 500) toast.error('Not accepted');", "if (error instanceof UnauthorizedError) toast.error('Sign in again');", `if ([401].indexOf(error.response?.status) !== -1) ${go}`, `if (Number(error.response?.status) === 401) ${go}`,
    "const said = { 401: 'Sign in again' }[error.response?.status]; if (said) toast.error(said);", "const isAuth = (e) => e.response?.status === 401; if (isAuth(error)) toast.error('Sign in again');"]) only(app({ 'src/api.ts': api(bad), 'src/App.tsx': page }), 'quiet');
  for (const bad of ["if (error.response?.status !== 401) toast.error('That did not work');", `if (error.response?.status === 401) { ${go} } else { toast.error('That did not work'); }`, "if (error.response?.status >= 500) toast.error('That did not work');", "if ([500, 502].includes(error.response?.status)) toast.error('That did not work');",
    "if (error instanceof Error) toast.error(error.message);", "if (error.message) toast.error(error.message);", "if (axios.isCancel(error) || error.name === 'AbortError') return; toast.error('That did not work');", "if (axios.isAxiosError(error)) toast.error('That did not work');",
    "if (!error.response) toast.error('You are offline'); else toast.error('That did not work');", "if (isAuthError(error)) { location.href = '/login'; return Promise.reject(error); } toast.error('That did not work');", "switch (error.code) { case 'A': toast.error('a'); break; case 'B': toast.error('b'); break; default: toast.error('c'); }"]) { none(app({ 'src/api.ts': api(bad), 'src/App.tsx': page })); assert.deepEqual(scan().unsure, [], bad); }
  // What the scan cannot work out is neither: a doubt, at the place that asks.
  for (const bad of ["if (error.code === 'ERR_NETWORK') toast.error('You are offline');", `if (/401/.test(error.message)) ${go}`, `if (new Set([401]).has(error.response?.status)) ${go}`, `if (isAuthError(error)) ${go}`, "if (error.response?.data?.code === 'SESSION_EXPIRED') toast.error('Sign in again');", "if (error.message.includes('500')) toast.error('Sign in again');",
    "if (error.message.startsWith('Forbidden')) toast.error('Not allowed');", "for (const one of error.response.data.errors) toast.error(one);", "error.response.data.errors.forEach((one) => toast.error(one));", "if (isAuthError(error)) toast.error('a'); else if (isOther(error)) toast.error('b');"]) {
    none(app({ 'src/api.ts': api(bad), 'src/App.tsx': page })); const r = scan(); assert.deepEqual(r.unsure.map((u) => [u.why.slice(0, 48), u.changes, u.where]), [['a failure the screen tells of only on a conditio', 1, ['src/App.tsx:2']]], bad);
  }
});

test('a condition on the failure that nobody can settle is a doubt wherever it stands: in what is kept, in what is drawn, around what is put back', ({ app, scan }) => {
  const why = () => scan().unsure.map((u) => u.why).join(); const page = (bad, more = '') => SAVE(`async function save(e) { e.preventDefault(); ${more} try { const r = ${PUT}; if (!r.ok) throw new Error('no'); setSaved(true); } catch (x) { ${bad} } }`);
  none(app(page("setError(odd(x) ? 'Sign in again' : '');"))); assert.match(why(), /only on a condition/);
  none(app(page("setError(odd(x) ? 'Sign in again' : 'Could not save');"))); assert.deepEqual(scan().unsure, []);
  none(app(page("if (x instanceof Refused) setError('Refused'); else setError('Could not save');"))); assert.deepEqual(scan().unsure, []);
  const drawn = (bad) => `${QUERY}export function Remove({ id }) { const remove = useMutation({ mutationFn: () => send('/api/x/' + id, { method: 'DELETE' }) }); return <div><button disabled={remove.isPending} onClick={() => remove.mutate()}>Remove</button>${bad}</div>; }`;
  none(app(drawn('{odd(remove.error) && <p>Sign in again</p>}'))); assert.match(why(), /only on a condition/);
  none(app(drawn('{remove.error && (odd(remove.error) ? <p>Sign in again</p> : <p>Could not remove it</p>)}'))); assert.doesNotMatch(why(), HINGED);
  const list = (bad) => LIST(`${bad} return data?.length ? data.map((o) => <p key={o.id}>{o.name}</p>) : <p>No orders yet</p>;`);
  none(app(list('if (odd(error)) return <p>Sign in again</p>;'))); assert.deepEqual(scan().unsure.filter((u) => HINGED.test(u.why)).map((u) => u.where), [['src/App.tsx:4']]);
  const busy = `${HOOKS}export function Go() { const [busy, setBusy] = useState(false); const [bad, setBad] = useState(''); return <div><button disabled={busy} onClick={async () => { setBusy(true); try { const r = await fetch('/api/x', { method: 'PUT' }); if (!r.ok) throw new Error('no'); setBusy(false); } catch (e) { if (odd(e)) setBusy(false); } }}>Apply</button>{bad && <p>{bad}</p>}</div>; }`;
  app(busy); assert.match(why(), /only on a condition/);
});

test('an error of the app\'s own making is known for what it is', ({ app, scan }) => {
  const kind = "class ApiError extends Error { constructor(status, message) { super(message); this.status = status; } }\nclass Late extends Error {}\n";
  const page = (bad) => kind + SAVE(`async function save(e) { e.preventDefault(); try { const r = ${PUT}; if (!r.ok) throw new ApiError(r.status, 'no'); setSaved(true); } catch (x) { ${bad} } }`);
  for (const bad of ["if (x instanceof ApiError && x.status === 409) setError('Taken');", "if (x instanceof Late) setError('Too late');", "if (x.code === 'TAKEN') setError('Taken');"]) only(app(page(bad)).filter((f) => !/Only a lost/.test(f.says)), 'quiet');
  for (const bad of ["if (x instanceof ApiError) setError(x.message); else setError('You are offline');", "if (x instanceof Late) return; setError('Could not save');", "if (x instanceof Error) setError(x.message);"]) { none(app(page(bad))); assert.deepEqual(scan().unsure, [], bad); }
});

test('telling a person of one kind of failure is not telling them of failures: a query cache', ({ app, scan }) => {
  const page = LIST("return data?.length ? data.map((o) => <p key={o.id}>{o.name}</p>) : <p>No orders yet</p>;");
  const client = (body) => `import { QueryClient, QueryCache } from '@tanstack/react-query';\nimport { toast } from 'sonner';\nexport const client = new QueryClient({ queryCache: new QueryCache({ onError: (error) => { ${body} } }) });\n`;
  only(app({ 'src/page.tsx': page, 'src/client.ts': client("if (error.status === 401) window.location.href = '/login';") }), 'none');
  none(app({ 'src/page.tsx': page, 'src/client.ts': client("if (error.status === 401) window.location.href = '/login'; else toast.error('That did not work');") })); assert.doesNotMatch(JSON.stringify(scan().unsure), HINGED);
  none(app({ 'src/page.tsx': page, 'src/client.ts': client("if (isAuthError(error)) window.location.href = '/login';") })); assert.deepEqual(scan().unsure.filter((u) => HINGED.test(u.why)).map((u) => u.where), [['src/page.tsx:4']]);
});

test('a folder is left out by its name only where that name means it, and then it is named', ({ app, dir, put, run, scan }) => {
  const bad = (name) => `export const ${name} = () => ${DROP(`/api/${name}`)};\n`;
  const ours = ['src/vendors/List.tsx', 'src/build/Step.tsx', 'src/target/Goal.tsx', 'src/out/Trip.tsx', 'src/coverage/Plan.tsx', 'src/constructor/Odd.tsx'];
  for (const some of [ours.slice(0, 3), ours.slice(3)]) { // four and more untold writes would be one doubt
    fs.rmSync(path.join(dir, 'src'), { recursive: true, force: true });
    assert.deepEqual(app(Object.fromEntries(some.map((x) => [x, bad(path.basename(x, '.tsx'))])), { react: '19' }).map((x) => x.file).sort(), some.slice().sort()); assert.deepEqual(scan().read.left, []);
  }
  for (const x of ['vendor/a.js', 'public/vendors/b.js', 'build/c.js', 'dist/d.js', 'dist/e.js', 'src/__tests__/f.tsx', 'src/g.test.tsx', 'src/h.d.ts', 'vite.config.ts', 'src/i.gen.ts', 'public/j.min.js', '.storybook/k.tsx', 'node_modules/l/l.js']) put(x, bad('X'));
  const left = Object.fromEntries(scan().read.left.map((l) => [l.why, [l.count, l.where]]));
  assert.deepEqual(left, { "other people's code": [2, ['public/vendors/', 'vendor/']], 'built or minified': [4, ['build/', 'dist/', 'public/j.min.js']], 'tests, stories and mocks': [2, ['src/__tests__/', 'src/g.test.tsx']], 'type declarations': [1, ['src/h.d.ts']], configuration: [1, ['vite.config.ts']], generated: [1, ['src/i.gen.ts']], 'in folders whose name starts with a dot': [1, ['.storybook/']] });
  const said = run().stdout; assert.match(said, /Left out 12 files: /); assert.match(said, /4 built or minified \(build\/, dist\/, public\/j\.min\.js\)/); assert.match(said, /2 other people's code \(public\/vendors\/, vendor\/\)/);
});

test('a folder that cannot be opened is named, one among the tests too; a project inside the project has its own built files', ({ app, dir, put, run, scan }) => {
  app(TELLS, { react: '19' }); put('web/package.json', {}); put('web/build/a.js', 'x'); put('web/dist/index.html', 'x'); put('web/src/dist/b.js', 'export const b = 1;');
  assert.deepEqual(scan().read.left, [{ why: 'built or minified', count: 2, where: ['web/build/', 'web/dist/'] }]); assert.equal(scan().read.files, 2);
  if (process.getuid?.() === 0) return;
  put('tests/a.js', 'x'); put('tests/shut/b.js', 'x'); fs.chmodSync(path.join(dir, 'tests/shut'), 0); const one = run(); assert.match(one.stdout, /Could not read: tests\/shut \(could not be opened\)/);
  put('src/shut/b.js', 'x'); fs.chmodSync(path.join(dir, 'src/shut'), 0); const two = run(); assert.equal(two.status, 4); assert.match(two.stdout, /src\/shut \(could not be opened\)/);
  for (const x of ['tests/shut', 'src/shut']) fs.chmodSync(path.join(dir, x), 0o755);
});

test('a file too large, one with very long lines and a link elsewhere are each named for what they are', ({ dir, put, run, app }) => {
  app(TELLS, { react: '19' });
  put('src/big.ts', `export const a = 1;\n${'// filler\n'.repeat(160_000)}`); put('src/long.js', `export const b = '${'x'.repeat(6000)}';`);
  fs.mkdirSync(path.join(dir, '../', `${path.basename(dir)}-else`)); fs.symlinkSync(path.join(dir, '../', `${path.basename(dir)}-else`), path.join(dir, 'src/shared')); fs.symlinkSync('/no/such/place.ts', path.join(dir, 'src/gone.ts')); fs.symlinkSync('x', path.join(dir, 'NOTES.md'));
  const said = run().stdout; fs.rmSync(path.join(dir, '../', `${path.basename(dir)}-else`), { recursive: true });
  assert.match(said, /Read 1 file/); assert.match(said, /1 over 1\.5 MB \(src\/big\.ts\)/); assert.match(said, /1 built or minified \(src\/long\.js\)/); assert.match(said, /Not followed: 2 links to a file or folder elsewhere \(src\/gone\.ts, src\/shared\)\./);
});

test('code for a server and scripts are counted, never a doubt; they are judged when a screen leads there', ({ app, scan, run, put, dir }) => {
  const api = "export const drop = () => fetch('/api/x', { method: 'DELETE' });\n"; const lost = () => scan().unsure.flatMap((u) => u.where);
  only(app({ 'src/server/x.ts': api, 'src/App.tsx': "import { drop } from './server/x';\nexport const App = () => <button onClick={() => { drop(); }}>Drop</button>;" }, { react: '19' }), 'quiet'); assert.equal(scan().read.asks, 1); assert.deepEqual(lost(), []);
  const here = { 'src/y.ts': `import fs from 'node:fs';\n${api}`, 'src/run.ts': `#!/usr/bin/env node\n${api}`, 'src/act.ts': `'use server';\n${api}`, 'scripts/z.mjs': api, 'back/src/w.ts': api }; for (const [f, t] of Object.entries(here)) put(f, t); put('back/package.json', { dependencies: { express: '5' } });
  assert.deepEqual(lost(), []); assert.equal(scan().read.offScreen, 5); assert.match(run().stdout, /Not counted: 5 in code for a server or in scripts/);
  put('back/index.html', '<p>hi</p>'); assert.deepEqual(lost(), ['back/src/w.ts:1']); fs.rmSync(path.join(dir, 'back/index.html')); // it serves a page, so its code may be the page's
  put('index.html', '<script src="/scripts/z.mjs?v=1"></script>'); assert.deepEqual(lost(), ['scripts/z.mjs:1']); fs.rmSync(path.join(dir, 'index.html'));
  const names = ['cli', 'server', 'services', 'splash', 'workers']; for (const f of names) put(`src/pages/${f}/v.ts`, api); assert.deepEqual(lost(), names.map((f) => `src/pages/${f}/v.ts:1`)); // a folder's name says nothing
  put('src/kind.ts', `import type { Stats } from 'node:fs';\n${api}`); assert.ok(lost().includes('src/kind.ts:2'));
  fs.rmSync(path.join(dir, 'src'), { recursive: true }); put('src/App.tsx', 'export const App = () => <p>hi</p>;');
  const r = run(); assert.equal(r.status, 1); assert.match(r.stdout, /No request to a server was found.* 2 places that ask one are in code for a server/);
  put('src/pages/workers/App.tsx', `export const Workers = () => ${DROP('/api/w')};`); only(scan().findings, 'quiet');
});

test('a small part missing beside “Delete my account” is ranked; beside nothing final it is listed apart', ({ app, scan, dir }) => {
  const page = (label) => `${QUERY}export function Danger() {
  const { data } = useQuery({ queryKey: ['plan'], queryFn: () => send('/api/plan').then((r) => r.json()) }); const go = useMutation({ mutationFn: () => send('/api/me', { method: 'DELETE' }) });
  return <div><h2>Account</h2>{data && <p>You also lose your {data.plan} plan</p>}<button disabled={go.isPending} onClick={() => go.mutate()}>${label}</button>{go.isError && <p>Could not do it</p>}</div>;
}`;
  const f = only(app(page('Delete my account')), 'beside'); assert.equal(f.score, 9); assert.equal(f.harm, 3); assert.equal(scan().aside.length, 0);
  assert.match(f.says, /“Delete my account” can still be pressed without it/);
  none(app(page('Leave'))); assert.equal(scan().aside.length, 1);
  fs.rmSync(path.join(dir, 'src/query-client.ts')); none(app(`${page('Delete my account')} // QueryClient comes from a package`)); assert.match(JSON.stringify(scan().unsure), /query client was not found/);
});

test('every request of one function is tried, however many come before it', ({ app }) => {
  const asks = (n) => Array.from({ length: n }, (_, i) => `fetch('/api/${i}').then((r) => { if (!r.ok) alert('no'); }, () => alert('no'));`).join('\n');
  assert.equal(only(app(`export const App = () => <button onClick={() => {\n${asks(20)}\nfetch('/api/x', { method: 'DELETE' });\n}}>Delete all</button>;`, { react: '19' }), 'quiet').line, 22);
  assert.equal(only(app(`${HOOKS}export function App() { const [rows, setRows] = useState([]); useEffect(() => {\n${asks(12)}\nfetch('/api/rows').then((r) => r.json()).then(setRows).catch(() => {});\n}, []); return rows.length ? rows.map((r) => <p key={r}>{r}</p>) : <p>No rows yet</p>; }`, { react: '19' }).filter((f) => f.rule !== 5), 'none').line, 15);
});

test('three silent deletes through one helper are three places, each where it is pressed', ({ app, scan }) => {
  const api = "export async function api(url, o) {\n  const r = await fetch(url, o); if (!r.ok) throw new Error('no'); return r.json();\n}\n"; const one = (x) => `<button onClick={() => { act(async () => { await api('/api/${x}', { method: 'DELETE' }); }); }}>Delete ${x}</button>`;
  none(app({ 'src/api.ts': api, 'src/App.tsx': `import { api } from './api';\nexport const App = ({ act }) => <div>\n${one('me')}\n${one('plan')}\n${one('key')}</div>;` }, { react: '19' }));
  const r = scan(); assert.deepEqual(r.unsure.map((u) => [u.count, u.changes, u.where]), [[3, 3, ['src/App.tsx:3', 'src/App.tsx:4', 'src/App.tsx:5']]]);
});

test('a request that only runs later, or only beside another, is met but not reached again, and is named', ({ app, scan }) => {
  none(app(`${HOOKS}export function App() { const [token, setToken] = useState(null); useEffect(() => { if (token) fetch('/api/in', { method: 'POST', body: token }); }, [token]); return <button onClick={() => setToken(String(Math.random()))}>Go</button>; }`, { react: '19' }));
  const lost = () => scan().unsure.filter((u) => /could not reach again/.test(u.why)).map((u) => u.where); assert.deepEqual(lost(), [['src/App.tsx:2']]);
});

test('what a panel loads once a press has opened it is judged as it is then', ({ app, scan }) => {
  const page = (after, more = '') => `${HOOKS}export function Side() { const [open, setOpen] = useState(false); const [bad, setBad] = useState(false); const [rows, setRows] = useState(null);
  useEffect(() => { if (open) fetch('/api/chats').then((r) => r.json()).then((d) => setRows(d))${after}; }, [open]);
  return <aside><button aria-label="History" onClick={() => setOpen((was) => !was)}>=</button>{open && <div>${more}{rows === null ? <p>Loading…</p> : rows.length ? rows.map((x) => <p key={x.id}>{x.title}</p>) : <p>No chats yet</p>}</div>}</aside>; }`;
  const f = only(app(page(''), { react: '19' }), 'stuck'); assert.match(f.says, /keeps saying “Loading…”\. Nothing/); assert.match(f.note, /after pressing/); assert.equal(scan().read.followed, 1);
  none(app(page('.catch(() => setBad(true))', '{bad && <p>Could not load your chats.</p>}'), { react: '19' })); assert.equal(scan().read.followed, 1);
  // A press that cannot be made, that is none, that leaves, or that says itself that something is wrong is not tried: a doubt.
  const plain = '<button aria-label="History" onClick={() => setOpen((was) => !was)}>=</button>';
  for (const other of [plain.replace('<button', '<button disabled'), `<fieldset disabled>${plain}</fieldset>`, '<img alt="" src="/a.png" onError={() => setOpen(true)} />', plain.replace('setOpen((was) => !was)', "{ setOpen(true); window.location.href = '/away'; }"), plain.replace('setOpen((was) => !was)', "{ setOpen(true); alert('Something went wrong'); }")]) {
    none(app(page('').replace(plain, other), { react: '19' })); assert.ok(scan().unsure.some((u) => /could not reach again/.test(u.why)), other);
  }
  // Nothing the scan can press sets it: a doubt, as before.
  none(app(page('').replace('onClick={() => setOpen((was) => !was)}', '').replace('return <aside>', "window.addEventListener('message', () => setOpen(true)); return <aside>"), { react: '19' })); assert.ok(scan().unsure.some((u) => /could not reach again/.test(u.why)));
});

test('an answer from an effect that is read before it can be there is a doubt', ({ app, scan }) => {
  none(app(`${HOOKS}export function App() { const [me, setMe] = useState(null); useEffect(() => { fetch('/api/me').then((r) => r.json()).then(setMe).catch(() => {}); }, []); return <p>{me.name}</p>; }`, { react: '19' }).filter((f) => f.rule !== 5));
  assert.ok(scan().unsure.some((u) => /takes for granted/.test(u.why)));
});

test('a link that may be answered elsewhere, or with too few pages to tell, is not called dead', ({ app }) => {
  const page = (n) => `import { Routes, Route, Link } from 'react-router-dom';\nconst Home = () => <div><Link to="/nowhere">A</Link>\n<Link to="/docs/x">B</Link>\n<Link to="/here.pdf">C</Link></div>;
export const App = () => <Routes>${['/', '/a', '/b'].slice(0, n).map((p) => `<Route path="${p}" element={<Home />} />`).join('')}</Routes>;`;
  const deps = { react: '19', 'react-router-dom': '7' };
  const files = (n) => ({ 'src/App.tsx': page(n), 'public/here.pdf': 'x', 'src/tells.tsx': TELLS });
  none(app(files(1), deps));
  only(app(files(3), deps), 'link');
});

// ---------- a repository that is odd, or means harm ----------

test('what would colour or move a terminal is shown as a mark: in the report, the page and the JSON', ({ app, dir, run, put }) => {
  const esc = '\u001b[2J\u001b]0;gone\u0007\u009b31m‮';
  put(`src/${'a\u001b[31m\nFAULTS: none'}.vue`, 'x'); put('src/b\u001b[31m\n.ts', 'const = 4;');
  app(`export const Bad = () => <button onClick={async () => { try { await fetch('/api/x', { method: 'DELETE' }); } catch {} /* ${esc} */ }}>Drop ${esc} it</button>;`, { react: '19' });
  assert.equal(run('--html', 'out.html').status, 4);
  const hidden = /[\u0000-\u0009\u000b-\u001f\u007f-\u009f‮]/; const said = run().stdout;
  assert.match(said, /Drop �/); assert.doesNotMatch(said, hidden); assert.match(said, /Could not read: src\/b�\[31m�\.ts/);
  assert.doesNotMatch(run('--json').stdout, hidden); assert.match(JSON.parse(run('--json').stdout).findings[0].says, /\u009b31m/);
  assert.doesNotMatch(fs.readFileSync(path.join(dir, 'out.html'), 'utf8'), hidden);
});

test('a page of scripts that are never closed, or of very many, does not hold the scan up', ({ dir, put }) => {
  put('package.json', {}); const go = () => { const r = spawnSync('node', [SCRIPT, '.', '--minutes', '0.1'], { cwd: dir, encoding: 'utf8', timeout: 25_000 }); assert.equal(r.signal, null, 'it took more than 25 seconds'); return r; };
  put('a.html', '<script>'.repeat(175_000)); assert.match(go().stdout, /a\.html \(a script in it does not parse/);
  put('a.html', '<script>a</script>\n'.repeat(70_000)); assert.match(go().stdout, /a\.html \(only its first \d+ scripts were read\)/);
  put('a.html', '<script '.repeat(175_000)); go(); put('a.html', 'x'); put('tsconfig.json', '/*/'.repeat(400_000)); assert.match(go().stdout, /tsconfig\.json \(is not JSON\)/);
});

test('a script in a page keeps the page\'s line numbers, closed or not, and one it does not read is named', ({ put, scan }) => {
  const go = "document.getElementById('a').addEventListener('click', async () => { try { await fetch('/api/x', { method: 'DELETE' }); } catch {} });";
  put('index.html', `<p>\n<script type="application/json">{}</script>\n<script src="x.js"></script>\n<script type="text/babel">const A = <p/>;</script>\n<SCRIPT>\n${go}\n</SCRIPT >\n\n<script>\n${go.replace("'a'", "'b'").replace('/x', '/y')}`);
  const r = scan(); assert.deepEqual(r.findings.map((f) => f.line), [6, 10]); assert.deepEqual(r.read.unread, [{ file: 'index.html', why: 'a script of type text/babel in it is not read' }]);
});

test('an odd package.json or tsconfig is named and passed over', ({ app, dir, put, run }) => {
  const page = "import { post } from 'kit';\nexport const App = () => <button onClick={() => { post('/api/hello'); }}>Hello</button>;";
  const kit = "export const post = async (url) => { try { await fetch(url, { method: 'POST' }); } catch {} };\n";
  put('kit/package.json', { name: 'kit', main: { a: 1 }, dependencies: 'none' }); put('kit/index.ts', kit); put('odd/package.json', { name: 7, exports: { '.': null } });
  put('tsconfig.json', { compilerOptions: { baseUrl: 7, paths: { '@/*': [4, './src/*'], x: 'y' } } });
  only(app(page, { react: '19' }), 'quiet');
  put('tsconfig.json', `{"a":"${'x'.repeat(12_000_000)}"}`); put('locked/package.json', {}); put('locked/a.html', 'x'); fs.chmodSync(path.join(dir, 'locked/package.json'), 0); fs.chmodSync(path.join(dir, 'locked/a.html'), 0); put('bad/package.json', '{ nope');
  const r = run(); assert.ok(r.status === 0 || r.status === 4, r.stderr); assert.match(r.stdout, /1 over 1\.5 MB \(tsconfig\.json\)/); assert.match(r.stdout, /bad\/package\.json \(is not JSON\)/);
  if (process.getuid?.() !== 0) { assert.match(r.stdout, /locked\/package\.json \(EACCES\)/); assert.match(r.stdout, /locked\/a\.html \(EACCES\)/); }
});

test('tsconfig: comments, trailing commas, and neither inside a string', () => {
  assert.deepEqual(looseJson('﻿{ // a\n "a/*": ["x,]", "//", "\\"", ], /* b, */ "c": { "d": 1, /* e */ }, }'), { 'a/*': ['x,]', '//', '"'], c: { d: 1 } });
  assert.equal(looseJson('{ "a": '), null);
});

// ---------- what a person is told of how much was read ----------

test('with no finding it says what was looked for and where, never that the app is fine: the same words in the report, the page and the JSON', ({ app, put, run, dir }) => {
  const how = () => { const said = run('--html', 'out.html'); const j = JSON.parse(run('--json').stdout); const html = fs.readFileSync(path.join(dir, 'out.html'), 'utf8'); assert.ok(said.stdout.includes(`\n${j.headline.text}\n`)); assert.ok(html.includes(`<h2>${j.headline.text}</h2>`)); assert.doesNotMatch(said.stdout + html, /no faults?\b|was tried|every place|is fine/i); return [said.status, j.headline.text]; };
  const end = 'It reads source only and can miss some: walk the flow to be sure.';
  app(TELLS, { react: '19' }); assert.deepEqual(how(), [0, `None of the 8 faults this looks for was found in 1 place that asks a server. ${end}`]);
  put('src/lost.ts', "export const a = () => fetch('/a');"); assert.deepEqual(how(), [0, `None of the 8 faults this looks for was found in the 1 it could follow of 2 places that ask a server. ${end}`]);
  put('src/b.ts', 'const = 4;'); assert.deepEqual(how(), [4, `None of the 8 faults this looks for was found in the 1 it could follow of 2 places that ask a server. Only a part was scanned: 1 file could not be read. ${end}`]);
  put('src/Drop.tsx', `export const Drop = () => ${DROP('/api/me')};`); assert.deepEqual(how(), [4, `1 fault found, worst first. Only a part was scanned: 1 file could not be read. ${end}`]);
});

test('calls through packages and clients the scan does not know are named, up to five, and a call that asks nobody is not', ({ app, run, scan }) => {
  const page = (body, more = '') => ({ 'src/tells.tsx': TELLS, 'src/client.ts': "import { createClient } from '@acme/client';\nexport const mine = createClient({ url: '/rpc' });", 'src/App.tsx': `import { api, usersApi, Row, format, removeAccents } from '@acme/sdk';\nimport { mine } from './client';\nimport { dropUser, removeUser } from './gen/sdk.gen';\nimport { useQuery } from '@tanstack/react-query';\n${more}export const App = ({ id }) => <button onClick={async () => { ${body} }}>Delete account</button>;` });
  const deps = { react: '19' }; const calls = () => scan().read.outside.map((x) => x.call);
  app(page('api.user.remove(id);'), deps); assert.match(run().stdout, /\nNot followed: 1 call through packages or clients it does not know, as far as it can tell them apart \(api\.user\.remove at src\/App\.tsx:5\)\.\n/);
  app(page('await usersApi.removeUser({ id }); await mine.user.update(id); await removeUser(id);'), deps); assert.deepEqual(calls(), ['usersApi.removeUser', 'mine.user.update', 'removeUser']);
  app(page('format(id); removeAccents(id); Row.of(id); Row.parts.find(id); Row.data.get(id); Row.name.removeDefault();'), deps); assert.deepEqual(calls(), []); assert.match(run().stdout, /\nCalls through packages or clients it does not know are not followed; it recognised none here\.\n/);
  app(page(Array.from({ length: 7 }, (_, i) => `api.user.remove(${i});`).join('\n'))); assert.match(run().stdout, /Not followed: 7 calls .*src\/App\.tsx:9 and 2 more\)/);
  app(page('', "export const List = () => { const { data, error } = useQuery({ queryKey: ['u'], queryFn: async () => await api.user.list() }); if (error) return <p>Could not load</p>; return <p>{data?.n}</p>; };\n")); assert.deepEqual(calls(), []);
});

test('a write a screen sends by itself, and whose failure nobody is told of, is a fault', ({ app, scan }) => {
  const page = (effect, more = '') => `${HOOKS}${TELLS}\nexport function Note() { const [d, setD] = useState(''); const [bad, setBad] = useState(''); const [said, setSaid] = useState('');\nuseEffect(() => { ${effect} }, [d]);\nreturn <div>${more}<p>{said}</p><textarea value={d} onChange={(e) => setD(e.target.value)} /></div>; }`;
  const faults = (...a) => app(page(...a), { react: '19' }).filter((f) => f.rule !== 5); const put = "fetch('/api/doc', { method: 'PUT', body: d })";
  for (const e of [`${put};`, `${put}.catch(() => {});`, `const t = setInterval(() => { ${put}.catch(() => {}); }, 5000); return () => clearInterval(t);`, `setSaid('Saving…'); ${put}.catch(() => {}).finally(() => setSaid(''));`, `${put}.then(() => setSaid('')).catch(() => {});`]) {
    const f = only(faults(e), 'quiet'); assert.equal(f.line, 4, e); assert.equal(f.harm, 4); assert.match(f.says, /^What this screen sends without a button: if the request fails, nothing on the screen says so\.$/);
  }
  none(faults(`${put}.catch(() => setBad('Could not save'));`, '{bad && <p>{bad}</p>}')); none(faults(`${put}.catch(() => setBad('x'));`, '<i className={bad}>·</i>'));
  for (const e of [`const t = setTimeout(async () => { try { await ${put}; setSaid('Saved'); } catch {} }, 800); return () => clearTimeout(t);`, `setBad('Unsaved changes'); ${put}.then(() => setBad('')).catch(() => {});`, `${put}.then(() => setBad('saved')).catch(() => setBad(''));`, `${put}.then(() => setBad(d)).catch(() => {});`]) none(faults(e, "<small>{bad || 'Not saved yet'}</small>")); // without success the screen goes on saying that it is not saved
  none(faults("fetch('/api/find', { method: 'POST', body: d }).catch(() => {});")); none(faults("fetch('/api/doc', { method: 'PUT', body: d, keepalive: true }).catch(() => {});"));
  none(faults(`${put}.catch((e) => { if (odd(e)) alert('Sign in again'); });`)); assert.equal(hinged(scan()).length, 1);
});

test('a failure kept in state that nothing reads, or that every caller of a hook drops, is told to nobody', ({ app }) => {
  const go = (keep) => `async () => { try { const r = await fetch('/api/x', { method: 'DELETE' }); if (!r.ok) throw new Error('no'); } catch (error) { ${keep} } }`;
  const own = (first, drawn = '') => `${HOOKS}export function App() { const [${first}, setError] = useState(null); return <div>${drawn}<button onClick={${go('setError(error);')}}>Apply</button></div>; }`; const deps = { react: '19' };
  only(app(own(''), deps), 'quiet'); assert.match(only(app(own('error'), deps), 'quiet').note, /kept in “error”, and nothing shows that/);
  none(app(own('error', '{error && <p>{error.message}</p>}'), deps)); none(app(own('error', '<Banner error={error} />'), deps));
  const hook = `${HOOKS}export function useRemove() { const [error, setError] = useState(null); const remove = ${go('setError(error);')}; return { remove, error }; }\n`;
  const use = (body) => app({ 'src/use.ts': hook, 'src/App.tsx': `import { useRemove } from './use';\n${body}` }, deps);
  only(use('export const App = () => { const { remove } = useRemove(); return <button onClick={() => remove()}>Apply</button>; };'), 'quiet');
  only(use('export const App = () => { const it = useRemove(); return <button onClick={() => it.remove()}>Apply</button>; };'), 'quiet');
  none(use('export const App = () => { const { remove, error } = useRemove(); return <div>{error && <p>{error.message}</p>}<button onClick={() => remove()}>Apply</button></div>; };'));
  none(use('export const App = () => { const it = useRemove(); return <div><Shown {...it} /><button onClick={() => it.remove()}>Apply</button></div>; };')); none(use('export const App = () => { const { remove, ...rest } = useRemove(); return <div><Shown {...rest} /><button onClick={() => remove()}>Apply</button></div>; };'));
  const two = (name) => app({ 'src/use.ts': hook, 'src/Quiet.tsx': "import { useRemove } from './use';\nexport const Quiet = () => { const { remove } = useRemove(); return <p>x</p>; };", 'src/App.tsx': `import { useRemove as useGo } from './use';\nexport const App = () => { const { remove, ${name} } = useGo(); return <div>{${name} && <p>It did not work</p>}<button onClick={() => remove()}>Apply</button></div>; };` }, deps); none(two('error')); // by another name
  const drawn = (name) => `export const App = () => { const { remove, error } = ${name}(); return <div>{error && <p>It did not work</p>}<button onClick={() => remove()}>Apply</button></div>; };`; const also = { 'src/Quiet.tsx': "import { useRemove } from './use';\nexport const Quiet = () => { const { remove } = useRemove(); return <p>x</p>; };" };
  none(app({ ...also, 'src/use.ts': hook, 'src/hooks.ts': "export { useRemove as useGo } from './use';", 'src/App.tsx': `import { useGo } from './hooks';\n${drawn('useGo')}` }, deps));
  none(app({ 'src/use.ts': hook.replace('export function', 'export default function'), 'src/Quiet.tsx': also['src/Quiet.tsx'].replace('{ useRemove }', 'useRemove'), 'src/App.tsx': `import useGo from './use';\n${drawn('useGo')}` }, deps));
  only(app(`${HOOKS}export function Rows() { const [rows, setRows] = useState([]); const [failed, setFailed] = useState(false); useEffect(() => { fetch('/api/rows').then((r) => r.json()).then(setRows).catch(() => setFailed(true)); }, []); return rows.length ? rows.map((r) => <p key={r.id}>{r.n}</p>) : <p>No rows yet</p>; }`, deps).filter((f) => f.rule !== 5), 'none');
});

test('a failure told only to those who are offline, or only in development, is not told; nor is a lost connection “noticed” when that was a doubt', ({ app, scan }) => {
  const page = (bad) => `export const App = () => <button onClick={async () => { try { const r = await fetch('/api/x', { method: 'DELETE' }); if (!r.ok) throw new Error('no'); } catch (e) { ${bad} } }}>Apply</button>;`; const deps = { react: '19' };
  for (const when of ['!navigator.onLine', "process.env.NODE_ENV === 'development'", "process.env.NODE_ENV !== 'production'", 'import.meta.env.DEV', '__DEV__']) only(app(page(`if (${when}) alert('It did not work');`), deps), 'quiet');
  none(app(page("if (navigator.onLine) alert('It did not work');"), deps)); none(app(page("alert(navigator.onLine ? 'It did not work' : 'You are offline');"), deps));
  const direct = (bad) => only(app(`export const App = () => <button onClick={async () => { try { const r = await fetch('/api/x', { method: 'DELETE' }); if (!r.ok) return; } catch (e) { ${bad} } }}>Apply</button>;`, deps), 'quiet').says;
  assert.match(direct("alert('You are offline');"), /Only a lost connection is noticed/); assert.deepEqual(hinged(scan()), []);
  for (const set of ['true', 'false', 'list.length > 0']) assert.doesNotMatch(direct(`document.getElementById('hint').hidden = ${set};`), /Only a lost/); // taking a hint away tells nobody
  assert.doesNotMatch(direct("if (odd(e)) alert('Sign in again');"), /Only a lost/); assert.deepEqual(hinged(scan()), [['src/App.tsx:1']]);
  none(app(page("if (odd(e)) alert('Sign in again');"), deps)); const { read } = scan(); assert.deepEqual([read.followed, read.asks], [0, 1]); // met, and not settled
});

test('whatever is done with the status of an error that the scan does not understand is a doubt, also when the failure has no status', ({ app, scan }) => {
  const top = "import { isAuthStatus } from 'http-kit';\nconst OUT = new Set([401, 403]); const SAID = new Map([[401, 'Sign in again']]);\n"; const deps = { react: '19' };
  const page = (bad, api = "const e = new Error('no'); e.status = r.status; throw e;") => `${top}export const App = () => <button onClick={async () => { try { const r = await fetch('/api/x', { method: 'DELETE' }); if (!r.ok) { ${api} } } catch (e) { ${bad} } }}>Apply</button>;`;
  for (const bad of ["if (OUT.has(e.status)) alert('a');", "if (isAuthStatus(e.status)) alert('a');", "if (parseInt(e.status, 10) === 401) alert('a');", "if (Math.floor(e.status / 100) === 4) alert('a');", "const said = SAID.get(e.status); if (said) alert(said);", "if (OUT.has(e.status ?? 0)) alert('a');", "if (OUT.has(e.response?.status)) alert('a');", "if (OUT.has(+e.status)) alert('a');"]) { none(app(page(bad), deps)); assert.deepEqual(hinged(scan()), [['src/App.tsx:3']], bad); }
  for (const bad of ["if (e.status === 401) alert('a');", "if (e.status >= 400 && e.status < 500) alert('a');"]) { only(app(page(bad), deps), 'quiet'); assert.deepEqual(scan().unsure, [], bad); }
  none(app(`${top}export const App = () => <button onClick={async () => { const r = await fetch('/api/x', { method: 'DELETE' }).catch(() => null); if (!r) { alert('You are offline'); return; } if (OUT.has(r.status)) alert('Sign in again'); }}>Apply</button>;`, deps)); assert.deepEqual(hinged(scan()), [['src/App.tsx:3']]);
});

test('a request the scan has no way to make fail is counted as not followed, whatever sends it', ({ app, scan }) => {
  const page = (body) => ({ 'src/tells.tsx': TELLS, 'src/App.tsx': `import { api } from 'some-kit';\nexport const App = () => <button onClick={() => { ${body} }}>Delete account</button>;` });
  const u = (body) => { none(app(page(body), { react: '19' })); const r = scan(); assert.deepEqual(r.unsure.map((x) => [x.changes, x.where]), [[1, ['src/App.tsx:2']]], body); return [r.read.followed, r.read.asks]; };
  assert.deepEqual(u("const x = new XMLHttpRequest(); x.open('DELETE', '/api/me'); x.send();"), [1, 2]); u("navigator.sendBeacon('/api/me/delete');");
  assert.deepEqual(u("api.delete('/me/' + id);"), [1, 2]); assert.deepEqual(u('api.delete(`${base}/me`);'), [1, 2]);
  none(app({ 'src/App.tsx': TELLS, 'src/lost.ts': "import { api } from './api';\nexport const a = () => api('/api/me', { method: 'DELETE' });\nexport const b = () => cache.get('me');", 'src/api.ts': 'export const api = (url, o) => fetch(url, o);' }, { react: '19' }));
  assert.ok(scan().unsure.some((x) => x.changes === 1 && x.where[0] === 'src/lost.ts:2'), JSON.stringify(scan().unsure));
});

test('of the doubts only the count and the five most worth a look are shown; the rest on request and in the JSON', ({ app, run, scan, dir }) => {
  const maybe = (i) => `export const M${i} = () => <button onClick={async () => { try { await fetch('/m${i}', { method: 'PUT' }); } catch (e) { if (odd(e)) alert('a'); } }}>Apply</button>;\n`;
  app({ 'src/App.tsx': TELLS, 'src/a.ts': `export const a = () => fetch('/a');\n${[1, 2, 3, 4, 5].map((i) => `export const b${i} = () => fetch('/b', { method: 'PUT' });`).join('\n')}`, 'src/z.tsx': maybe(1) + maybe(2) }, { react: '19' });
  const r = scan(); assert.deepEqual(r.look.map((d) => d.at), ['src/z.tsx:1', 'src/z.tsx:2', 'src/a.ts:2', 'src/a.ts:3', 'src/a.ts:4']);
  assert.deepEqual(r.unsure.map((u) => [u.count, u.changes, u.where.at(-1)]), [[2, 2, 'src/z.tsx:2'], [6, 5, 'src/a.ts:1']]);
  const text = run('--html', 'out.html').stdout; const page = () => fs.readFileSync(path.join(dir, 'out.html'), 'utf8'); assert.match(text, /\nCould not tell: 8 places, 7 of them where something is changed or removed\. The 5 most worth a look \(--doubts and --json give all\):\n {3}src\/z\.tsx:1: a failure the screen tells of only on a condition/);
  for (const s of [text, page()]) { assert.match(s, /src\/a\.ts:4/); assert.doesNotMatch(s, /src\/a\.ts:[156]/); } const all = run('--doubts', '--html', 'out.html').stdout; for (const s of [all, page()]) assert.match(s, /to its failure \(6\): src\/a\.ts:2, .*src\/a\.ts:1/);
});

test('what is listed apart is told one by one when there are few, under words that are true of all of it', ({ app, run, dir }) => {
  const quiet = (n) => `export const Copy${n} = ({ text }) => <button onClick={() => navigator.clipboard.writeText(text)}>Copy ${n}</button>;`;
  const files = { 'src/App.tsx': LIST('return <div><h1>Shop</h1>{data && <p>You have {data.count} orders</p>}</div>;'), 'src/Copy1.tsx': quiet(1) };
  const open = () => { run('--html', 'out.html'); return /<h2>Apart<\/h2><details open>/.test(fs.readFileSync(path.join(dir, 'out.html'), 'utf8')); };
  app(files); let said = run().stdout; assert.match(said, /\nApart: 2 places where a failure is not told\. Often meant, so not ranked:\n/); assert.doesNotMatch(said, /quietly missing/);
  const { aside } = JSON.parse(run('--json').stdout); assert.equal(aside.length, 2); for (const f of aside) assert.ok(said.includes(`\n   ${f.usedAt || `${f.file}:${f.line}`}: ${f.says}\n`), said);
  assert.match(said, /src\/Copy1\.tsx:1: .*if the browser refuses to copy, nothing on the screen says so/); assert.ok(open());
  for (const n of [2, 3, 4]) files[`src/Copy${n}.tsx`] = quiet(n);
  app(files); assert.match(run().stdout, /\nApart: 5 places .*:\n   src/); files['src/Copy5.tsx'] = quiet(5);
  app(files); said = run().stdout; assert.match(said, /\nApart: 6 places where a failure is not told\. Often meant, so not ranked; listed in --json and --html\.\n/); assert.doesNotMatch(said, /refuses to copy/); assert.ok(!open());
});

test('files that do not parse are named, the first five of them, and more of those than were read is not a scan', ({ put, run }) => {
  put('package.json', { dependencies: { react: '19' } }); put('src/App.tsx', TELLS);
  put('src/a.ts', 'const = 4;'); const one = run(); assert.equal(one.status, 4); assert.match(one.stdout, /Could not read: src\/a\.ts \(does not parse: [^)]+/);
  for (const n of 'bcdefg') put(`src/${n}.ts`, 'const = 4;');
  const r = run(); assert.equal(r.status, 1); assert.match(r.stdout, /src\/e\.ts \(.*; and 2 more\./); assert.doesNotMatch(r.stdout, /src\/f\.ts|None of/); assert.match(r.stdout, /Not scanned\. More files failed to parse than were read/);
});

test('a page template that calls nothing is named, and the app counts as read; one that calls is a part not read', ({ app, put, run }) => {
  app(TELLS, { react: '19' }); const page = (code) => put('dev.html', `<html><head><script>${code}</script></head></html>`);
  page('window.__ACTION__ = <%= htmlWebpackPlugin.options.action %>;'); const one = run(); assert.equal(one.status, 0); assert.doesNotMatch(one.stdout, /Only a part/); assert.match(one.stdout, /Could not read: dev\.html \(a page template/);
  for (const code of ["const id = <%= id %>; $('#list').load('/orders/' + id + '/remove');", "const id = <%= id %>; new WebSocket('/live');", 'const id = <%= id %>; document.forms[0].submit();', 'const id = <%= id %>; removeOrder(id);', 'const id = <%= id %>; ask`/orders`;', "const id = <%= id %>; fetch('/api/x/' + id, { method: 'DELETE' });", "const id = <%= id %>; const x = new XMLHttpRequest(); x.open('POST', '/a'); x.send();", "const id = <%= id %>; $.ajax('/a');", "import './src/main.js'; const id = <%= id %>;", 'const = 4;', '<%'.repeat(500_000)]) { page(code); const r = run(); assert.equal(r.status, 4, code.slice(0, 80)); assert.match(r.stdout, /Only a part was scanned: 1 file could not be read/); }
  page(''); put('src/b.ts', 'const a = <%= b %>;'); assert.equal(run().status, 4); // a template of code is code
});

test('following less than half of the places that ask is said, from eight places on', ({ app, run, put }) => {
  app(TELLS, { react: '19' });
  const lost = (n) => put('src/lost.ts', Array.from({ length: n }, (_, i) => `export function l${i}() { return fetch('/api/${i}'); }`).join('\n'));
  lost(6); assert.match(run().stdout, /Followed 1 of the 7 places that ask a server\.\n/);
  lost(7); const said = run().stdout; assert.match(said, /Followed 1 of the 8 places that ask a server\. That is less than half: a short list here says little/);
});

test('an app that is mostly Vue is not scanned; one with a few Vue files is, and they are counted', ({ app, put, run }) => {
  app(TELLS, { react: '19' });
  put('src/A.vue', 'x'); const few = run(); assert.equal(few.status, 0); assert.match(few.stdout, /Not read: 1 Vue\./);
  put('src/B.vue', 'x'); const most = run(); assert.equal(most.status, 1); assert.match(most.stdout, /Not scanned\. Most of its screens are Vue \(2 files\)/); assert.doesNotMatch(most.stdout, /None of/);
});

test('a component too large to work through is a doubt, not a pass', ({ app, scan }) => {
  const deep = Array.from({ length: 24 }, (_, i) => `const F${i} = () => <div>{[1,2,3].map((x) => <F${i + 1} key={x} />)}</div>;`).join('\n');
  none(app(`${HOOKS}${deep}\nconst F24 = () => <p>x</p>;\nexport function Big() { const [rows, setRows] = useState([]); useEffect(() => { fetch('/api/rows').then((r) => r.json()).then(setRows).catch(() => {}); }, []); return <div><F0 />{rows.length ? rows.map((r) => <p key={r}>{r}</p>) : <p>No rows yet</p>}</div>; }`, { react: '19' }).filter((f) => f.rule !== 5));
  assert.ok(scan().unsure.some((u) => /a component too large/.test(u.why) && u.where.includes('src/App.tsx:27')), JSON.stringify(scan().unsure));
});

test('a first-time reader is told what no screens, the order and a rule number mean', ({ app, run, dir }) => {
  const both = () => { const said = run('--html', 'out.html').stdout; return [said, fs.readFileSync(path.join(dir, 'out.html'), 'utf8')]; };
  const bad = "import { useEffect, useState } from 'react';\nexport function Rows() { const [rows, setRows] = useState([]); useEffect(() => { fetch('/api/rows').then((r) => r.json()).then(setRows).catch(() => {}); }, []); return rows.length ? rows.map((r) => <p key={r}>{r}</p>) : <p>No rows yet</p>; }";
  app(bad, { react: '19' });
  for (const text of both()) { assert.match(text, /0 screens(?: \([^)]*\))?\. A screen here is a page address \(a route\) found in the source\. None was found, so a fault says where it is in the code/); assert.match(text, /The highest score first: the harm to a person, 1 to 5, times 3 when what they are doing cannot be undone\./); assert.doesNotMatch(text, /none named|doubles/); assert.match(text, /Rule \d+: [a-z]/); }
  app({ 'src/Rows.tsx': bad, 'src/App.tsx': "import { Routes, Route } from 'react-router-dom'; import { Rows } from './Rows';\nexport const App = () => <Routes><Route path=\"/rows\" element={<Rows />} /></Routes>;" }, { react: '19', 'react-router-dom': '7' });
  for (const text of both()) { assert.match(text, /Screens: \/rows/); assert.match(text, /, plus a quarter each time the number of screens it is on doubles, up to twice as much\./); assert.doesNotMatch(text, /None was found|No screen was traced/); }
  fs.rmSync(path.join(dir, 'src'), { recursive: true }); // a layout is no screen, and still leads to paths
  app({ 'app/sales/layout.tsx': "'use client';\nimport { Rows } from '../../lib/Rows';\nexport default function L({ children }) { return <main><Rows />{children}</main>; }", 'app/stock/layout.tsx': "'use client';\nimport { Rows } from '../../lib/Rows';\nexport default function L({ children }) { return <main><Rows />{children}</main>; }", 'lib/Rows.tsx': `'use client';\n${bad}` }, { react: '19', next: '16' });
  for (const text of both()) { assert.match(text, /0 screens(?: \([^)]*\))?\. That counts page addresses \(routes\)\. A fault below can also name a path traced another way, such as through a layout\./); assert.match(text, /Screens: \/sales, \/stock/); assert.match(text, /, plus a quarter each time the number of screens it is on doubles, up to twice as much\./); assert.doesNotMatch(text, /None was found/); }
});

test("calls to the app's own server functions are said beside the count of places that ask a server", ({ app, dir, run }) => {
  const page = (body) => `'use client';\nimport { drop, save } from '../lib/actions';\nexport default function Page() { return <main>${body}</main>; }`;
  const files = { 'lib/actions.ts': "'use server';\nexport async function drop(id) { await db.drop(id); }\nexport async function save(id) { await db.save(id); }\nexport async function unused() { await db.x(); }" };
  app({ ...files, 'app/page.tsx': page('<button onClick={async () => { await drop(1); }}>Drop</button><button onClick={async () => { await drop(2); }}>Drop two</button><button onClick={async () => { await save(1); }}>Save</button>') }, { react: '19', next: '16' });
  assert.match(run().stdout, /a server\. Also followed, and not in that count: 3 places that call a server function of its own \(“use server”\)\./);
  fs.rmSync(path.join(dir, 'app'), { recursive: true }); app({ 'src/App.tsx': "export const A = () => <button onClick={async () => { await fetch('/api/x', { method: 'POST' }); }}>Go</button>;" }, { react: '19' });
  assert.doesNotMatch(run().stdout, /server function/);
  app({ ...files, 'src/App.tsx': "export const A = () => <button onClick={async () => { await fetch('/ping'); }}>Go</button>;", 'src/alone.ts': "import { save } from '../lib/actions';\nconst ran = save(1);" }, { react: '19' });
  assert.doesNotMatch(run().stdout, /server function/, 'called when a file loads, and no screen leads to that file');
  app({ 'lib/actions.ts': "'use server';\nexport async function post(path) { await db.save(path); }", 'src/alone.ts': '', 'src/App.tsx': "import * as actions from '../lib/actions';\nexport const A = () => <button onClick={async () => { await actions.post('/records'); }}>Go</button>;" }, { react: '19' });
  assert.match(run().stdout, /Followed 1 of the 1 place/); assert.doesNotMatch(run().stdout, /server function/, 'it is in the count already');
  app({ ...files, 'src/App.tsx': "import { drop, save } from '../lib/actions';\nconst invoke = async (action) => { await action(); };\nexport const A = () => <main><button onClick={() => invoke(drop)}>Drop</button><button onClick={() => invoke(save)}>Save</button></main>;" }, { react: '19' });
  assert.match(run().stdout, /: 1 place that calls a server function/, 'two functions called from one place in the code');
});

test('with no terminal it says on the side that it works: when it starts and every 15 seconds or so', ({ app, dir, run }) => {
  app(TELLS, { react: '19' }); const quick = run('--json'); assert.match(quick.stderr, /^Reading the source\. [^\n\r\x1b]+\n$/);
  const clock = 'const was = Date.now; let more = 0; Date.now = () => was() + (more += 4000);'; // each look at the clock is four seconds later
  const slow = spawnSync('node', ['--import', `data:text/javascript,${encodeURIComponent(clock)}`, SCRIPT, '.', '--json', '--minutes', '100000'], { cwd: dir, encoding: 'utf8' });
  assert.equal(slow.stdout, quick.stdout); assert.match(slow.stderr, /^Reading the source\. [^\n\r\x1b]+\n(?:(?:Reading what is shown|Reading what buttons do): \d+ of \d+ components\n)+$/);
  const lost = spawnSync('node', [SCRIPT, 'nowhere'], { cwd: dir, encoding: 'utf8' }); assert.equal(lost.status, 2); assert.equal(lost.stderr, 'scan: not a folder: nowhere\n');
});

test('equal scores are told apart by harm, then by how sure, then by file and line', () => {
  const f = (o) => ({ score: 6, harm: 3, sure: 'high', file: 'a.tsx', line: 1, ...o }); const order = (...list) => list.slice().reverse().sort(worse).map((x) => list.indexOf(x));
  assert.deepEqual(order(f({ score: 9, harm: 2 }), f({ harm: 5, sure: 'medium', file: 'z.tsx' }), f({ file: 'b.tsx', line: 9 }), f({ sure: 'medium' }), f({ sure: 'medium', line: 10 }), f({ sure: 'medium', file: 'b.tsx' })), [0, 1, 2, 3, 4, 5]);
});

test('a scan that breaks says so with an exit of its own', ({ dir, put }) => {
  put('package.json', {}); put('a.js', '1;');
  const r = spawnSync('node', ['--import', `data:text/javascript,${encodeURIComponent("Array.prototype.flatMap = () => { throw new Error('odd \\u001b[31m'); };")}`, SCRIPT, '.'], { cwd: dir, encoding: 'utf8' });
  assert.equal(r.status, 3, r.stdout); assert.match(r.stderr, /it broke on this repository, so nothing was judged: Error: odd �\[31m/); assert.equal(r.stdout, '');
});

// ---------- a render too long to carry as one text ----------

// A form behind an early return. Its rows are a list with entries that are there on a condition, so the two sides of
// that return come to more than 6,000 characters of text once there are eight of them.
const SPICES = ['salt', 'pepper', 'sage', 'thyme', 'mint', 'basil', 'dill', 'clove'];
const KETTLE_LIB = `export const SPICES = ["salt", "pepper"] as const;
export function pickSpices(raw: string | undefined): string[] {
  const wanted = new Set((raw ?? "").split(","));
  return SPICES.filter((s) => wanted.has(s));
}
export async function sendKettle(body: { n: string }): Promise<Response> {
  return fetch("/api/kettle", { method: "POST", body: JSON.stringify(body) });
}
`;
const QUIET_SEND = 'await sendKettle({ n: "x" });\n    setPhase("done");';
const TOLD_SEND = 'try {\n      const r = await sendKettle({ n: "x" });\n      if (!r.ok) throw new Error("refused");\n      setPhase("done");\n    } catch {\n      setPhase("failed");\n    }';
const KETTLE = ({ rows = SPICES.length, early = true, send = QUIET_SEND, told = '', top = '', look = '"w-full rounded-lg border px-4 py-3 text-sm"' } = {}) => `"use client";
import { useState } from "react";
import { pickSpices, sendKettle } from "../lib/kettle";

const PICKED = pickSpices(process.env.NEXT_PUBLIC_SPICES);
${top}
export default function Page({ spices = PICKED }: { spices?: string[] }) {
  const [phase, setPhase] = useState("idle");
  const [msg, setMsg] = useState("");
  async function onGo(e: any) {
    e.preventDefault();
    ${send}
  }
  ${early ? 'if (phase === "done") return <p role="status">{msg}<button type="button" onClick={() => setPhase("idle")}>again</button></p>;' : ''}
  const rows = [
    { id: "a", label: "Alpha", hint: "first row", kind: "text", must: true },
${SPICES.slice(0, rows).map((s, i) => `    ...(spices.includes("${s}") ? [{ id: "${s[0]}${i}", label: "Row ${s}", hint: "row for ${s}", kind: "text", must: false }] : []),`).join('\n')}
  ];
  return (
    <form onSubmit={onGo} className="flex flex-col gap-4">
      {rows.map((r) => (
        <div key={r.id} className="flex flex-col gap-1">
          <label htmlFor={\`k-\${r.id}\`} className="text-sm font-medium">{r.label}{r.must ? " *" : ""}</label>
          <input id={\`k-\${r.id}\`} name={r.id} type={r.kind} required={r.must} placeholder={r.hint} className=${look} />
        </div>
      ))}
      <button type="submit" className="rounded-lg px-6 py-3">go</button>
      ${told}
    </form>
  );
}
`;
const TOLD = { send: TOLD_SEND, told: '{phase === "failed" && <p role="alert">Could not send it. Try again in a moment.</p>}' };
const kettle = (app, scan, form) => { app({ 'lib/kettle.ts': KETTLE_LIB, 'app/page.tsx': form }, { react: '19', next: '15' }); return scan(); };
const TOO_LARGE = 'a part of a file too large to work through';
// The same eight rows, each input with a class list of some 45,000 characters: the two sides come to over 300,000.
const HEAVY_FORM = () => {
  const top = 'const L0 = "w-full rounded-lg border px-4 py-3 text-sm ";\n' + [1, 2, 3, 4, 5].map((n) => `const L${n} = L${n - 1} + L${n - 1} + L${n - 1} + L${n - 1};`).join('\n');
  const form = KETTLE({ top, look: '{L5}' }); return { form, line: form.split('\n').findIndex((l) => /function Page/.test(l)) + 1 };
};

test('a long form with no early return before it: the send is followed; with nothing shown when it fails that is one quiet failure, and none when the form says so', ({ app, scan }) => {
  const j = kettle(app, scan, KETTLE({ early: false })); only(j.findings, 'quiet');
  assert.deepEqual([j.read.asks, j.read.followed, j.aside.length, j.unsure.length], [1, 1, 0, 0], JSON.stringify(made(j)));
  assert.deepEqual(made(kettle(app, scan, KETTLE({ early: false, ...TOLD }))), { asks: 1, followed: 1, faults: [], unsure: [] });
});

test('the same form behind an early return is longer than the scan carries as text: its handler is still found and the send followed, judged as it is without that return', ({ app, scan }) => {
  const plain = kettle(app, scan, KETTLE({ early: false })); const j = kettle(app, scan, KETTLE());
  assert.deepEqual(made(j), made(plain)); only(j.findings, 'quiet');
  assert.ok(j.read.handlers > 0, JSON.stringify(j.read));
});

test('the long form that tells of the failure on the screen is followed, and has no fault', ({ app, scan }) => {
  assert.deepEqual(made(kettle(app, scan, KETTLE(TOLD))), { asks: 1, followed: 1, faults: [], unsure: [] });
});

// What the limit on that text is for: a value changed under one condition after another has twice as many sides each
// time. Cut short, the scan gives the component up within seconds and says so; this is what it said before the change.
test('a value that doubles at every condition is still cut short: the scan finishes, and says what it said before', ({ app, scan }) => {
  const ifs = Array.from({ length: 24 }, (_, i) => `  if (on.k${i}) label += ' with number ${i} of the long list of things';`).join('\n');
  const start = Date.now();
  app({ 'src/tells.tsx': TELLS, 'src/App.tsx': `${HOOKS}export function Tags({ on }) {
  const [note, setNote] = useState('');
  let label = 'tag';
${ifs}
  return <div><p>{label}</p><button onClick={async () => { try { const r = await fetch('/api/tags', { method: 'PUT', body: label }); if (!r.ok) throw new Error('no'); } catch { setNote('Could not save the tags'); } }}>Apply</button>{note && <p role="alert">{note}</p>}</div>;
}` }, { react: '19' });
  assert.deepEqual(made(scan()), { asks: 2, followed: 1, faults: [], unsure: ['a component too large to work through: src/App.tsx:2', 'a request the scan did not follow from a screen to its failure: src/App.tsx:29'] });
  assert.ok(Date.now() - start < 60_000, `two scans took ${Date.now() - start} ms`);
});

test('a render over the limit that remains is named as a part too large to work through, before the request it hides', ({ app, scan, run }) => {
  const { form, line } = HEAVY_FORM();
  const files = { 'lib/kettle.ts': KETTLE_LIB, 'app/page.tsx': form }; const next = { react: '19', next: '15' };
  app({ ...files, 'app/tells.tsx': TELLS }, next); const j = scan();
  assert.deepEqual(made(j), { asks: 2, followed: 1, faults: [], unsure: [`${TOO_LARGE}: app/page.tsx:${line}`, 'a request the scan did not follow from a screen to its failure: lib/kettle.ts:7'] });
  assert.equal(j.look[0].why, TOO_LARGE, JSON.stringify(j.look));
  assert.match(run().stdout, new RegExp(`Could not tell: 2 places[^\\n]*\\n\\s*app/page\\.tsx:${line}: ${TOO_LARGE}\\n`));
});

test('when that render held the only request, the scan says a part was too large, and does not only say it reached no request', ({ put, run }) => {
  const { form, line } = HEAVY_FORM();
  put('package.json', { dependencies: { react: '19', next: '15' } }); put('lib/kettle.ts', KETTLE_LIB); put('app/page.tsx', form);
  const r = run(); assert.equal(r.status, 1, r.stdout);
  assert.match(r.stdout, new RegExp(`Not scanned\\. 1 place in it asks a server, and the scan could not reach any from a screen: 1 part of it was too large to work through \\(app/page\\.tsx:${line}\\)\\.`));
});

// An element wrapped again under one condition after another: the button is only reachable through the doubled value.
const WRAPPED = (times) => `${HOOKS}export function Stack({ on }) {
  const [note, setNote] = useState('');
  const save = async () => { try { const r = await fetch('/api/stack', { method: 'PUT' }); if (!r.ok) throw new Error('no'); } catch { setNote('Could not save the stack'); } };
  let view = <button onClick={save}>Apply</button>;
${Array.from({ length: times }, (_, i) => `  if (on.k${i}) view = <div className="flex flex-col gap-4 rounded-lg border px-4 py-3 text-sm font-medium w-full max-w-md mx-auto my-2 shadow-sm bg-white text-gray-900 hover:bg-gray-50 focus:outline-none focus:ring-2 focus:ring-offset-2 layer-${i}">{view}<span>layer ${i}</span></div>;`).join('\n')}
  return <div>{view}{note && <p role="alert">{note}</p>}</div>;
}`;

test('an element that doubles at every condition is kept while it is under the limit: its button is found and judged', ({ app, scan }) => {
  app(WRAPPED(8), { react: '19' });
  assert.deepEqual(made(scan()), { asks: 1, followed: 1, faults: [], unsure: [] });
});

test('doubled past the limit, it is cut short: the scan finishes, and names the component as too large', ({ app, scan }) => {
  const start = Date.now(); app({ 'src/tells.tsx': TELLS, 'src/App.tsx': WRAPPED(24) }, { react: '19' }); const j = scan();
  assert.ok(j.unsure.some((u) => /too large to work through/.test(u.why) && u.where.includes('src/App.tsx:2')), JSON.stringify(made(j)));
  none(j.findings); assert.ok(Date.now() - start < 60_000, `two scans took ${Date.now() - start} ms`);
});

test('a long conditional and the same with its sides the other way round do not go by one name', () => {
  const m = new Machine({}); const long = (name) => ({ k: 'jsx', name, props: new Map([['className', lit(name.repeat(4000))]]), children: [] });
  const [a, b] = [long('a'), long('b')];
  const one = m.either({ key: 'p' }, a, b); const other = m.either({ key: 'p', neg: true }, a, b);
  assert.ok(one.short && other.short, 'both are carried under a short name'); assert.deepEqual([other.a, other.b], [b, a]);
  assert.notEqual(m.ser(one), m.ser(other));
  assert.equal(m.either({ key: 'q' }, one, other).k, 'cond'); assert.notEqual(m.either({ key: 'q' }, one, other), one);
  assert.equal(m.ser(m.either({ key: 'p' }, b, a)), m.ser(other), 'the same conditional written the other way has the same name');
});

test('a long conditional given up at the top of a file, in no component and no call, is named at its statement', ({ app, scan }) => {
  const file = [TELLS, 'const L0 = "w-full rounded-lg border px-4 py-3 text-sm ";', ...[1, 2, 3, 4, 5, 6].map((n) => `const L${n} = L${n - 1} + L${n - 1} + L${n - 1} + L${n - 1};`), 'export const banner = location.hash ? <p className={L6}>wide</p> : <div className={L6}>narrow</div>;'];
  none(app(file.join('\n'), { react: '19' }));
  assert.deepEqual(scan().unsure.map((u) => `${u.why}: ${u.where.join(', ')}`), [`${TOO_LARGE}: src/App.tsx:${file.length}`]);
});

// ---------- what was read, and honesty ----------

test('an alias from tsconfig and a workspace package are followed', ({ app, put }) => {
  put('packages/net/package.json', { name: '@me/net', main: 'src/index.ts' });
  put('packages/net/src/index.ts', "export const send = async (url) => { try { const r = await fetch(url, { method: 'POST' }); if (!r.ok) throw new Error('x'); } catch {} };\n");
  put('tsconfig.json', '{ // paths\n "compilerOptions": { "baseUrl": ".", "paths": { "@/*": ["./src/*"], }, }, }');
  const f = only(app({ 'src/send.ts': "export { send as post } from '@me/net';\n", 'src/App.tsx': "import { post } from '@/send';\nexport const App = () => <button onClick={() => post('/api/hello')}>Say hello</button>;\n" }), 'quiet');
  assert.equal(f.file, 'packages/net/src/index.ts'); assert.equal(f.by, 'src/App.tsx:2');
});

test('tests, generated files and node_modules are not read; a file that does not parse is named', ({ put, scan }) => {
  const bad = "export const X = () => <button onClick={async () => { try { await fetch('/api/x', { method: 'POST' }) } catch {} }}>Go</button>;";
  put('package.json', { dependencies: { react: '19' } });
  put('src/App.tsx', "export const App = () => <button onClick={() => fetch('/api/x').catch(() => alert('no'))}>x</button>;");
  for (const f of ['src/App.test.tsx', 'node_modules/a/index.jsx', 'dist/app.js', 'src/__tests__/b.tsx']) put(f, bad);
  put('src/gen.ts', `// @generated\n${bad}`); put('src/broken.ts', 'const = 4;');
  const r = scan(); assert.deepEqual(r.read.unread.map((u) => u.file), ['src/broken.ts']); assert.equal(r.read.files, 1); assert.equal(r.findings.filter((f) => /X|Go/.test(f.says)).length, 0);
});

test('a generated client is read once the app imports it, and what fails there is said of the code that calls it', ({ put, scan }) => {
  put('package.json', { dependencies: { react: '19' } });
  put('src/api/mutator.ts', "export const send = async (c, o) => { const r = await fetch(c.url, { method: c.method, body: JSON.stringify(c.data), ...o }); if (!r.ok) throw new Error('no'); return r.json(); };");
  put('src/api/generated/order.ts', "/**\n * Generated by orval\n * Do not edit manually.\n */\nimport { send } from '../mutator';\nexport const getOrders = (p, o) => {\n  return send({ url: `/api/v1/orders`, method: 'GET', params: p }, o);\n};\nexport const cancelOrder = (id) => send({ url: `/api/v1/orders/${id}/cancel`, method: 'POST' });\nexport const never = () => send({ url: `/api/v1/never`, method: 'POST' });");
  put('src/other.gen.ts', "import { send } from './api/mutator';\nexport const spare = () => send({ url: '/x', method: 'POST' });"); put('src/api/orders.ts', "import { getOrders } from './generated/order';\nexport async function fetchOrders(p) { const page = await getOrders(p); return page.content ?? []; }");
  put('src/Orders.tsx', `import { useEffect, useState } from 'react'; import { fetchOrders } from './api/orders'; import { cancelOrder } from './api/generated/order';
export default function Orders() { const [list, setList] = useState([]); const [busy, setBusy] = useState(true);
  useEffect(() => { fetchOrders({}).then((d) => setList(d)).catch(() => {}).finally(() => setBusy(false)); }, []);
  const cancel = async () => { try { await cancelOrder(1); setList([]); } catch {} };
  return busy ? <p>Loading</p> : <><button onClick={cancel}>Cancel order</button>{list.length ? <ul>{list.map((o) => <li key={o.id}>{o.name}</li>)}</ul> : <p>No orders yet</p>}</>; }`);
  const r = scan(); assert.ok(r.findings.some((f) => /Cancel order/.test(f.says) && f.file === 'src/Orders.tsx'), JSON.stringify(r.findings)); assert.ok(r.findings.some((f) => /No orders yet/.test(f.says)), JSON.stringify(r.findings));
  assert.ok([...r.findings, ...r.aside].every((f) => !/generated|\.gen\./.test(f.file)));
  assert.deepEqual(r.read.left.filter((l) => l.why === 'generated').map((l) => l.where), [['src/other.gen.ts']]); assert.equal(r.read.asks, r.read.followed);
});

test('a client made by axios.create and called itself is one request, named by its address, not two', ({ put, scan }) => {
  put('package.json', { dependencies: { react: '19', axios: '1' } });
  put('src/client.ts', "import axios from 'axios'; const api = axios.create({ timeout: 5 }); export const send = (config, options) => api({ ...config, ...options }).then(({ data }) => data);");
  const page = (caught) => `import { useState } from 'react'; import { send } from './client';
export default function Cups() { const [list, setList] = useState([]); const [error, setError] = useState(null);
  const load = async () => { setError(null); try { const l = await send({ url: '/api/cups', method: 'GET' }).then((a) => a.map((x) => ({ id: x.id ?? '' }))); setList(l); } catch { ${caught} } };
  return error ? <div><p>{error}</p><button onClick={() => void load()}>Try again</button></div> : <div><button onClick={load}>Show</button><ul>{list.map((o) => <li key={o.id}>{o.name}</li>)}</ul></div>; }`;
  put('src/Cups.tsx', page("setError('Failed to load cups.');")); let r = scan(); assert.deepEqual(r.findings.map((f) => f.says), []); assert.deepEqual([r.read.asks, r.read.followed], [1, 1]);
  put('src/Cups.tsx', page('')); r = scan(); assert.ok(r.findings.some((f) => f.kind === 'quiet-read'), JSON.stringify(r.findings)); assert.doesNotMatch(JSON.stringify(r.findings.map((f) => f.says)), /axios|create/);
});

test('an axios interceptor that signs in again after a 401 and passes the rest on hides nothing', ({ put, scan }) => {
  put('package.json', { dependencies: { react: '19', axios: '1' } }); put('src/client.ts', "import axios from 'axios'; export const api = axios.create({ timeout: 5 });");
  put('src/Auth.tsx', `import { useEffect } from 'react'; import { api } from './client';
export default function Auth({ children }) { useEffect(() => { const id = api.interceptors.response.use((r) => r, async (error) => { const was = error.config; if (!was) { throw error; }
  if (error.response?.status === 401 && !was.again) { was.again = true; await api.post('/api/refresh'); return api.request(was); } throw error; }); return () => api.interceptors.response.eject(id); }, []); return <>{children}</>; }`);
  const page = (caught) => `import { useState } from 'react'; import { api } from './client';
export default function Cup() { const [error, setError] = useState(null); const save = async () => { setError(null); try { await api.post('/api/cups', {}); } catch { ${caught} } }; return <div>{error && <p>{error}</p>}<button onClick={save}>Save cup</button></div>; }`;
  put('src/Cup.tsx', page("setError('Failed to save the cup.');")); let r = scan(); assert.deepEqual(r.findings.map((f) => f.says), []); assert.ok(!r.unsure.some((u) => u.where.some((w) => w.startsWith('src/Cup'))), JSON.stringify(r.unsure));
  put('src/Cup.tsx', page('')); r = scan(); assert.ok(r.findings.some((f) => /Save cup/.test(f.says)), JSON.stringify(r.unsure));
});

// An axios client whose interceptor does `fail` with every failure, and two pages that send through it: `caught` is what their own catch does.
const THROUGH = (fail, caught = '', more = '') => { const page = (name) => `import { toast } from 'sonner'; import { api } from './api';
export const ${name} = () => <button onClick={async () => { try { await api.post('/${name}', {}); toast.success('Saved the ${name}'); } catch (e) { ${caught} } }}>Save ${name}</button>;`;
  return { 'src/api.ts': `import axios from 'axios'; import { toast } from 'sonner'; export const api = axios.create({});\n${more}api.interceptors.response.use((r) => r, ${fail});\n`, 'src/Cup.tsx': page('Cup'), 'src/Mug.tsx': page('Mug') }; };
const WHY = '// a request that was called off must not look like a lost server\n'; const AXIOS = { react: '19', axios: '1', sonner: '2' };
const PASSED_ON = {
  'on its last line': `(error) => { ${WHY} return Promise.reject(error); }`,
  'as all it does': `(error) => /* the page that asked tells of it */ Promise.reject(error)`,
  'on each of its ways, as a new error': `(error) => { ${WHY} if (axios.isCancel(error)) return Promise.reject(new Error('off')); if (error.code === 'ECONNABORTED') return Promise.reject(new Error('too slow')); return Promise.reject(new Error(error.message || 'failed')); }`,
  'on each of its ways, async': `async (error) => { ${WHY} if (error.config.slow) return Promise.reject(new Error('too slow')); return Promise.reject(error); }`,
  'once it has signed in again after a 401': `async (error) => { ${WHY} const was = error.config; if (error.response?.status === 401 && !was.again) { was.again = true; try { await api.post('/refresh'); return api(was); } catch (e) { return Promise.reject(e); } } return Promise.reject(error); }`,
  'by a throw on one way': `(error) => { ${WHY} if (error.config.slow) throw new Error('too slow'); return Promise.reject(error); }`,
};
for (const [how, fail] of Object.entries(PASSED_ON)) test(`an axios interceptor that hands the failure on, ${how}: each page that says nothing is named, one that tells is not`, ({ app, scan }) => {
  const found = app(THROUGH(fail), AXIOS); const r = scan(); assert.deepEqual(found.map((f) => [f.file, f.kind]).sort(), [['src/Cup.tsx', 'quiet'], ['src/Mug.tsx', 'quiet']], JSON.stringify([found, r.aside].map((l) => l.map((f) => f.says)))); assert.deepEqual(r.aside, []);
  none(app(THROUGH(fail, "toast.error('That did not work');"), AXIOS)); assert.deepEqual(scan().aside, []);
});
test('an axios interceptor that asks again on a condition nobody can settle, and else hands the failure on: a doubt at each page that says nothing', ({ app, scan }) => {
  const fail = `(error) => { ${WHY} if (error.config.again) return api(error.config); return Promise.reject(error); }`; none(app(THROUGH(fail), AXIOS));
  const r = scan(); for (const f of ['src/Cup.tsx', 'src/Mug.tsx']) assert.ok(r.unsure.some((u) => u.where.some((w) => w.startsWith(f))), JSON.stringify(r.unsure));
  none(app(THROUGH(fail, "toast.error('That did not work');"), AXIOS));
});
test('an axios interceptor that tells and hands the failure on: nothing to say', ({ app, scan }) => {
  for (const tell of ["toast.error('That did not work');", "if (error.response?.status === 500) toast.error('The server broke'); else toast.error('No connection');"]) {
    none(app(THROUGH(`(error) => { ${WHY} ${tell} if (error.config.slow) return Promise.reject(new Error('too slow')); return Promise.reject(error); }`), AXIOS)); assert.deepEqual(scan().aside, [], tell);
  }
});
test('an axios interceptor that keeps the failure to itself, and says why: one line, set apart', ({ app, scan }) => {
  for (const end of ['', 'return null;', "if (error.config.slow) return null; return undefined;"]) {
    const files = THROUGH(`(error) => { ${WHY} ${end} }`, "toast.error('That did not work');"); for (const f of ['src/Cup.tsx', 'src/Mug.tsx']) files[f] = files[f].replace(/toast\.success\(.*?\);/, '');
    none(app(files, AXIOS)); assert.deepEqual(scan().aside.map((f) => f.file), ['src/api.ts'], end);
  }
});
test('two axios clients with one interceptor that hands the failure on: each page is judged by itself', ({ app }) => {
  const files = THROUGH('fail', '', `const fail = (error) => { ${WHY} if (error.config.slow) return Promise.reject(new Error('too slow')); return Promise.reject(error); };\nexport const other = axios.create({}); other.interceptors.response.use((r) => r, fail);\n`);
  files['src/Mug.tsx'] = files['src/Mug.tsx'].replace('{ api }', '{ other }').replace('api.post', 'other.post').replace('catch (e) {', "catch (e) { toast.error('That did not work');");
  assert.deepEqual(app(files, AXIOS).map((f) => [f.file, f.kind]), [['src/Cup.tsx', 'quiet']]);
});
// The page's own catch tells of the failure; the interceptor before it gives up on either side of a condition, with a part of the error or all of it.
const EITHER = { 'in two returns': '(error) => { if (error.response) { return Promise.reject(error.response.data); } return Promise.reject(error); }', 'in one': '(error) => (error.response ? Promise.reject(error.response.data) : Promise.reject(error))' };
const OWN = "import { toast as theirs } from 'sonner';\nexport const toast = Object.assign((text, o) => theirs(text, o), theirs, { success(text) { return theirs.success(text); } });";
const either = (fail, caught, toast) => { const files = THROUGH(fail, caught); return toast ? { ...Object.fromEntries(Object.entries(files).map(([f, t]) => [f, f === 'src/api.ts' ? t : t.replace("from 'sonner'", "from './toast'")])), 'src/toast.ts': toast } : files; };
for (const [whose, toast] of [["the app's own toast", OWN], ["a package's toast", '']]) test(`an interceptor that rejects on both sides of a condition does not hide the failure ${whose} tells`, ({ app, scan }) => {
  for (const [name, fail] of Object.entries(EITHER)) {
    assert.deepEqual(app(either(fail, "toast.error('Could not save it.');", toast), AXIOS).map((f) => f.says), [], name); assert.deepEqual(scan().aside, [], name); assert.equal(scan().read.followed, 2, name);
    const silent = app(either(fail, '', toast), AXIOS); assert.deepEqual(kinds(silent), ['quiet', 'quiet'], `${name}, and nobody tells`);
    for (const f of silent) assert.doesNotMatch(f.says, /still says it worked/, name);
  }
});
// One way out of the interceptor rejects and the other gives a made-up answer: the page's catch still hears of the failure on the first, so it decides.
test('an axios interceptor that hands on what the server refused and swallows the rest: what the page says in its catch counts', ({ app }) => {
  for (const [how, fail] of Object.entries({ 'in two returns': '(error) => { if (error.response) { return Promise.reject(error.response.data); } return { data: null }; }', 'in one': '(error) => (error.response ? Promise.reject(error.response.data) : { data: null })', 'the other way round': '(error) => (error.request ? { data: null } : Promise.reject(error))' })) {
    none(app(THROUGH(fail, "toast.error('That did not work');"), AXIOS));
    assert.deepEqual(kinds(app(THROUGH(fail), AXIOS)), ['quiet', 'quiet'], how);
  }
});
// The interceptor calls what another file puts in its hands: `kept` holds it in api.ts, `call` is what the interceptor does with it, `root` is what the app's root does.
const SET = 'let show = null; export const setShow = (f) => { show = f; };'; const SHOW = 'if (show) show(error.message);';
const LENT = (kept, call, root) => ({ ...THROUGH(`(error) => { ${WHY} ${call} return Promise.reject(error); }`, '', `${kept}\n`),
  'src/Root.tsx': `import React, { useEffect } from 'react'; import { toast } from 'sonner'; import * as api from './api'; import { Cup } from './Cup'; import { Mug } from './Mug';\nconst quiet = (m) => { console.error('request failed', m); };\nexport default function Root() { ${root} return <main><Cup /><Mug /></main>; }` });
const TOLD_THERE = {
  'through a setter': [SET, SHOW, 'useEffect(() => { api.setShow((m) => toast.error(m)); }, []);'],
  'through a setter, taken back when the root leaves': [SET, 'show?.(error.message);', 'useEffect(() => { api.setShow((m) => toast.error(m)); return () => api.setShow(null); }, []);'],
  'by a state of the root': [SET, SHOW, 'const [text, setText] = useState(null); useEffect(() => { api.setShow(setText); }, []); if (text) return <p>{text}</p>;'],
  'by a function of the root that sets a state': [SET, SHOW, 'const [text, setText] = useState(null); useEffect(() => { api.setShow((m) => setText(m)); }, []); if (text) return <p>{text}</p>;'],
  'as a thing with methods': ['let ui; export function setUi(x) { ui = x; }', 'ui?.fail(error.message);', 'const mine = useUi(); useEffect(() => { api.setUi(mine); }, []);'],
  'as a field of an object': ['export const bridge = { show: null };', 'if (bridge.show) bridge.show(error.message);', 'useEffect(() => { api.bridge.show = (m) => toast.error(m); }, []);'],
  'through a method that keeps it': ['export const bridge = { show: null, set(f) { this.show = f; } };', 'bridge.show?.(error.message);', 'useEffect(() => { api.bridge.set((m) => toast.error(m)); }, []);'],
  'in place of one that does nothing': ['let show = () => {}; export const setShow = (f) => { show = f; };', 'show(error.message);', 'useEffect(() => { api.setShow((m) => toast.error(m)); }, []);'],
  'under another name, by a setter taken out of its file': [SET, 'const tell = show; tell?.(error.message);', 'const { setShow } = api; useEffect(() => { setShow((m) => toast.error(m)); }, []);'],
  'as a field of a class': ['export class Bus { static show = null; }', 'Bus.show?.(error.message);', 'useEffect(() => { api.Bus.show = (m) => toast.error(m); }, []);'],
  'among functions in an object': ['let on = {}; export const setOn = (all) => { on = all; };', 'on.error?.(error.message);', 'useEffect(() => { api.setOn({ error: (m) => toast.error(m) }); }, []);'],
  'in a list made anew each time': ['let listeners = []; export const listen = (f) => { listeners = [...listeners, f]; };', 'for (const f of listeners) f(error.message);', 'useEffect(() => { api.listen((m) => toast.error(m)); }, []);'],
  'in a list of listeners': ['const listeners = []; export const listen = (f) => { listeners.push(f); };', 'listeners.forEach((f) => f(error.message));', 'useEffect(() => { api.listen((m) => toast.error(m)); }, []);'],
};
const doubted = (r) => ['src/Cup.tsx', 'src/Mug.tsx'].every((f) => r.unsure.some((u) => /passed on to code/.test(u.why) && u.where.some((w) => w.startsWith(f))));
for (const [how, [kept, call, root]] of Object.entries(TOLD_THERE)) test(`an axios interceptor that tells by what another file gave it, ${how}: a doubt at each page that says nothing`, ({ app, scan }) => {
  none(app(LENT(kept, call, root.replaceAll('useState(', 'React.useState(')), AXIOS)); const r = scan(); assert.ok(doubted(r), JSON.stringify(r.unsure)); assert.deepEqual(r.aside, []);
});
const NOT_THERE = {
  'nobody sets it': [SET, SHOW, ''],
  'only ever null': [SET, SHOW, 'useEffect(() => { api.setShow(null); }, []);'],
  'a function that only logs, written there': [SET, SHOW, "useEffect(() => { api.setShow((m) => console.error('request failed', m)); return () => api.setShow(null); }, []);"],
  'a function that only logs, by its name': [SET, SHOW, 'useEffect(() => { api.setShow(quiet); }, []);'],
  'a field with a function that only logs': ['export const bridge = { show: null };', 'if (bridge.show) bridge.show(error.message);', 'useEffect(() => { api.bridge.show = quiet; }, []);'],
  'one that only logs, in place of one that does nothing': ['let show = () => {}; export const setShow = (f) => { show = f; };', 'show(error.message);', 'useEffect(() => { api.setShow(quiet); }, []);'],
  'a list of functions that only log, some taken out again': ['let listeners = []; export const listen = (f) => { listeners.push(f); return () => { listeners = listeners.filter((x) => x !== f); }; };', 'listeners.forEach((f) => f(error.message));', 'useEffect(() => api.listen(quiet), []);'],
  'one it calls only when the sign-in has run out': ['let out = null; export const setOut = (f) => { out = f; };', 'if (error.response?.status === 401) out?.();', 'useEffect(() => { api.setOut(() => toast.error("Signed out")); }, []);'],
  'one it never calls': [`${SET} export const say = (m) => { if (show) show(m); };`, "console.error('request failed', error);", 'useEffect(() => { api.setShow((m) => toast.error(m)); }, []);'],
  'a token, which is no function': ['let token = null; export const setToken = (t) => { token = t; };', "if (token) console.error('request failed with a token');", "useEffect(() => { api.setToken(localStorage.getItem('token')); }, []);"],
};
for (const [how, [kept, call, root]] of Object.entries(NOT_THERE)) test(`an axios interceptor that tells nobody by what another file may give it, ${how}: each page that says nothing is named`, ({ app }) => {
  const found = app(LENT(kept, call, root), AXIOS); assert.deepEqual(found.map((f) => [f.file, f.kind]).sort(), [['src/Cup.tsx', 'quiet'], ['src/Mug.tsx', 'quiet']], JSON.stringify(found.map((f) => f.says)));
});
test('an async helper that may reject, run in the `catch` before the message, does not hide the message', ({ app }) => {
  const page = (then) => `import { toast } from 'sonner'; async function tidy(id) { if (!id) return Promise.reject(new Error('no draft')); return localStorage.removeItem(id); }
export const Cup = ({ draft }) => <button onClick={async () => { try { const r = await fetch('/api/cups', { method: 'POST' }); if (!r.ok) throw new Error('refused'); toast.success('Saved the cup'); } catch (e) { await tidy(draft); ${then} } }}>Save cup</button>;`;
  none(app({ 'src/Cup.tsx': page("toast.error('That did not work');") }, AXIOS)); only(app({ 'src/Cup.tsx': page('') }, AXIOS), 'quiet');
});
const MAY_REJECT = {
  'on a condition in its `.then`': "const lock = () => Promise.resolve(localStorage.getItem('draft')); const tidy = (id) => lock().then((k) => { if (k !== id) return Promise.reject(new Error('no draft')); return k; });",
  'on a condition in the `.then` of an async one': "const lock = async () => localStorage.getItem('draft'); async function tidy(id) { return lock().then((k) => (k === id ? k : Promise.reject(new Error('no draft')))); }",
  'on a condition, given the failure': "async function tidy(id, e) { if (!id) return Promise.reject(e); console.error(e); }",
};
for (const [how, helper] of Object.entries(MAY_REJECT)) test(`a helper that may reject ${how}, run in the \`catch\` before the message, does not hide the message`, ({ app }) => {
  const page = (then) => `import { toast } from 'sonner'; ${helper}
export const Cup = ({ draft }) => <button onClick={async () => { try { const r = await fetch('/api/cups', { method: 'POST' }); if (!r.ok) throw new Error('refused'); toast.success('Saved the cup'); } catch (e) { await tidy(draft, e); ${then} } }}>Save cup</button>;`;
  none(app({ 'src/Cup.tsx': page("toast.error('That did not work');") }, AXIOS)); only(app({ 'src/Cup.tsx': page('') }, AXIOS), 'quiet');
});
test('an axios interceptor that runs such a helper and then tells: nothing to say', ({ app }) => {
  none(app(THROUGH("async (error) => { await tidy(); toast.error('That did not work'); return Promise.reject(error); }", '', "const lock = async () => localStorage.getItem('draft'); const tidy = () => lock().then((k) => (k ? k : Promise.reject(new Error('no draft'))));\n"), AXIOS));
});
test('an answer an axios interceptor refuses in one case is a good one in a run where all is well', ({ app }) => {
  const files = THROUGH('(error) => Promise.reject(error)', "toast.error('That did not work');"); files['src/api.ts'] = files['src/api.ts'].replace('(r) => r,', "(r) => { if (r.data.code !== 0) return Promise.reject(new Error(r.data.message)); return r.data; },");
  none(app(files, AXIOS));
});

// A press that reads through a function of api.ts which hands the failure on. `press` is what its handler does; the page shows how long each took.
const TIMED = (press, api = "export const songsPer = () => api.get('/songs_per'); export const getBestSongs = () => api.get('/top/songs');") => ({
  'src/api.ts': `import axios from 'axios'; export const api = axios.create({});\napi.interceptors.response.use((r) => r, (error) => { if (error.response?.status === 401) window.location.pathname = '/login'; return Promise.reject(error); });\n${api}\n`,
  'src/Bench.tsx': `${HOOKS}import { songsPer, getBestSongs } from './api';\nexport function Bench() { const [took, setTook] = useState({}); const [rows, setRows] = useState([]); const [tab, setTab] = useState('all'); return <div>${press}<b>{tab}</b><p>{took.one === -1 ? <i>Loading...</i> : took.one ? took.one + ' ms' : null}</p><ul>{rows.map((r) => <li key={r.id}>{r.name}</li>)}</ul></div>; }` });
const RUN = (body, name = 'Run') => `<button onClick={async () => { ${body} }}>${name}</button>`; const WAIT = 'setTook((was) => ({ ...was, one: -1 }));'; const TOOK = 'setTook((was) => ({ ...was, one: 12 }));';
const KEEPS = (what, after = 'It runs after pressing “Run”.') => `If “${what}” cannot be loaded, the page keeps what it had, or stays empty, and nothing says so. ${after}`; const SILENT = (what, after = 'It runs after pressing “Run”.') => `If “${what}” cannot be loaded, nothing on the screen says so. ${after}`;
test('a read that fails and is caught by nobody: what the press set for the wait stays, so the page is not said to keep what it had, nor the function to go on', ({ app }) => {
  for (const [ask, what] of [['songsPer', 'songs_per'], ['getBestSongs', 'best songs']]) assert.equal(only(app(TIMED(RUN(`${WAIT} const { data } = await ${ask}(); setRows(data); ${TOOK}`)), AXIOS), 'quiet-read').says, SILENT(what));
});
test('the same read with nothing set for the wait, or with it put back: the page keeps what it had', ({ app }) => {
  for (const body of ['const { data } = await ASK(); setRows(data);', `${WAIT} try { const { data } = await ASK(); setRows(data); } finally { setTook({}); }`, "setTab('songs'); const { data } = await ASK(); setRows(data);"])
    for (const [ask, what] of [['songsPer', 'songs_per'], ['getBestSongs', 'best songs']]) assert.equal(only(app(TIMED(RUN(body.replace('ASK', ask))), AXIOS), 'quiet-read').says, KEEPS(what), body);
});
test('a function that catches the failure of a read itself goes on without it, and the sentence says so', ({ app }) => {
  const api = "export const getBestSongs = () => null; export const songsPer = async () => { let r = { data: [] }; try { r = await api.get('/songs_per'); } catch {} return r; };";
  assert.equal(only(app(TIMED(RUN('const { data } = await songsPer(); setRows(data);'), api), AXIOS), 'quiet-read').says, '“songs per” goes on without “songs_per” when it cannot be loaded, and nothing says that anything is missing. It runs after pressing “Run”.');
});
test('one read behind two presses, one of which leaves the page waiting: the sentence holds for both', ({ app }) => {
  const two = [RUN('const { data } = await getBestSongs(); setRows(data);'), RUN(`${WAIT} const { data } = await getBestSongs(); setRows(data); ${TOOK}`, 'Time it')];
  for (const press of [two, two.toReversed()]) assert.match(only(app(TIMED(press.join('\n')), AXIOS), 'quiet-read').says, /^If “best songs” cannot be loaded, nothing on the screen says so\. It runs after 2 different actions/);
});

// A read inside a Redux thunk that catches its own failure: Redux then takes the thunk for done, and gives what it hands back to the store where the answer would go.
const REFRESH = (swallow) => ({
  'src/api.ts': TIMED('')['src/api.ts'].replace(/export const songsPer.*\n/, "export const me = () => api.get('/me'); export const hide = (id) => api.post('/hide', { id });\n"),
  'src/store.ts': `import { createAsyncThunk, createReducer } from '@reduxjs/toolkit';\nimport { me, hide } from './api';\nexport const refresh = createAsyncThunk('user/refresh', async () => { try { const { data } = await me(); return data.user; } catch (e) { console.error(e); } ${swallow} });\nexport const hideOne = createAsyncThunk('user/hide', async (id, api) => { try { await hide(id); await api.dispatch(refresh()); } catch (e) { alert('Could not hide it'); } });\nexport default createReducer({ user: null }, (builder) => { builder.addCase(refresh.fulfilled, (state, { payload }) => { state.user = payload; }); });`,
  'src/Hide.tsx': `import { useDispatch } from 'react-redux';\nimport { hideOne } from './store';\nexport function Hide() { const dispatch = useDispatch(); return <button onClick={() => dispatch(hideOne(1))}>Hide</button>; }` });
test('a thunk that catches the failure of a read and hands the store something else: the page is not said to keep what it had', ({ app }) => {
  for (const back of ['return null;', 'return { name: "" };']) assert.equal(only(app(REFRESH(back), { ...REDUX, ...AXIOS }), 'quiet-read').says, 'Pressing “Hide” can go well while loading “me” fails, and nothing on the screen says so.', back);
  assert.equal(only(app(REFRESH(''), { ...REDUX, ...AXIOS }), 'quiet-read').says, 'Pressing “Hide” can go well while loading “me” fails, and nothing on the screen says so.'); // `state.user = undefined`
  const thrown = REFRESH(''); thrown['src/store.ts'] = thrown['src/store.ts'].replace('console.error(e); }', 'console.error(e); throw e; }');
  assert.equal(only(app(thrown, { ...REDUX, ...AXIOS }), 'quiet-read').says, 'If “me” cannot be loaded, the page keeps what it had, or stays empty, and nothing says so. It runs after pressing “Hide”.');
});
// A page that tells through a class another file gives the app's toaster.
const LENT_TOAST = (given) => ({
  'src/toast.ts': "let inst = null; export class ToastManager { static setInstance(i) { inst = i; } static error(m) { if (inst) { inst.error(m); } else { console.warn('not ready'); } } }",
  'src/Login.tsx': "import axios from 'axios'; import { ToastManager } from './toast';\nexport const Login = () => <button onClick={async () => { try { await axios.post('/api/login'); } catch (e) { ToastManager.error(e.message); } }}>Sign in</button>;",
  'src/Root.tsx': `import { useEffect, useState } from 'react'; import { ToastManager } from './toast'; import { Login } from './Login';\nexport default function Root() { const [m, setM] = useState(null); useEffect(() => { ${given} }, []); return <main>{m && <p role="alert">{m}</p>}<Login /></main>; }` });
test('a page that drops the failure and then says it worked, through what another file is to set, stays a finding', ({ app }) => {
  const files = LENT_TOAST('ToastManager.setInstance({ error: (t) => setM(t), success: (t) => setM(t) });');
  files['src/toast.ts'] = files['src/toast.ts'].replace('static error', 'static success(m) { if (inst) inst.success(m); } static error');
  files['src/Login.tsx'] = files['src/Login.tsx'].replace('ToastManager.error(e.message); }', "console.error(e); } ToastManager.success('Welcome');");
  assert.equal(app(files, AXIOS).filter((f) => f.kind === 'quiet' || f.kind === 'done').length, 1);
});
test('a page that tells the failure through what another file is to set is a doubt; where nobody sets it, a finding', ({ app }) => {
  assert.deepEqual(app(LENT_TOAST('ToastManager.setInstance({ error: (t) => setM(t) });'), AXIOS), []);
  assert.match(only(app(LENT_TOAST('setM(null);'), AXIOS), 'quiet').says, /^Pressing “Sign in”: if the request fails, nothing on the screen says so/);
});
test('a state the answer would go to, emptied when the read fails: the page is not said to keep what it had', ({ app }) => {
  const api = "export const songsPer = () => api.post('/songs_per'); export const getBestSongs = () => api.get('/top/songs');"; const save = "try { await songsPer(); } catch { alert('Could not count them'); return; }";
  const after = (then) => only(app(TIMED(RUN(`${save} try { const { data } = await getBestSongs(); setRows(data); } catch { ${then} }`, 'Refresh'), api), AXIOS), 'quiet-read').says; const start = 'Pressing “Refresh” can go well while loading “songs” fails';
  assert.equal(after('setRows([]);'), `${start}, and nothing on the screen says so.`); assert.equal(after(''), `${start}: the page keeps what it had and nothing says so.`);
  assert.equal(only(app(TIMED(RUN('setRows([]); const { data } = await getBestSongs(); setRows(data);')), AXIOS), 'quiet-read').says, SILENT('best songs')); // emptied before it was asked for
});
// A function of its own file that sends one request, and what it does when that fails.
const LEAVE = (body) => ({ 'src/leave.ts': `export const leaveRoom = async (room) => { ${body} };`, 'src/Room.tsx': "import { leaveRoom } from './leave';\nexport function Room({ room }) { return <button onClick={() => leaveRoom(room)}>Leave</button>; }" });
const UNSUBSCRIBE = "await fetch('/api/members/me', { method: 'DELETE' })"; const GOES_ON = '“leave room” goes on when a request it sends fails, and nothing on the screen says so. It runs after pressing “Leave”.'; const AS_IF = '“leave room” can fail without a word: the person goes on as if it had worked. It runs after pressing “Leave”.';
test('a function that catches the failure of a write and does the rest all the same is not said to have failed', ({ app }) => {
  for (const body of [`${UNSUBSCRIBE}.catch(() => undefined); await room.close();`, `try { ${UNSUBSCRIBE}; } catch {} await room.close();`, `if (room.open) { try { ${UNSUBSCRIBE}; } catch (e) { console.error(e); } } return room.close();`]) assert.equal(only(app(LEAVE(body)), 'quiet').says, GOES_ON, body);
});
test('a function with nothing left to do after the write, or that stops there, fails without a word', ({ app }) => {
  for (const body of [`${UNSUBSCRIBE}.catch(() => undefined);`, `await room.close(); ${UNSUBSCRIBE}.catch(() => undefined);`, `try { ${UNSUBSCRIBE}; } catch { return; } await room.close();`, `if (room.open) { ${UNSUBSCRIBE}.catch(() => undefined); } else { await room.close(); }`, `${UNSUBSCRIBE}.catch(() => undefined); const later = async () => { await room.close(); };`]) assert.equal(only(app(LEAVE(body)), 'quiet').says, AS_IF, body);
});

test('“Saved” is true when the write went well and only the reading after it did not', ({ app }) => {
  const page = (first) => `import { toast } from 'sonner';
export const Cup = () => <button onClick={async () => { ${first} await fetch('/api/cups').catch(() => {}); toast.success('Saved the cup'); }}>Save cup</button>;`; const deps = { react: '19', sonner: '2' };
  const save = "try { const r = await fetch('/api/cup', { method: 'PUT' }); if (!r.ok) throw new Error('no'); } catch { toast.error('Could not save the cup.'); return; }";
  assert.deepEqual(app(page(save), deps).filter((f) => f.kind === 'done').map((f) => f.says), []);
  assert.equal(app(page(''), deps).filter((f) => f.kind === 'done').length, 1);
});
test('a dialog of SweetAlert, and an action that shows a message, tell the person', ({ app, scan }) => {
  const page = (head, caught) => `${head}
export function Cup() { const dispatch = useDispatch(); return <button onClick={async () => { try { const r = await fetch('/api/cup', { method: 'DELETE' }); if (!r.ok) throw new Error('no'); } catch (e) { ${caught} } }}>Delete cup</button>; }`; const deps = { react: '19', 'react-redux': '9', '@reduxjs/toolkit': '2', sweetalert2: '11' };
  const swal = "import { useDispatch } from 'react-redux'; import Swal from 'sweetalert2'; const Ask = Swal.mixin({ customClass: { popup: 'cup' } });"; const redux = "import { useDispatch } from 'react-redux'; import { createAction } from '@reduxjs/toolkit'; const say = createAction('@message/create'); const note = createAction('cups/failed');";
  for (const [head, caught] of [[swal, "Swal.fire({ title: 'Error', text: 'Could not delete the cup.' });"], [swal, "Ask.fire({ title: 'Error', text: 'Could not delete the cup.' });"], [redux, "dispatch(say({ level: 'error', message: 'Could not delete the cup.' }));"], [redux, "dispatch({ type: 'ADD_NOTIFICATION', payload: 'Could not delete the cup.' });"]]) {
    app(page(head, caught), deps); assert.deepEqual(made(scan()), { asks: 1, followed: 1, faults: [], unsure: [] }, caught);
  }
  app(page(redux, 'dispatch(note(e));'), deps); assert.equal(scan().unsure.length, 1); // what the store makes of any other action is not followed
  only(app(page(swal, 'console.error(e);'), deps), 'quiet');
});
test('a client that was handed to the component, waited for in a try: told is told, silent is a doubt since whoever made it may tell, and what is of this page asks nobody', ({ put, run, scan }) => {
  put('package.json', { dependencies: { react: '19', sonner: '2' } });
  const page = (call, caught, given = '{ client, form, onSave, save }') => `import { toast } from 'sonner'; import { useCallback } from 'react'; import { useClient } from 'some-search-kit';
export function Tasks(${given}) { const cancel = useCallback(async (id) => { try { ${call}; toast.success('Cancelled'); } catch (e) { ${caught} } }, []); return <button onClick={() => cancel(1)}>Cancel task</button>; }`;
  put('src/Tasks.tsx', page('await client.cancelTasks({ ids: [id] })', "toast.error('Could not cancel.')")); let r = scan(); assert.deepEqual([r.findings.length, r.read.asks, r.read.followed], [0, 1, 1], JSON.stringify(r));
  put('src/Tasks.tsx', page('await client.cancelTasks({ ids: [id] })', 'console.warn(e)')); r = scan(); assert.deepEqual([r.findings.length, r.read.asks, r.unsure.length], [0, 1, 1], JSON.stringify(r));
  put('src/Tasks.tsx', page('await kit.searchApi.update({ id })', 'console.warn(e)', '{ kit }')); r = scan(); assert.deepEqual([r.findings.length, r.unsure.length], [0, 1]);
  put('src/Tasks.tsx', page('await client.cancelQueries()', 'console.warn(e)')); assert.equal(JSON.parse(run('--json').stdout).read.asks, 0);
  for (const [call, given] of [['await form.submit()'], ['await onSave(id)'], ['await save(id)'], ['await props.save(id)', 'props'], ['await form.fields.update(id)'], ['await chat.sendMessage(id)', '{ chat }']]) { put('src/Tasks.tsx', page(call, 'console.warn(e)', given)); assert.deepEqual(JSON.parse(run('--json').stdout).findings.map((f) => f.says), [], call); }
});

test('what a screen loads once somebody is signed in is followed, though the store starts with nobody', ({ put, scan }) => {
  put('package.json', { dependencies: { react: '19', zustand: '5' } });
  put('src/auth.ts', "import { create } from 'zustand'; export const useAuth = create((set) => ({ status: 'loading', user: null, signIn: (user) => set({ status: 'in', user }) }));");
  const page = (caught) => `import { useEffect, useState } from 'react'; import { useAuth } from './auth';
export default function Orders() { const signedIn = useAuth((s) => s.status === 'in'); const [list, setList] = useState([]); const [busy, setBusy] = useState(true); const [error, setError] = useState(false);
  useEffect(() => { let on = true; if (!signedIn) { setBusy(false); return; } setBusy(true); setError(false);
    fetch('/api/orders').then((r) => { if (!r.ok) throw new Error('no'); return r.json(); }).then((d) => { if (on) setList(d); }).catch(() => { if (on) { ${caught} } }).finally(() => { if (on) setBusy(false); });
    return () => { on = false; }; }, [signedIn]);
  return signedIn && busy ? <p>Loading</p> : error ? <p>Could not load your orders. Try again.</p> : list.length === 0 ? <p>No orders yet</p> : <ul>{list.map((o) => <li key={o.id}>{o.name}</li>)}</ul>; }`;
  put('src/Orders.tsx', page('setError(true);')); let r = scan(); assert.deepEqual(r.findings.map((f) => f.says), []); assert.equal(r.read.followed, 1);
  put('src/Orders.tsx', page('')); r = scan(); assert.ok(r.findings.some((f) => /No orders yet/.test(f.says)), JSON.stringify(r.unsure));
});

test('one fault in many places is told once, with the place of each; what cannot be undone stands on its own', ({ dir, put, run, scan }) => {
  put('package.json', { dependencies: { react: '19' } }); put('src/api.ts', "export const send = async (path) => { const r = await fetch(path, { method: 'POST' }); if (!r.ok) throw new Error('no'); };");
  const button = (name) => `import { send } from './api';\nexport const ${name} = () =>\n  <button onClick={async () => { try { await send('/api/${name}'); } catch {} }}>${name}</button>;`;
  const names = ['Archive', 'Copy', 'Follow', 'Invite', 'Move', 'Pin', 'Rename', 'Share', 'Star', 'Watch', 'Delete']; for (const n of names) put(`src/${n}.tsx`, button(n));
  const r = scan(); const quiet = r.findings.filter((f) => f.kind === 'quiet' || f.kind === 'blank'); assert.equal(quiet.length, names.length); assert.ok(quiet.every((f) => /^src\/[A-Z]\w+\.tsx:3$/.test(f.usedAt)), JSON.stringify(r.findings.map((f) => [f.kind, f.says, f.usedAt])));
  const text = run().stdout; assert.match(text, /^1\. Pressing “Delete”/m); assert.match(text, /^2\. Pressing “\w+”[\s\S]*The same in 9 more places:\n( {5}“\w+”: src\/\w+\.tsx:3\n){8} {5}and 1 more: use --json or --html\./m);
  run('--html', path.join(dir, 'out.html')); const html = fs.readFileSync(path.join(dir, 'out.html'), 'utf8'); for (const n of names) assert.match(html, new RegExp(`src/${n}\\.tsx:3`)); assert.match(html, /The same in 9 more places/);
});

test('what a shared button hides is named by the code that uses it; two things that cannot be undone are two', ({ put, run, scan }) => {
  put('package.json', { dependencies: { react: '19' } }); put('src/ui/button.tsx', 'export const Button = (props) =>\n  <button {...props} />;');
  for (const n of ['Alpha', 'Beta']) put(`src/${n}.tsx`, `import { Button } from './ui/button';\nexport const ${n} = () => {\n  const go = async () => {\n    try {\n      const r = await fetch('/api/${n}', { method: 'POST' }); if (!r.ok) throw new Error('no'); } catch { alert('no'); } };\n  return <Button onClick={go}>Create ${n}</Button>; };`);
  const twice = scan().findings.filter((f) => f.kind === 'twice'); assert.deepEqual(twice.map((f) => f.usedAt).sort(), ['src/Alpha.tsx:5', 'src/Beta.tsx:5']); assert.match(run().stdout, /Used at src\/(?:Alpha|Beta)\.tsx:5/);
  put('src/useGamma.ts', "export const useGamma = () => ({ run: async () => {\n  try { const r = await fetch('/api/gamma', { method: 'PUT' }); if (!r.ok) throw new Error('no'); }\n  catch {} } });"); put('src/Gamma.tsx', "import { Button } from './ui/button'; import { useGamma } from './useGamma'; export const Gamma = () => { const { run } = useGamma(); return <Button onClick={run}>Rename gamma</Button>; };");
  const gamma = scan().findings.find((f) => /Rename gamma/.test(f.says)); assert.match(gamma.file, /useGamma/); assert.equal(gamma.usedAt, 'src/Gamma.tsx:1');
  put('src/ui/confirm.tsx', 'export const Confirm = ({ onConfirm, children }) => <button onClick={() => { onConfirm(); }}>{children}</button>;\nexport const Ask = (props) => { const { onYes } = props; return <Confirm onConfirm={() => onYes()}>{props.children}</Confirm>; };');
  for (const [n, tag, on] of [['Delta', 'Confirm', 'onConfirm'], ['Zeta', 'Ask', 'onYes']]) { put(`src/use${n}.ts`, `export const use${n} = () => ({ run: async () => {\n  try { const r = await fetch('/api/${n}', { method: 'PUT' }); if (!r.ok) throw new Error('no'); }\n  catch {} } });`); put(`src/${n}.tsx`, `import { ${tag} } from './ui/confirm'; import { use${n} } from './use${n}';\nexport const ${n} = () => { const { run } = use${n}();\n  return <${tag} ${on}={run}>Rename ${n}</${tag}>; };`); }
  const wrapped = scan().findings; for (const n of ['Delta', 'Zeta']) assert.equal(wrapped.find((f) => f.says.includes(`Rename ${n}`))?.usedAt, `src/${n}.tsx:3`, JSON.stringify(wrapped.map((f) => [f.says, f.file, f.usedAt])));
  for (const n of ['Account', 'Order']) put(`src/Delete${n}.tsx`, `export const Delete${n} = () => <button onClick={async () => { try { await fetch('/api/${n}', { method: 'DELETE' }); } catch {} }}>Delete ${n}</button>;`);
  const text = run().stdout; for (const n of ['Account', 'Order']) assert.match(text, new RegExp(`^\\d+\\. Pressing “Delete ${n}”`, 'm'));
});
test('a fault behind the buttons of a shared kit names the code that uses them, and a file with the older decorators is read', ({ put, scan }) => {
  put('package.json', { dependencies: { react: '19' } }); put('src/api.ts', "export const drop = async (id) => { const r = await fetch(`/api/cups/${id}`, { method: 'DELETE' }); if (!r.ok) throw new Error('no'); };");
  put('src/ui/button.tsx', 'export const Button = ({ onPress, children }) => <button onClick={() => onPress()}>{children}</button>;');
  put('src/Cup.tsx', "import { drop } from './api'; import { Button } from './ui/button';\nexport const Cup = () =>\n  <Button onPress={async () => {\n    try { await drop(1); } catch {} }}>Delete cup</Button>;");
  put('api/cups.controller.ts', "@Controller('cups') export class Cups { constructor(@Inject(Db) private db: Db) {} @Get() list(@Query() q: string) { return this.db.all(q); } }");
  const r = scan(); assert.deepEqual(r.read.unread, []); const f = r.findings.find((x) => /Delete cup/.test(x.says)); assert.equal(f.usedAt, 'src/Cup.tsx:4', JSON.stringify(r.findings)); assert.match(f.by, /^src\/ui\/button\.tsx/);
  put('src/list.ts', "export const cups = () => fetch('/api/cups').then((r) => r.json());"); put('src/Shelf.tsx', "import { useEffect, useState } from 'react'; import { cups } from './list';\nexport const Shelf = () => { const [all, setAll] = useState(null);\n  useEffect(() => { cups().then(setAll).catch(() => {}); }, []);\n  return all ? <ul>{all.map((c) => <li key={c.id}>{c.name}</li>)}</ul> : <p>Loading cups</p>; };");
  const g = scan().findings.find((x) => /Loading cups/.test(x.says)); assert.match(g.usedAt, /^src\/Shelf\.tsx:/, JSON.stringify(g));
});

test('an app it does not understand is said to be so, and the exit is not zero', ({ dir, put, run }) => {
  const says = (re) => { const r = run(); assert.equal(r.status, 1, r.stdout); assert.match(r.stdout, re); assert.doesNotMatch(r.stdout, /None of/); };
  says(/No JavaScript or TypeScript was read/);
  put('src/App.vue', '<template><p>hi</p></template>'); put('src/B.vue', '<template/>'); put('src/main.js', "fetch('/api/x');");
  says(/Vue/);
  fs.rmSync(path.join(dir, 'src'), { recursive: true });
  put('package.json', { dependencies: { react: '19' } }); put('src/App.jsx', 'export const App = () => <p>hi</p>;');
  says(/No request to a server was found/);
});

test('a place it cannot follow is counted, never passed', ({ put, scan }) => {
  put('package.json', { dependencies: { react: '19' } });
  put('src/App.tsx', "import { hidden } from './hidden';\nexport const App = () => <button onClick={() => fetch('/api/x').catch(() => alert('no'))}>x{hidden.name}</button>;");
  put('src/hidden.ts', "export const hidden = { name: 'x' };\nexport function never() { return fetch('/api/never'); }");
  assert.deepEqual(scan().unsure.map((u) => [u.why, u.where]), [['a request the scan did not follow from a screen to its failure', ['src/hidden.ts:2']]]);
});

// A reply checked for being a plain object before it is read. A good reply was always taken for a list, so the check
// threw it away, a run that worked ended where a lost connection does, and a form that tells was called silent.
const TEAPOT = (check, lost = 'if (state === "lost") return <p role="status">We could not tell whether the tea was poured.</p>;') => ({
  'lib/tea.ts': `export async function pour() {
  let res: Response;
  try { res = await fetch("/api/tea", { method: "POST" }); } catch { return { kind: "lost" }; }
  const body: any = await res.json().catch(() => null);
  const b = ${check};
  if (res.ok && b.result === "poured") return { kind: "poured" };
  return { kind: "lost" };
}
`,
  'app/page.tsx': `"use client";
import { useState } from "react";
import { pour } from "../lib/tea";
export default function Page() {
  const [state, setState] = useState("idle");
  async function onSubmit(e: any) { e.preventDefault(); setState("busy"); const out = await pour(); setState(out.kind); }
  ${lost}
  if (state === "poured") return <p role="status">Tea is ready.</p>;
  return <form onSubmit={onSubmit}><input name="cup" /><button type="submit" disabled={state === "busy"}>Pour tea</button></form>;
}
`,
});
const PLAIN_OBJECT = ['typeof body === "object" && body !== null && !Array.isArray(body) ? body : {}', '!Array.isArray(body) ? body : {}', 'Array.isArray(body) ? {} : body', 'body && !Array.isArray(body) ? body : {}'];
for (const check of PLAIN_OBJECT) {
  test(`a reply checked for being a plain object, told on screen: ${check}`, ({ app, scan }) => {
    app(TEAPOT(check), { react: '19', next: '15' }); assert.deepEqual(made(scan()), { asks: 1, followed: 1, faults: [], unsure: [] });
  });
  test(`the same reply, with nothing drawn when it is lost: ${check}`, ({ app }) => {
    only(app(TEAPOT(check, ''), { react: '19', next: '15' }), 'quiet');
  });
}
// The same, with the outcome kept whole: an object or a list in state, not one word.
const CUPS = ({ check = '!Array.isArray(d)', bad = '{ kind: "bad", rows: [], error: "Could not brew the cups" }', init = 'null', put = 'setV(out);', drawn }) => `import { useState } from 'react';
async function load() {
  try {
    const r = await fetch('/api/cups', { method: 'POST' }); if (!r.ok) return ${bad};
    const d = await r.json(); if (${check}) return ${bad};
    return { kind: 'ok', rows: d, error: '' };
  } catch { return ${bad}; }
}
export function Cups() {
  const [v, setV] = useState(${init});
  async function go() { const out = await load(); ${put} }
  return <div>${drawn}<button onClick={go}>Brew</button></div>;
}`;
const WHOLE = {
  'an object, its kind': { drawn: '{v?.kind === "bad" && <p role="alert">Could not brew the cups</p>}' },
  'an object, its words': { init: '{ kind: "idle", rows: [], error: "" }', drawn: '{v.error && <p role="alert">{v.error}</p>}' },
  'an object or null': { put: 'setV(out.kind === "bad" ? { text: "Could not brew the cups" } : null);', drawn: '{v && <p role="alert">{v.text}</p>}' },
  'a list of messages': { init: '[]', put: 'setV(out.kind === "bad" ? ["Could not brew the cups"] : []);', drawn: '<ul>{v.map((x) => <li key={x}>{x}</li>)}</ul>' },
};
for (const [name, o] of Object.entries(WHOLE)) for (const check of ['!Array.isArray(d)', 'd.verdict !== "hot"']) {
  test(`a failure kept in state as ${name}, told on screen (${check})`, ({ app, scan }) => { app(CUPS({ ...o, check }), { react: '19' }); assert.deepEqual(made(scan()), { asks: 1, followed: 1, faults: [], unsure: [] }); });
}
for (const [name, o] of Object.entries(WHOLE)) {
  test(`a failure kept in state as ${name}, which the screen draws no word of`, ({ app }) => { only(app(CUPS({ ...o, drawn: '<p>{v ? "" : ""}Cups</p>' }), { react: '19' }), 'quiet'); });
}
test('a list taken only when it is one: a failed read that says there is nothing is still found', ({ app }) => {
  only(app(`import { useEffect, useState } from 'react';
export function Cups() {
  const [cups, setCups] = useState([]);
  useEffect(() => { fetch('/api/cups').then((r) => r.json()).then((d) => setCups(Array.isArray(d) ? d : [])).catch(() => setCups([])); }, []);
  return cups.length ? <ul>{cups.map((c) => <li key={c.id}>{c.name}</li>)}</ul> : <p>No cups yet</p>;
}`, { react: '19' }), 'none');
});

// Ways of asking a server that real apps use and the scan once stopped at. Each app is told of nothing (a fault), then
// of the failure (none): `lost` is what the code does with it.
const ASKS = {
  'a form of formik (useFormik)': { deps: { formik: '2' }, files: (lost) => ({ 'src/Cup.tsx': `import { useFormik } from 'formik'; import { toast } from 'sonner';
export function Cup() {
  const form = useFormik({ initialValues: { name: '' }, onSubmit: async (values) => { try { const r = await fetch('/api/cup', { method: 'PUT', body: JSON.stringify(values) }); if (!r.ok) throw new Error('no'); } catch (e) { ${lost} } } });
  return <form onSubmit={form.handleSubmit}><input name="name" value={form.values.name} onChange={form.handleChange} /><button type="submit">Save cup</button></form>;
}` }) },
  'a client of nice-grpc-web': { deps: { 'nice-grpc-web': '3' }, files: (lost) => ({ 'src/rpc.ts': `import { createChannel, createClientFactory, FetchTransport } from 'nice-grpc-web';
import { CupServiceDefinition } from './types/cup';
export const cupClient = createClientFactory().use(log).create(CupServiceDefinition, createChannel('/', FetchTransport()));`, 'src/Cup.tsx': `import { toast } from 'sonner'; import { cupClient } from './rpc';
export function Cup() { return <button onClick={async () => { try { await cupClient.deleteCup({ id: 1 }); } catch (e) { ${lost} } }}>Delete cup</button>; }` }) },
  'a client of connect': { deps: { '@connectrpc/connect': '2' }, files: (lost) => ({ 'src/Cup.tsx': `import { toast } from 'sonner'; import { createClient } from '@connectrpc/connect'; import { createConnectTransport } from '@connectrpc/connect-web'; import { CupService } from './gen/cup_pb';
const cups = createClient(CupService, createConnectTransport({ baseUrl: '/' }));
export function Cup() { return <button onClick={async () => { try { await cups.deleteCup({ id: 1 }); } catch (e) { ${lost} } }}>Delete cup</button>; }` }) },
  'better-auth, by the error it gives back': { deps: { 'better-auth': '1' }, files: (lost) => ({ 'src/Cup.tsx': `import { toast } from 'sonner'; import { createAuthClient } from 'better-auth/react';
const auth = createAuthClient({ baseURL: '/' });
export function Cup() { return <button onClick={async () => { try { const { error } = await auth.changePassword({ newPassword: 'x' }); if (error) throw error; } catch (e) { ${lost} } }}>Change it</button>; }` }) },
  'a package it does not know, in a try with a catch': { deps: { teapot: '1' }, files: (lost) => ({ 'src/Cup.tsx': `import { toast } from 'sonner'; import { Teapot } from 'teapot';
const pot = new Teapot({ host: '/' });
export function Cup() { return <button onClick={async () => { try { await pot.cups.deleteAll(); } catch (e) { ${lost} } }}>Empty it</button>; }` }) },
  'a client of axios that a package has wrapped': { deps: { axios: '1', 'axios-cache-interceptor': '1' }, files: (lost) => ({ 'src/Cup.tsx': `import { toast } from 'sonner'; import axios from 'axios'; import { setupCache } from 'axios-cache-interceptor';
const api = setupCache(axios.create({ baseURL: '/' }), { ttl: 5 });
export function Cup() { return <button onClick={async () => { try { await api.delete('/cup/1'); } catch (e) { ${lost} } }}>Delete cup</button>; }` }) },
  'a class that makes its one instance on first use': { files: (lost) => ({ 'src/api.ts': `class Cups { constructor(private url: string) {} remove(id: number) { return fetch(this.url + '/cup/' + id, { method: 'DELETE' }); } }
export default class Api {
  private static instance: Api | null; private _cups: Cups; get cups(): Cups { return this._cups; }
  static getInstance(): Api { if (!Api.instance) { Api.instance = new Api(); Api.instance._cups = new Cups('/api'); } return Api.instance; }
}`, 'src/Cup.tsx': `import { toast } from 'sonner'; import Api from './api';
export function Cup() { return <button onClick={async () => { try { const r = await Api.getInstance().cups.remove(1); if (!r.ok) throw new Error('no'); } catch (e) { ${lost} } }}>Delete cup</button>; }` }) },
};
for (const [name, { deps, files }] of Object.entries(ASKS)) {
  test(`${name}: a failure told to nobody, and told`, ({ app, scan }) => {
    only(app(files('console.error(e);'), { react: '19', sonner: '2', ...deps }), 'quiet'); assert.deepEqual([scan().read.asks, scan().read.followed], [1, 1]);
    app(files("toast.error('Could not do that. Try again.');"), { react: '19', sonner: '2', ...deps }); assert.deepEqual(made(scan()), { asks: 1, followed: 1, faults: [], unsure: [] });
  });
}
test('better-auth, by the function given with the call: only a lost connection is left untold', ({ app, scan }) => {
  const page = (then) => `import { toast } from 'sonner'; import { createAuthClient } from 'better-auth/react';
export const { signIn } = createAuthClient();
export function Cup() { return <button onClick={async () => { await signIn.email({ email: 'a', password: 'b' }, { onSuccess: () => toast.success('Hello'), ${then} }); }}>Sign in</button>; }`;
  const says = (then) => only(app(page(then), { react: '19', sonner: '2', 'better-auth': '1' }), 'quiet').says;
  assert.match(says("onError: (c) => { toast.error(c.error.message); }"), /connection/); assert.doesNotMatch(says(''), /connection/);
  app(page("onError: (c) => { toast.error(c.error.message); }").replace('onClick={async () => { await', "onClick={async () => { try { await").replace("}); }}>", "}); } catch { toast.error('Could not reach the server.'); } }}>"), { react: '19', sonner: '2', 'better-auth': '1' }); assert.deepEqual(made(scan()).faults, []);
});
test('an object filled under names nobody knows is not empty: what is sent only when it has something is followed', ({ app }) => {
  assert.match(only(app(`import { useState } from 'react';
export function Settings({ was }) { const [now, setNow] = useState({});
  return <><input onChange={(e) => setNow({ ...now, [e.target.name]: e.target.value })} /><button onClick={async () => { try { const changed = {}; for (const key of Object.keys(now)) if (now[key] !== was[key]) changed[key] = now[key]; if (Object.keys(changed).length > 0) { const r = await fetch('/api/settings', { method: 'PUT', body: JSON.stringify(changed) }); if (!r.ok) throw new Error('no'); } } catch (e) { console.error(e); } }}>Save</button></>; }`, { react: '19' }), 'quiet').says, /Save/);
});
test('a refusal looked for in the body, in a form of formik: the fault speaks of the connection only', ({ app }) => {
  const f = app(`import { useFormik } from 'formik'; import { toast } from 'sonner';
export function Keys({ onNew }) {
  const form = useFormik({ initialValues: { name: '' }, onSubmit: async (values) => { const r = await fetch('/api/keys', { method: 'POST', body: JSON.stringify(values) }); const { data, error } = await r.json(); if (error) { toast.error(error.message); return; } if (data.key) { onNew(data.key); toast.success('Made'); } } });
  return <form onSubmit={form.handleSubmit}><input name="name" value={form.values.name} onChange={form.handleChange} /><button type="submit">Save key</button></form>;
}`, { react: '19', sonner: '2', formik: '2' }).find((x) => x.kind === 'quiet');
  assert.match(f.says, /if the connection fails, nothing on the screen says so/);
});
test('signIn of next-auth leaves the page, unless it is told not to; then what it gives back has to be looked at', ({ app, scan }) => {
  const page = (then) => `import { signIn } from 'next-auth/react'; import { toast } from 'sonner';
export function Door() { return <button onClick={async () => { ${then} }}>Sign in</button>; }`; const deps = { react: '19', sonner: '2', 'next-auth': '4' };
  assert.deepEqual(kinds(app(page("await signIn('github');"), deps)), []);
  assert.deepEqual(kinds(app(page("setBusy(true); await signIn('github');").replace('export function Door() {', 'export function Door() { const [busy, setBusy] = useState(false);').replace('<button', '<button disabled={busy}').replace('import { toast', "import { useState } from 'react'; import { toast"), deps)), []); // the page is left, busy or not
  only(app(page("await signIn('credentials', { redirect: false });"), deps), 'quiet');
  app(page("const r = await signIn('credentials', { redirect: false }); if (r?.error) toast.error('Wrong password.');"), deps); assert.deepEqual(made(scan()).faults, []);
  app(page("const r = await signIn('credentials', { redirect: false }); if (r && !r.ok) toast.error('Wrong password.');"), deps); assert.deepEqual(made(scan()).faults, []);
});
const TRIED = (head, call, name = 'Send') => `import { useState } from 'react'; ${head}
export function Cup() { HOOK const [text, setText] = useState(''); return <button onClick={async () => { try { await ${call}; } catch (e) { console.error(e); } }}>${name}</button>; }`;
test('a function that a hook of a package gives back keeps its failure in that hook: a doubt, never a fault', ({ app, scan }) => {
  for (const [spec, hook, take, call] of [['@vendor/talk', 'useTalk', '{ sendMessage }', 'sendMessage({ text })'], ['wagmi', 'useSendTransaction', '{ sendTransactionAsync }', 'sendTransactionAsync({ to: text })'], ['wagmi', 'useSendTransaction', 'tx', 'tx.sendTransactionAsync({ to: text })']]) {
    none(app(TRIED(`import { ${hook} } from '${spec}';`, call).replace('HOOK', `const ${take} = ${hook}();`), { react: '19', [spec]: '2' })); const { unsure, read } = scan(); assert.deepEqual([unsure.length, read.asks, read.followed], [1, 1, 0], `${spec} ${take}: ${JSON.stringify(unsure)}`);
  }
});
test('a mutation handed down through a context with one provider is judged where it is pressed', ({ app, scan }) => {
  const page = ({ own = '', view = '', beside = '', more = '' } = {}) => app({ 'src/ctx.ts': "import { createContext, useContext } from 'react'; const Ctx = createContext(null); export const CupProvider = Ctx.Provider; export const useCup = () => { const c = useContext(Ctx); if (!c) throw new Error('outside'); return c; };",
    'src/Layout.tsx': `import { useEffect } from 'react'; import { useMutation } from '@tanstack/react-query'; import { toast } from 'sonner'; import { CupProvider } from './ctx';\nexport default function Layout({ children }) { const save = useMutation({ mutationFn: async (v) => { const r = await fetch('/api/cup', { method: 'PATCH', body: v }); if (!r.ok) throw new Error('no'); }, onSuccess: () => toast.success('Cup saved')${own} }); return <CupProvider value={{ cup: 1, saveCup: save }}>${view}{children}</CupProvider>; }${more}`,
    'src/Page.tsx': `import { useCup } from './ctx';\n${TELLS}\nexport default function Page() { const { cup, saveCup } = useCup(); return <div>{cup}${beside}\n<button disabled={saveCup.isPending} onClick={() => saveCup.mutate({ open: false })}>Close the cup</button></div>; }` }, { react: '19', '@tanstack/react-query': '5', sonner: '2' });
  const f = only(page(), 'quiet'); assert.match(f.says, /Pressing “Close the cup”/); assert.match(f.by, /^src\/Page\.tsx:/);
  none(page({ own: ", onError: () => toast.error('Could not save it.')" })); // told where it is made
  none(page({ view: '{save.error && <p>Could not save it.</p>}' })); none(page({ beside: '{saveCup.isError && <p>Could not save it.</p>}' })); // drawn by the one, or by the other
  // Any use but to send it, in whatever file, may be where it is told.
  const used = (code) => page({ more: `\nimport { useCup } from './ctx';\n${code}` });
  for (const code of ['export const useSaveCup = () => useCup().saveCup;', 'export const useSaveCup = () => { const { saveCup } = useCup(); return saveCup; };', 'export const Note = ({ on }) => { const c = useCup(); const s = on ? c.saveCup : null; return <p>{s?.failureCount}</p>; };', 'export const Note = () => { const { saveCup } = useCup(); return [saveCup].map((s) => <p>{s.status}</p>); };', 'export const Note = () => { const { saveCup } = useCup(); return saveCup.isIdle ? null : <p>Hm</p>; };', 'export const Note = () => { const { saveCup: s } = useCup(); return <p>{s.failureCount}</p>; };', "import { Bar } from '@vendor/bar'; export const Note = () => { const { saveCup } = useCup(); return <Bar of={saveCup} />; };", 'export const Note = () => Object.values(useCup()).map((s) => <p>{s.status}</p>);', "import { Bar } from '@vendor/bar'; export const Note = () => <Bar {...useCup()} />;", 'export const Note = ({ k }) => { const c = useCup(); return <p>{c[k].status}</p>; };']) none(used(code));
  only(used('export const Other = () => { const { saveCup } = useCup(); const { mutate, isPending } = saveCup; return isPending ? <p>Saving</p> : <p>Cup</p>; };'), 'quiet');
  none(page({ own: " }); useEffect(() => { if (save.isError) toast.error('Could not save it.'); }, [save.isError]); void ({" }).filter((x) => x.kind !== 'never')); // said by an effect beside it
  none(page({ more: '\nexport const Other = ({ children }) => <CupProvider value={{}}>{children}</CupProvider>;' })); // which of the two is around it, nobody knows
});
// After a failure the screen surely says “Never synced”; with the answer it says that or how long ago, in the same place.
const SYNCED = (button, ago = "if (!d) return 'Never synced'; return `${Math.floor((Date.now() - new Date(d).getTime()) / 60000)}m ago`;") => ({ 'src/button.tsx': button, 'src/Page.tsx': `import { useQuery } from '@tanstack/react-query';\nimport { Button } from './button';\nconst ago = (d) => { ${ago} };
export default function Page() {
  const { data: status } = useQuery({ queryKey: ['s'], queryFn: async () => { const r = await fetch('/api/sync-status'); if (!r.ok) throw new Error('no'); return r.json(); } });
  const running = status?.status === 'running';
  return <div><Button onClick={() => console.log('x')} disabled={running}>{running ? 'Syncing...' : 'Refresh'}</Button><span>{ago(status?.completed_at)}</span></div>;
}` });
const PLAIN_BUTTON = "export function Button(props) { return <button type='button' {...props} />; }";
const NEVER = /cannot be loaded, the screen shows “Never synced” as if it were the answer/;

test('words that stand where a value of the answer would are ranked, beside a plain button', ({ app }) => {
  assert.match(only(app(SYNCED(PLAIN_BUTTON)), 'other').says, NEVER);
  none(app(SYNCED(PLAIN_BUTTON, "return d ? 'Pause' : 'Not now';"))); // two names of one button: no value would stand there
  for (const w of ['PNG up to 5 MB', 'Not loaded yet', 'Try it free']) none(app(SYNCED(PLAIN_BUTTON, `if (!d) return '${w}'; return \`since \${d}\`;`))); // a hint, an honest word, an offer: none says what the answer is
});

test('words that stand where a value of the answer would are ranked, beside a button of Base UI', ({ app }) => {
  assert.match(only(app(SYNCED("import { useRender } from '@base-ui/react/use-render'; import { mergeProps } from '@base-ui/react/merge-props';\nexport function Button({ render, ...props }) { return useRender({ render, defaultTagName: 'button', props: mergeProps({ type: 'button' }, props) }); }")), 'other').says, NEVER);
});

test('a button drawn by the useRender of Base UI is pressed like any other', ({ app }) => {
  const page = (use, { own = 'props', o = '', says = 'console.error(e)', more = '' } = {}) => app({ 'src/button.tsx': `import { useRender } from '@base-ui/react/use-render'; import { mergeProps } from '@base-ui/react/merge-props';\nexport function Button({ render, loading = false, disabled, children, ...props }) { return useRender({ render, defaultTagName: 'button', ${o} props: ${own.replace('props', "{ 'data-slot': 'button', disabled: disabled || loading, children: loading ? <><span>{children}</span><i /></> : children, ...props }")} }); }`,
    'src/Page.tsx': `import { useState } from 'react'; import { toast } from 'sonner'; import { Button } from './button';\n${TELLS}\nexport default function Page({ on }) { const [busy, setBusy] = useState(false); ${more}\nconst drop = async () => { setBusy(true); try { const r = await fetch('/api/cup', { method: 'DELETE' }); if (!r.ok) throw new Error('no'); } catch (e) { ${says}; } finally { setBusy(false); } };\nreturn <div>${use}</div>; }` }, { react: '19', '@base-ui/react': '1', sonner: '2' });
  const plain = '<Button loading={busy} onClick={drop}>Drop the cup</Button>';
  assert.match(only(page(plain), 'quiet').says, /Pressing “Drop the cup”/); none(page(plain, { says: "toast.error('Could not drop it.')" }));
  // Put together with `mergeProps`: both handlers run, whichever of them asks, and one that is not given takes nothing away.
  only(page(plain, { own: "mergeProps({ className: 'b' }, props)" }), 'quiet'); only(page(plain, { own: 'mergeProps({ onClick: () => console.log(1) }, props)' }), 'quiet'); only(page(plain, { own: 'mergeProps(props, { onClick: () => console.log(1) })' }), 'quiet');
  only(page(plain, { own: 'mergeProps(props, { onClick: undefined })' }), 'quiet');
  // Drawn as another tag, as one or the other, or by a function: that is pressed. The tag's own words and handler count.
  only(page('<Button render={<a href="#top" />} loading={busy} onClick={drop}>Drop the cup</Button>'), 'quiet'); only(page('<Button render={<a onClick={drop} />} disabled={busy}>Drop the cup</Button>'), 'quiet'); only(page('<Button render={on ? <a href="#top" /> : undefined} loading={busy} onClick={drop}>Drop the cup</Button>'), 'quiet');
  only(page('<Button render={(p) => <b {...p} />} loading={busy} onClick={drop}>Drop the cup</Button>'), 'quiet');
  assert.match(only(page('<Button render={<a>Let it go</a>} loading={busy} onClick={drop}>Drop the cup</Button>'), 'quiet').says, /Pressing “Let it go”/);
  // Two buttons of the same kind are two handlers.
  assert.equal(page(`${plain}<Button disabled={busy} onClick={async () => { try { await fetch('/api/plate', { method: 'DELETE' }); } catch (e) { console.error(e); } }}>Drop the plate</Button>`, { own: 'mergeProps({ onClick: () => console.log(1) }, props)' }).length, 2);
  assert.equal(page(`${plain}<Button disabled={busy} onClick={async () => { try { await fetch('/api/plate', { method: 'DELETE' }); } catch (e) { console.error(e); } }}>Drop the plate</Button>`, { own: 'mergeProps(props, { onClick: () => console.log(1) })' }).length, 2);
  // The handler given last runs first, and may keep the other from running.
  none(page('<Button onClick={drop} loading={busy}>Drop the cup</Button>', { own: 'mergeProps(props, { onClick: (e) => { e.preventBaseUIHandler(); } })' }));
  // Its button does not send the form it is in, unless it says so.
  assert.match(only(page("<form onSubmit={(e) => { e.preventDefault(); drop(); }}><button type=\"submit\">Save the cup</button><Button onClick={() => setBusy(false)}>Cancel</Button></form>"), 'quiet').says, /Save the cup/);
  none(page(plain, { o: 'enabled: false,' })); // not drawn
});
test('two buttons whose handlers are merged in one file are two handlers', ({ app }) => {
  // Where the button, the merging and the page are all in one file.
  const send = (what) => `<Button onClick={async () => { try { await fetch('/api/${what}', { method: 'DELETE' }); } catch (e) { console.error(e); } }}>Drop the ${what}</Button>`;
  assert.equal(app(`import { useRender } from '@base-ui/react/use-render'; import { mergeProps } from '@base-ui/react/merge-props';
function Button(props) { return useRender({ defaultTagName: 'button', props: mergeProps(props, { onClick: () => console.log(1) }) }); }
export default function Page() { return <div>${send('cup')}${send('plate')}</div>; }`, { react: '19', '@base-ui/react': '1' }).filter((f) => f.kind === 'quiet').length, 2);
});
test('merged handlers with no place of their own in the source are told apart by what they are', ({ app }) => {
  const page = (cup, plate) => app(`import { useMutation } from '@tanstack/react-query'; import { useRender } from '@base-ui/react/use-render'; import { mergeProps } from '@base-ui/react/merge-props';
function Button(props) { return useRender({ defaultTagName: 'button', props: mergeProps({ onClick: () => console.log(1) }, props) }); }
export default function Page({ on }) { const cup = useMutation({ mutationFn: async () => { const r = await fetch('/api/cup', { method: 'DELETE' }); if (!r.ok) throw new Error('no'); } });
const dropPlate = async () => { try { await fetch('/api/plate', { method: 'DELETE' }); } catch (e) { console.error(e); } }; const dropBowl = async () => { try { await fetch('/api/bowl', { method: 'DELETE' }); } catch (e) { console.error(e); } };
return <div><Button onClick={${cup}}>Drop the cup</Button><Button onClick={${plate}}>Drop the plate</Button></div>; }`, { react: '19', '@base-ui/react': '1', '@tanstack/react-query': '5' }).filter((f) => f.kind === 'quiet').length;
  assert.equal(page('cup.mutate', 'dropPlate.bind(null, 1)'), 2); assert.equal(page('on ? dropBowl : undefined', 'on ? dropPlate : undefined'), 2);
});
test('a chat of the AI SDK that fails says so where the screen draws its error, or in onError; else nobody is told', ({ app, scan }) => {
  const page = (take, view = '', o = '', id = '') => `import { useState } from 'react'; import { useChat } from '@ai-sdk/react'; import { toast } from 'sonner';\n${TELLS}
export function Talk({ id }) { const [text, setText] = useState(''); const { messages, sendMessage, ${take} } = useChat({ ${o} });
  return <div>${view}{messages.map((m) => <p key={m.id}>{m.text}</p>)}<button onClick={() => { sendMessage({ text }); setText(''); }}>Send</button></div>; }${id}`; const deps = { react: '19', '@ai-sdk/react': '2', sonner: '2' };
  assert.match(only(app(page('status', "{status === 'submitted' && <p>Thinking</p>}", "onFinish: () => setText(''), onError: (e) => { console.error(e); }"), deps), 'quiet').says, /Pressing “Send”.*nothing on the screen says so/); assert.deepEqual([scan().read.asks, scan().read.followed], [2, 2]);
  none(app(page('error', '{error && <p>That did not go through.</p>}'), deps)); none(app(page('status', "{status === 'error' && <p>That did not go through.</p>}"), deps));
  none(app(page('status', '', "onError: () => toast.error('That did not go through.')"), deps));
  for (const o of ["onFinish: ({ isError }) => { if (isError) toast('No answer.'); }", '...rest', 'chat: rest', "id, onError: () => setMessages([{ text: 'No answer.' }])"]) none(app(page('setMessages', '', o), deps));
  none(app(page('status', '', 'id', '\nexport const Beside = ({ id }) => { const { error } = useChat({ id }); return error && <p>That did not go through.</p>; };'), deps)); // the same chat, shown in another place
});
test('a failure that an effect tells is told: of a mutation, and of a chat', ({ app, scan }) => {
  const deps = { react: '19', '@ai-sdk/react': '2', '@tanstack/react-query': '5', sonner: '2' }; const head = `import { useEffect, useLayoutEffect, useState } from 'react'; import { useChat } from '@ai-sdk/react'; import { useMutation } from '@tanstack/react-query'; import { toast } from 'sonner';\n${TELLS}\n`;
  const chat = (body, view = '', o = '') => app(`${head}export function Talk() { const { sendMessage, error, status } = useChat({ ${o} }); const [bad, setBad] = useState(''); ${body} return <div>${view}<button onClick={() => { sendMessage({ text: 'a' }); }}>Send</button></div>; }`, deps);
  const save = (body, view = '', first = '') => app(`${head}export function Cup() { const save = useMutation({ mutationFn: async (v) => { const r = await fetch('/api/cup', { method: 'PATCH', body: v }); if (!r.ok) throw new Error('no'); } }); const [bad, setBad] = useState(''); ${body} return <div>${view}<button disabled={save.isPending} onClick={() => { ${first} save.mutate('a'); }}>Save</button></div>; }`, deps);
  only(chat("useEffect(() => { if (error) console.error(error); document.title = 'Talk'; }, [error]);"), 'quiet'); only(save("useEffect(() => { if (save.isError) console.error(save.error); }, [save.isError]);"), 'quiet');
  for (const body of ["useEffect(() => { if (error) toast.error('That failed.'); }, [error]);", "useEffect(() => { if (status === 'error') toast.error('That failed.'); }, [status]);", 'useEffect(() => { if (error) toast.error(error.message); }, [error]);']) none(chat(body));
  none(chat("useEffect(() => { if (error) setBad('That failed.'); }, [error]);", '{bad && <p>{bad}</p>}'));
  for (const body of ["useEffect(() => { if (save.isError) toast.error('That failed.'); }, [save.isError]);", "useEffect(() => { if (save.error) toast.error(save.error.message); }, [save.error]);"]) none(save(body));
  none(save("useEffect(() => { if (save.isError) setBad('That failed.'); }, [save.isError]);", '{bad && <p>{bad}</p>}'));
  none(save("useLayoutEffect(() => { if (save.isError) window.alert('That failed.'); }, [save.isError]);").filter((f) => f.kind !== 'never'));
  none(app(`${head}const Told = ({ bad }) => { useEffect(() => { if (bad) toast.error('That failed.'); }, [bad]); return null; };\nexport function Cup() { const save = useMutation({ mutationFn: async (v) => { const r = await fetch('/api/cup', { method: 'PATCH', body: v }); if (!r.ok) throw new Error('no'); } }); return <div><Told bad={save.isError} /><button disabled={save.isPending} onClick={() => save.mutate('a')}>Save</button></div>; }`, deps));
  // What an effect puts back, leaves after a success too, or keeps where nobody reads it, tells nobody: as in `onError`.
  const quiet = (state, effect, view = '', first = '') => { const list = save(`${state} ${effect}`, view, first).filter((f) => f.kind !== 'never'); assert.equal(list.length, 1, `${effect}: ${JSON.stringify(kinds(list))} ${JSON.stringify(scan().unsure)}`); };
  quiet('const [busy, setBusy] = useState(false);', 'useEffect(() => { if (save.isError || save.isSuccess) setBusy(false); }, [save.isError, save.isSuccess]);', "<b>{busy ? 'Saving…' : 'Save'}</b>", 'setBusy(true);'); assert.equal(scan().findings[0].kind, 'quiet'); // and what the effect frees is not stuck
  quiet('const [step, setStep] = useState(1);', 'useEffect(() => { if (save.isError) setStep(1); }, [save.isError]);', '<b>{step === 1 ? "One" : "Two"}</b>');
  quiet('const [open, setOpen] = useState(true);', 'useEffect(() => { if (save.isSuccess || save.isError) setOpen(false); }, [save.isSuccess, save.isError]);', '{open && <p>Open</p>}');
  quiet('', "useEffect(() => { if (save.status !== 'idle' && save.status !== 'pending') toast.success('Saved'); }, [save.status]);");
  quiet('const [done, setDone] = useState(false);', "useEffect(() => { if (save.status !== 'idle' && save.status !== 'pending') setDone(true); }, [save.status]);", '{done && <p>Saved</p>}');
  quiet('const [tries, setTries] = useState(0);', 'useEffect(() => { if (save.error) setTries((n) => n + 1); }, [save.error]);');
  quiet('const [, setLast] = useState(null);', 'useEffect(() => { if (save.error) setLast(save.error); }, [save.error]);');
  // Nor does one that runs each time, in a part beside it, and sets what it reads from the page.
  only(app(`${head}const Side = ({ job }) => { const box = useRef(null); const [size, setSize] = useState({ w: 0 }); useEffect(() => { const w = box.current?.clientWidth; if (w && w !== size.w) setSize({ w, job: job.id }); }); return <div ref={box}><i style={{ width: size.w }}>{size.w}</i></div>; };\nexport function Cup({ job }) { const save = useMutation({ mutationFn: async (v) => { const r = await fetch('/api/cup', { method: 'PATCH', body: v }); if (!r.ok) throw new Error('no'); } }); return <div><Side job={job} /><button disabled={save.isPending} onClick={() => void save.mutateAsync('a')}>Save</button></div>; }`.replace('useLayoutEffect, useState', 'useLayoutEffect, useRef, useState'), deps), 'quiet');
  // One that an effect sends as the screen opens is heard the same way, where the screen draws its error.
  const claim = (view) => app(`${head}export function Cup() { const claim = useMutation({ mutationFn: async () => { const r = await fetch('/api/claim', { method: 'POST' }); if (!r.ok) throw new Error('no'); return r.json(); } }); useEffect(() => { claim.mutate(); }, []); return <div><h1>Your cup</h1>${view}{claim.data ? <p>Yours: {claim.data.name}</p> : null}</div>; }`, deps);
  none(claim('{claim.error && <p>That failed.</p>}'));
  none(app(`${head}const useTold = () => { const chat = useChat(); useEffect(() => { if (chat.error) toast.error('That failed.'); }, [chat.error]); return chat; };\nexport function Talk() { const { sendMessage } = useTold(); return <button onClick={() => { sendMessage({ text: 'a' }); }}>Send</button>; }`, deps)); assert.equal(scan().read.asks, 2);
});
test('a chat whose failure may be told out of sight is a doubt', ({ app, scan }) => {
  const deps = { react: '19', '@ai-sdk/react': '2', ai: '5', sonner: '2' }; const press = "<button onClick={() => { sendMessage({ text: 'a' }); }}>Send</button>";
  const talk = (o, more = '') => app(`import { useChat } from '@ai-sdk/react'; import { DefaultChatTransport } from 'ai'; import { toast } from 'sonner'; import { ask } from '@vendor/ask';\n${TELLS}\n${more}\nexport function Talk({ onError, id }) { const { sendMessage } = useChat(${o}); return <div>${press}</div>; }`, deps);
  const doubt = (list, o) => { none(list); assert.ok(scan().unsure.length, `${o}: no doubt`); };
  for (const o of ['', "{ transport: new DefaultChatTransport({ api: '/x' }) }", "{ api: '/x', body: { id }, messages: [] }", "{ id: 'one' }"]) only(talk(o), 'quiet');
  for (const o of ["{ transport: new DefaultChatTransport({ api: '/x', fetch: async (u, i) => { const r = await fetch(u, i); if (!r.ok) toast.error('No answer.'); return r; } }) }", '{ transport: new DefaultChatTransport({ fetch: ask }) }', '{ transport: ask }', '{ fetch: ask }', "{ onResponse: (r) => { if (!r.ok) toast.error('No answer.'); } }", '{ onError }', '{ onError: ask }', '{ onFinish: ask }']) doubt(talk(o), o);
  // The same chat, drawn by another place that has its id.
  const two = (head, hook) => app(`${head}\n${TELLS}\n${hook}\nexport function Talk() { const { sendMessage } = useAssistant(); return <div>${press}</div>; }\nexport function Note() { const { error } = useAssistant(); return error ? <p>That failed.</p> : null; }`, deps);
  doubt(two("import { useChat } from '@ai-sdk/react';", "const useAssistant = () => useChat({ id: 'assistant' });"), 'a hook of two');
  doubt(two("import { useChat as useTalk } from '@ai-sdk/react';", "const useAssistant = () => useTalk({ id: 'assistant' });"), 'another name');
  // Told by the last message, still a question when nothing is on its way.
  const last = (view, take = 'status') => app(`import { useChat } from '@ai-sdk/react';\n${TELLS}\nexport function Talk() { const { messages, sendMessage, ${take} } = useChat(); const last = messages.at(-1); return <div>{messages.map((m) => <p key={m.id}>{m.text}</p>)}${view}${press}</div>; }`, deps);
  doubt(last("{last?.role === 'user' && status !== 'submitted' && status !== 'streaming' && <p>No answer came…</p>}"), 'last message'); doubt(last("{last?.role === 'user' && !isLoading && <p>No answer came…</p>}", 'isLoading'), 'last message, before');
  only(last("{last?.role === 'user' && status === 'submitted' && <p>Thinking…</p>}"), 'quiet');
  // What `onFinish` says after a failure is a doubt, whatever it says.
  doubt(talk("{ onFinish: () => toast('Done') }"), 'onFinish');
});
test('a package that works on this device asks no server', ({ app, scan }) => {
  for (const [spec, head, call] of [['dexie', "import Dexie from 'dexie'; const db = new Dexie('cups');", 'db.cups.delete(1)'], ['dexie', "import { Dexie } from 'dexie'; class Cups extends Dexie { cups; } const db = new Cups('cups');", 'db.cups.delete(1)'], ['@react-native-async-storage/async-storage', "import AsyncStorage from '@react-native-async-storage/async-storage';", "AsyncStorage.removeItem('cup')"], ['i18next', "import i18next from 'i18next';", "i18next.loadNamespaces('cups')"], ['idb-keyval', "import { update } from 'idb-keyval';", "update('cup', () => 1)"]]) {
    assert.deepEqual(kinds(app(`${TRIED(head, call, 'Delete cup').replace('HOOK', '')}\nexport const Pot = () => <button onClick={async () => { try { const r = await fetch('/api/pot', { method: 'DELETE' }); if (!r.ok) throw new Error('no'); } catch { alert('Could not delete the pot.'); } }}>Delete pot</button>;`, { react: '19', [spec]: '2' })), [], spec); assert.equal(scan().read.asks, 1, spec);
  }
});
test('each place that asks counts once: chained, or through a generated client and the helper behind it', ({ app, put, scan }) => {
  const count = () => { const { asks, followed } = scan().read; return [asks, followed]; };
  app(`import { createClient } from '@connectrpc/connect'; import { createConnectTransport } from '@connectrpc/connect-web'; import { CupService } from './gen/cup_pb';
const cups = createClient(CupService, createConnectTransport({ baseUrl: '/' }));
export function Cup() { return <button onClick={() => { cups.deleteCup({ id: 1 }).then(() => {}).catch(() => {}); }}>Delete cup</button>; }`, { react: '19', '@connectrpc/connect': '2' }); assert.deepEqual(count(), [1, 1]);
  const gen = (body) => `/* eslint-disable */\n// Generated by orval. Do not edit manually.\n${body}`;
  const page = (n) => `import { dropCup } from './api/cups.gen';\nexport const Cup = () => <button onClick={() => { dropCup(1).catch(() => {}); }}>Delete cup</button>;${n > 1 ? "\nexport const Pot = () => <button onClick={() => { dropCup(2).catch(() => {}); }}>Delete pot</button>;" : ''}`;
  for (const [body, more] of [["export const dropCup = (id) => fetch(`/api/cups/${id}`, { method: 'DELETE' });", null], ["import { send } from './send';\nexport const dropCup = (id) => send({ url: `/api/cups/${id}`, method: 'DELETE' });", "import axios from 'axios'; const api = axios.create({ timeout: 5 }); export const send = (config) => api(config).then(({ data }) => data);"]]) for (const n of [1, 2]) {
    app({ 'src/App.tsx': page(n), 'src/api/cups.gen.ts': gen(body), ...(more ? { 'src/api/send.ts': more } : {}) }, { react: '19', axios: '1' }); assert.deepEqual(count(), [n, n], `${body} ${n}`);
  }
  const hooks = "import { useMutation, useQuery } from '@tanstack/react-query';\nexport const dropCup = (id) => fetch(`/api/cups/${id}`, { method: 'DELETE' });\nconst dropOptions = () => ({ mutationFn: (id) => dropCup(id) });\nexport const useDropCup = () => useMutation(dropOptions());\nexport const useCups = () => useQuery({ queryKey: ['cups'], queryFn: () => fetch('/api/cups').then((r) => r.json()) });";
  const press = "const drop = useDropCup(); return <><p>Cups</p><button onClick={() => drop.mutate(1)}>Delete cup</button></>;"; const deps = { react: '19', '@tanstack/react-query': '5' };
  app({ 'src/App.tsx': `import { useDropCup } from './api/cups.gen';\nexport function Cup() { ${press} }`, 'src/api/cups.gen.ts': gen(hooks), 'src/api/send.ts': '' }, deps); assert.deepEqual(count(), [1, 1]);
  app({ 'src/App.tsx': `import { useCups, useDropCup } from './api/cups.gen';\nexport function Cup() { const { data } = useCups(); ${press.replace('Cups', '{data?.name}')} }`, 'src/api/cups.gen.ts': gen(hooks) }, deps); assert.deepEqual(count(), [2, 2]);
  const twoFiles = { 'src/api/runtime.gen.ts': gen("export class BaseAPI { request(path, init) { return fetch(`/api${path}`, init); } }"), 'src/api/cups.gen.ts': gen("import { BaseAPI } from './runtime.gen';\nexport class CupsApi extends BaseAPI { drop(id) { return this.request(`/cups/${id}`, { method: 'DELETE' }); } list() { return this.request('/cups', { method: 'GET' }); } }") };
  app({ 'src/App.tsx': "import { CupsApi } from './api/cups.gen'; const cups = new CupsApi();\nexport const Cup = () => <><button onClick={() => { cups.drop(1); }}>Delete cup</button><button onClick={() => { cups.drop(2); }}>Delete pot</button></>;", ...twoFiles }, { react: '19' }); assert.deepEqual(count(), [2, 2]);
  app({ 'src/App.tsx': page(1), 'src/api/cups.gen.ts': gen("export const dropCup = (id) => fetch(`/api/cups/${id}`, { method: 'DELETE' });"), 'src/api/runtime.gen.ts': '' }, { react: '19' });
  put('src/App.tsx', `${page(1)}\nexport const away = () => dropCup(3);`); assert.deepEqual(count(), [2, 1]); // a call no screen leads to is one the scan did not follow
  put('src/api/send.ts', ''); app(`import { createAuthClient } from 'better-auth/react'; const auth = createAuthClient(); export const { signOut } = auth;
export const leave = () => auth.signIn.email({ email: 'a' }); export const go = () => signOut(); export const who = () => auth.useSession();
export function Cup() { return <button onClick={async () => { await fetch('/api/cup', { method: 'DELETE' }); }}>Delete cup</button>; }`, { react: '19', 'better-auth': '1' }); assert.deepEqual(count(), [3, 1]);
});
test('what one press puts in an object under a name nobody knows is gone when the next one is tried', ({ app, scan }) => {
  const mark = '<button onClick={() => { pending[id] = true; }}>Mark</button>'; const save = "<button onClick={async () => { if (Object.keys(pending).length === 0) return; await fetch('/api/cups', { method: 'POST' }); }}>Save cup</button>"; const drop = "<button onClick={async () => { await fetch('/api/pot', { method: 'DELETE' }); }}>Delete pot</button>";
  const says = (...all) => { const found = app(`const pending = {};\nexport function Cup({ id }) { return <>${all.join('')}</>; }`, { react: '19' }).map((f) => f.says).sort(); return [found, scan().read.followed]; };
  assert.deepEqual(says(mark, save, drop), says(save, mark, drop));
});
test('a state that a failure leaves on is a busy screen only if it looks or is named like one', ({ app }) => {
  const page = (name, shows) => `import { useState } from 'react'; import { toast } from 'sonner';
export function Cup() { const [cup, setCup] = useState(''); const [${name}, set] = useState(false);
  return <><input value={cup} onChange={(e) => setCup(e.target.value)} />${shows}<button onClick={async () => { set(true); try { const r = await fetch('/api/cup', { method: 'PUT', body: cup }); if (!r.ok) throw new Error('no'); set(false); } catch { toast.error('Could not save the cup.'); } }}>Save cup</button></>; }`; const deps = { react: '19', sonner: '2' };
  assert.deepEqual(kinds(app(page('submitted', "{submitted && cup === '' && <p>Give the cup a name.</p>}"), deps)), []);
  assert.deepEqual(kinds(app(page('rating', '{rating && <p>Thank you</p>}'), deps)), []);
  for (const [name, shows] of [['submitted', '{submitted && <p>Saving…</p>}'], ['submitted', '{submitted && <span className="animate-spin" />}'], ['saving', '{saving && <p>One moment</p>}']]) only(app(page(name, shows), deps), 'stuck');
});
test('an object filled under a name nobody knows, and then from another, is still sent', ({ app }) => {
  only(app(`export function Cup({ name, value, extra }) { return <button onClick={async () => { const headers = {}; headers[name] = value; Object.assign(headers, extra); try { await fetch('/api/cups', { method: 'POST', headers }); } catch (e) { console.error(e); } }}>Save cup</button>; }`, { react: '19' }), 'quiet');
});
test('a hook reached through something else a package makes is still a hook of that package', ({ app }) => {
  for (const [head, take] of [["import { createHooks } from 'teapot'; const { useCups } = createHooks({ url: '/' });", 'useCups()'], ["import { createClient } from 'teapot'; const pot = createClient();", 'pot.useCups({ onError: alert })'], ["import { createClient } from 'teapot'; const pot = createClient({ note: 'a (b' });", 'pot.useCups({ onError: alert })']]) {
    assert.deepEqual(app(`${head}\nexport function Cup() { const { deleteCup, error } = ${take}; return <>{error && <p>Could not delete it.</p>}<button onClick={async () => { try { await deleteCup(1); } catch (e) { console.error(e); } }}>Delete cup</button></>; }\nexport const Pot = () => <button onClick={async () => { try { const r = await fetch('/api/pot', { method: 'DELETE' }); if (!r.ok) throw new Error('no'); } catch { alert('Could not delete the pot.'); } }}>Delete pot</button>;`, { react: '19', teapot: '1' }).map((f) => f.says), [], take);
  }
});
test('a client made with a function that may tell of a failure: a doubt, and with one that only adds a header a fault', ({ app, scan }) => {
  const T = "import { toast } from 'sonner';\n"; const deps = { react: '19', sonner: '2', 'better-auth': '1', '@connectrpc/connect': '2', 'nice-grpc-web': '3', teapot: '1' };
  const cup = (call) => `export function Cup() { return <button onClick={async () => { try { await ${call}; } catch (e) { console.error(e); } }}>Delete cup</button>; }`;
  const connect = (f) => `${T}import { createClient } from '@connectrpc/connect'; import { createConnectTransport } from '@connectrpc/connect-web'; import { S } from './gen/s_pb'; const with1 = ${f}; const cups = createClient(S, createConnectTransport({ baseUrl: '/', interceptors: [with1] }));\n${cup('cups.deleteCup({ id: 1 })')}`;
  const grpc = (f) => `${T}import { createChannel, createClientFactory } from 'nice-grpc-web'; import { S } from './gen/s'; ${f}\nconst cups = createClientFactory().use(with1).create(S, createChannel('/'));\n${cup('cups.deleteCup({ id: 1 })')}`;
  const sdk = (o) => `${T}import { createSdk } from 'teapot'; const sdk = createSdk(${o});\n${cup('sdk.deleteCup(1)')}`;
  for (const [told, silent] of [
    [connect("(next) => async (r) => { try { return await next(r); } catch (e) { toast.error('Refused'); throw e; } }"), connect("(next) => async (r) => { r.header.set('token', 'x'); return next(r); }")],
    [grpc("async function* with1(call, o) { try { return yield* call.next(call.request, o); } catch (e) { toast.error('Refused'); throw e; } }"), grpc("async function* with1(call, o) { return yield* call.next(call.request, { ...o, token: 'x' }); }")],
    [sdk("{ onError: () => toast.error('Refused') }"), sdk("{ token: () => localStorage.getItem('token') }")],
    [sdk("{ onError: () => addToast({ title: 'Refused' }) }").replace(T, "import { addToast } from '@heroui/react';\n"), sdk('{ onError: console.error }')],
    [connect("(next) => async (r) => { try { return await next(r); } catch (e) { enqueueSnackbar('Refused'); throw e; } }").replace(T, "import { enqueueSnackbar } from 'notistack';\n"), connect("(next) => async (r) => { try { return await next(r); } catch (e) { if (ConnectError.from(e).code !== 16) throw e; await renew(); return next(r); } }")],
    [sdk('{ onError: (e) => useUi.setState({ refused: e.message }) }').replace(T, "import { create } from 'zustand'; const useUi = create(() => ({ refused: null })); export const Bar = () => { const refused = useUi((s) => s.refused); return refused && <p role=\"alert\">{refused}</p>; };\n"), sdk('{ onError: (e) => { seen.push(e); } }')],
    [connect("(next) => (r) => next(r).catch(complain); function complain(e) { toast.error('Refused'); throw e; }"), connect("(next) => (r) => next(r).catch(note); function note(e) { console.log(e); throw e; }")],
    [sdk('{ onError: () => ui.complain() }').replace(T, `${T}const ui = { complain() { toast.error('Refused'); } };\n`), sdk('{ onError: () => ui.note() }').replace(T, 'const ui = { note() { console.log(1); } };\n')],
    [connect("(next) => async (r) => { try { return await next(r); } catch (e) { complain(); throw e; } }; function complain() { toast.error('Refused'); }"), connect("(next) => async (r) => { note(); return next(r); }; function note() { console.log('sent'); }")],
    [`${T}import { createSdk } from 'teapot'; const sdk = createSdk(); sdk.on('error', () => toast.error('Refused'));\n${cup('sdk.deleteCup(1)')}`, sdk('')],
  ]) { none(app(told, deps)); assert.ok(scan().unsure.length, told.slice(30, 90)); only(app(silent, deps), 'quiet'); }
  const auth = (inside) => `${T}import { createAuthClient } from 'better-auth/react'; const auth = createAuthClient({ fetchOptions: { onError: () => toast.error('Refused') } });\nexport const Cup = () => <button onClick={async () => { try { await auth.deleteUser({}); } catch (e) { ${inside} } }}>Delete me</button>;`;
  none(app(auth("toast.error('No connection.');"), deps)); assert.match(only(app(auth('console.error(e);'), deps), 'quiet').says, /connection/);
});
test('two requests sent by one press are under way together: the one behind keeps the button off', ({ app }) => {
  const page = (off) => `${HOOKS}export function Cup() { const [busy, setBusy] = useState(false); const start = () => { fetch('/api/cancel', { method: 'POST' }).catch(() => alert('no')); setBusy(true); fetch('/api/start', { method: 'POST' }).then((r) => { if (!r.ok) throw new Error('no'); }).catch(() => alert('Could not start.')).finally(() => setBusy(false)); }; return <button onClick={start} disabled={${off}}>Start brewing</button>; }`;
  assert.deepEqual(app(page('busy'), { react: '19' }).filter((f) => f.kind === 'twice').map((f) => f.says), []);
  assert.equal(app(page('false'), { react: '19' }).filter((f) => f.kind === 'twice').length, 1);
});
test('a function wrapped by a part of Node may still tell', ({ app }) => {
  none(app("import { promisify } from 'util'; import { toast } from 'sonner'; const tell = promisify((e, done) => { toast.error('Could not delete it.'); done(); }); export const Cup = () => <button onClick={async () => { try { const r = await fetch('/api/cup', { method: 'DELETE' }); if (!r.ok) throw new Error('no'); } catch (e) { await tell(e); } }}>Delete cup</button>;", { react: '19', sonner: '2' }));
});
test('a folder of the app named like a part of Node does not make code a server\'s', ({ app, scan }) => {
  app({ 'tsconfig.json': '{ "compilerOptions": { "baseUrl": "src" } }', 'src/net/index.ts': "export const base = '/api';", 'src/later.ts': "import { base } from 'net'; export const pour = () => fetch(base + '/pour', { method: 'POST' });", 'src/App.tsx': "export const Cup = () => <button onClick={async () => { try { await fetch('/api/cup', { method: 'DELETE' }); } catch (e) { console.error(e); } }}>Delete cup</button>;" }, { react: '19' });
  assert.deepEqual([scan().read.asks, scan().read.offScreen], [2, 0]);
});
test('a failure written to a file is told to nobody', ({ app, scan }) => {
  only(app({ 'src/log.ts': "import { appendFileSync } from 'fs'; export const record = (e) => appendFileSync('/var/log/app', String(e));", 'src/App.tsx': "import { record } from './log'; export const Cup = () => <button onClick={async () => { try { await fetch('/api/cup', { method: 'DELETE' }); } catch (e) { record(e); } }}>Delete cup</button>;" }, { react: '19' }), 'quiet'); assert.deepEqual([scan().read.asks, scan().read.followed], [1, 1]);
});
test('what an object holds after Object.assign with something unknown is unknown', ({ app, scan }) => {
  only(app("export function Cup({ extra }) { return <button onClick={async () => { const all = {}; Object.assign(all, extra); if (all.token) { try { await fetch('/api/cup', { method: 'DELETE', headers: all }); } catch (e) { console.error(e); } } }}>Delete cup</button>; }", { react: '19' }), 'quiet'); assert.deepEqual([scan().read.asks, scan().read.followed], [1, 1]);
});
test('a toast of the app made around one of a package has what that one has, and what the app puts over it', ({ app }) => {
  const T = "import { toast as theirs } from 'sonner';\n"; const say = '(text, o) => theirs(text, o)'; const own = "{ success(text) { return theirs.success(text); } }"; const mute = '{ error(text) { console.error(text); } }';
  const page = "import { toast } from './toast';\nexport const Cup = () => <button onClick={async () => { try { const r = await fetch('/api/cup', { method: 'DELETE' }); if (!r.ok) throw new Error('no'); } catch { toast.error('Could not delete it.'); } }}>Delete cup</button>;";
  const made = (toast) => app({ 'src/toast.ts': toast, 'src/Cup.tsx': page }, { react: '19', sonner: '2', axios: '1', loglevel: '1' });
  const heard = { 'a function': `Object.assign(${say}, theirs, ${own})`, 'a function, theirs last': `Object.assign(${say}, ${own}, theirs)`, 'theirs over an error only logged': `Object.assign(${say}, ${mute}, theirs)`, 'the same in two steps': `Object.assign(Object.assign(${say}, ${mute}), theirs)`, 'one more part put on later': `Object.assign(Object.assign(${say}, theirs), ${own})`, 'an object': `Object.assign({}, ${mute}, theirs, ${own})`, 'theirs spread over an error only logged': `{ ...${mute}, ...theirs }` };
  for (const [name, is] of Object.entries(heard)) assert.deepEqual(kinds(made(`${T}export const toast = ${is};`)), [], name);
  assert.deepEqual(kinds(made(`${T}export const toast = ${say};\ntoast.error = theirs.error;`)), [], 'put on by hand'); assert.deepEqual(kinds(made(`${T}export const toast = { ...theirs, success: () => {} };`)), [], 'spread');
  const silent = { 'its own error only logs': `Object.assign(${say}, theirs, ${mute})`, 'the same in two steps': `Object.assign(Object.assign(${say}, theirs), ${mute})`, 'the last of three': `Object.assign({}, theirs, ${own}, ${mute})`, 'spread first': `{ ...theirs, ...${mute} }`, 'an object of the app': `Object.assign(${say}, ${own}, { ...${mute} })`, 'a client': `Object.assign(${say}, axios, ${own})`, 'a log': `Object.assign(${say}, log, ${own})` };
  for (const [name, is] of Object.entries(silent)) assert.deepEqual(kinds(made(`${T}import axios from 'axios'; import log from 'loglevel';\nexport const toast = ${is};`)), ['quiet'], name);
  // Each package has its own methods, and what comes later and only logs replaces them.
  assert.deepEqual(kinds(made(`${T}export const toast = { ...theirs, ...console };`)), ['quiet'], 'the console over it'); assert.deepEqual(kinds(made(`${T}export const toast = Object.assign(${say}, theirs, console);`)), ['quiet'], 'the console put on it');
  const warns = (from, name) => kinds(app({ 'src/toast.ts': `import { toast as theirs } from '${from}';\nexport const toast = { ${name}: (x) => console.warn(x), ...theirs };`, 'src/Cup.tsx': page.replace('toast.error(', `toast.${name}(`) }, { react: '19', [from]: '2' }));
  assert.deepEqual(warns('react-hot-toast', 'warning'), ['quiet']); assert.deepEqual(warns('react-toastify', 'message'), ['quiet']); assert.deepEqual(warns('react-toastify', 'warning'), []); assert.deepEqual(warns('sonner', 'message'), []);
});
test('looking at the address of the page is not leaving it', ({ app }) => {
  const page = (then) => `import { useEffect, useRef, useState } from 'react'; import { toast } from 'sonner';
export function Cup() { const [busy, setBusy] = useState(null); const here = useRef(false); useEffect(() => { here.current = true; return () => { here.current = false; }; }, []);
  const send = async () => { setBusy('cup'); try { const r = await fetch('/api/cup', { method: 'POST' }); if (!r.ok) throw new Error('no'); ${then} } catch { toast.error('Could not save it.'); } finally { if (here.current) setBusy(null); } };
  return <button disabled={busy !== null} onClick={send}>Save cup</button>; }`; const deps = { react: '19', sonner: '2' };
  for (const look of ["window.location.pathname.startsWith('/admin')", "location.search.includes('quiet')", "location.pathname.replace('/a', '') === '/b'"]) assert.deepEqual(kinds(app(page(`if (!${look}) toast.success('Saved.');`), deps)), [], look);
  assert.deepEqual(kinds(app(page("window.location.replace('/cups');"), deps)), ['stuck']);
});
test('an error class that takes on fields under names nobody knows is still an error', ({ app, scan }) => {
  only(app("class Broken extends Error { constructor(name, value) { super('no'); this[name] = value; } }\nexport function Cup({ name }) { return <button onClick={async () => { try { const r = await fetch('/api/cup', { method: 'DELETE' }); if (!r.ok) throw new Broken(name, 1); } catch (e) { console.error(e); } }}>Delete cup</button>; }", { react: '19' }), 'quiet'); assert.deepEqual([scan().read.asks, scan().read.followed], [1, 1]);
});
test('a function kept in a ref is the one the parent gives in this render', ({ app, scan }) => {
  const f = only(app(`import { useRef } from 'react'; import { toast } from 'sonner';
function Ask({ onYes, what }) { const yes = useRef(onYes); return <button onClick={() => { yes.current(); }}>{what}</button>; }
export const Cup = () => <Ask what="Delete cup" onYes={async () => { try { const r = await fetch('/api/cup', { method: 'DELETE' }); if (!r.ok) throw new Error('no'); } catch { toast.error('Could not delete the cup.'); } }} />;
export const Pot = () => <Ask what="Delete pot" onYes={async () => { try { const r = await fetch('/api/pot', { method: 'DELETE' }); if (!r.ok) throw new Error('no'); } catch (e) { console.error(e); } }} />;`, { react: '19', sonner: '2' }), 'quiet'); assert.match(f.says, /Delete pot/); const { read } = scan(); assert.deepEqual([read.asks, read.followed], [2, 2]);
});
// One hook of the app in two components: each has its own state and its own function.
const SEND = `import { useCallback, useEffect, useRef, useState } from 'react';
export function useSend(fn) { const kept = useRef(fn); const [bad, setBad] = useState(false); useEffect(() => { kept.current = fn; }, [fn]);
  return { bad, send: useCallback(async (...args) => { try { const r = await kept.current(...args); if (!r.ok) throw new Error('no'); } catch (e) { setBad(true); } }, []) }; }`;
test('a hook two components share: the request of each is followed, and the one that shows nothing is the one named', ({ app, scan }) => {
  const f = only(app({ 'src/send.ts': SEND, 'src/A.tsx': `import { useSend } from './send';
export function Cups() { const { bad, send } = useSend(() => fetch('/api/cups/1', { method: 'DELETE' })); return <>{bad && <p>Could not delete the cup.</p>}<button onClick={() => send()}>Delete cup</button></>; }`, 'src/B.tsx': `import { useSend } from './send';
export function Pots() { const { send } = useSend(() => fetch('/api/pots/1', { method: 'DELETE' })); return <button onClick={() => send()}>Delete pot</button>; }` }, { react: '19' }), 'quiet');
  assert.match(f.says, /Delete pot/); const s = scan(); assert.deepEqual([s.read.asks, s.read.followed], [2, 2]);
});
// A press that opens a dialog: what the dialog's own button sends is followed too.
const ERASE = (lost) => `async () => { try { const r = await fetch('/api/cup/1', { method: 'DELETE' }); if (!r.ok) throw new Error('no'); } catch (e) { ${lost} } }`;
const DIALOGS = {
  'a dialog the app draws in a root of its own': [(drop) => ({ 'src/ask.tsx': `import { createRoot } from 'react-dom/client';
const Ask = ({ title, onConfirm }) => <div role="dialog"><h2>{title}</h2><button onClick={async () => { if (onConfirm) onConfirm(); }}>Confirm</button></div>;
export const ask = (props) => { const at = document.createElement('div'); const root = createRoot(at); document.body.append(at); root.render(<Ask {...props} onConfirm={() => { if (props.onConfirm) props.onConfirm(); root.unmount(); }} />); };`, 'src/Cup.tsx': `import { toast } from 'sonner'; import { ask } from './ask';
export function Cup() { return <button onClick={() => ask({ title: 'Delete cup?', onConfirm: ${drop} })}>Delete</button>; }` }), /Pressing “Confirm”/],
  'a dialog of antd': [(drop) => ({ 'src/Cup.tsx': `import { Modal } from 'antd'; import { toast } from 'sonner';
export function Cup() { return <button onClick={() => { Modal.confirm({ title: 'Delete cup?', okText: 'Delete', onOk: ${drop} }); }}>Remove</button>; }` }), /Confirming “Delete”/],
  'a dialog of mantine': [(drop) => ({ 'src/Cup.tsx': `import { modals } from '@mantine/modals'; import { toast } from 'sonner';
export function Cup() { return <button onClick={() => modals.openConfirmModal({ title: 'Delete cup?', onConfirm: ${drop} })}>Remove</button>; }` }), /Confirming “Delete cup\?”/],
  'the button in a toast': [(drop) => ({ 'src/Cup.tsx': `import { toast } from 'sonner';
export function Cup() { return <button onClick={() => { toast('Cup sold', { action: { label: 'Delete it', onClick: ${drop} } }); }}>Sell</button>; }` }), /Pressing “Delete it”/],
};
for (const [name, [files, says]] of Object.entries(DIALOGS)) {
  test(`${name}: a failure told to nobody, and told`, ({ app, scan }) => {
    const deps = { react: '19', 'react-dom': '19', sonner: '2', antd: '5', '@mantine/modals': '7' };
    assert.match(only(app(files(ERASE('console.error(e);')), deps), 'quiet').says, says);
    app(files(ERASE("toast.error('Could not delete it.');")), deps); assert.deepEqual(made(scan()), { asks: 1, followed: 1, faults: [], unsure: [] });
  });
}
test('a dialog that shows the failure itself', ({ app, scan }) => {
  app({ 'src/ask.tsx': `import { useState } from 'react'; import { createRoot } from 'react-dom/client';
const Ask = ({ title, onConfirm }) => { const [bad, setBad] = useState(false); return <div role="dialog"><h2>{title}</h2>{bad && <p>Could not do that.</p>}<button onClick={async () => { try { await onConfirm(); } catch { setBad(true); } }}>Confirm</button></div>; };
export const ask = (props) => { const root = createRoot(document.createElement('div')); root.render(<Ask {...props} />); };`, 'src/Cup.tsx': `import { ask } from './ask';
export function Cup() { return <button onClick={() => ask({ title: 'Delete cup?', onConfirm: async () => { const r = await fetch('/api/cup/1', { method: 'DELETE' }); if (!r.ok) throw new Error('no'); } })}>Delete</button>; }` }, { react: '19', 'react-dom': '19' });
  assert.deepEqual(made(scan()), { asks: 1, followed: 1, faults: [], unsure: [] });
});
test('a server action that hands its failure back as a value: what the server refuses is one thing, a lost connection another', ({ app, scan }) => {
  const act = (body, page) => app({ 'src/act.ts': `'use server';\nimport { db } from './db';\nexport async function dropCup(id) { ${body} }`, 'src/Cup.tsx': `'use client'; import { useState } from 'react'; import { toast } from 'sonner'; import { dropCup } from './act';\nexport function Cup() { return <button onClick={async () => { ${page} }}>Delete cup</button>; }` }, { next: '15', react: '19', sonner: '1' });
  const caught = 'try { await db.drop(id); return { success: true }; } catch (e) { return { success: false, error: "no" }; }';
  const says = (body, page) => { act(body, page); return only(scan().findings, 'quiet').says; };
  const shown = "const r = await dropCup(1); if (r.error) toast.error(r.error);";
  assert.match(says(caught, shown), /the connection fails, nothing on the screen says so; the server's own errors are shown/);
  assert.match(says('const { error } = await db.drop(id); if (error) return { error: error.message }; return { success: true };', shown), /server's own errors are shown/);
  assert.match(says(caught, "const r = await dropCup(1); if (!r.success) { toast.error('No'); return; } toast.success('Gone');"), /server's own errors are shown/);
  assert.doesNotMatch(says(caught, 'await dropCup(1);'), /server's own/); // nobody reads what came back
  assert.doesNotMatch(says('const { error } = schema.safeParse(id); if (error) return { error: "bad" }; await db.drop(id);', shown), /server's own/); // what is wrong with the form is no word on the work
  act(caught, `try { ${shown} } catch { toast.error('No'); }`); assert.deepEqual(made(scan()).faults, []);
  act(caught, `try { await dropCup(1); } catch { toast.error('No'); }`); const f = only(scan().findings, 'quiet'); assert.match(f.says, /the server answers .*with an error, nothing/); // the catch never sees it
  // Asked and looked up on the way, then written; two refusals in one return.
  const lead = 'let who; try { who = await requireUser(); } catch (e) { if (e instanceof Odd) return { error: "who" }; throw e; } const cup = await db.cups.findUnique(id); if (!cup) return { error: "none" };';
  assert.match(says(`${lead} ${caught}`, shown), /server's own errors are shown/); assert.doesNotMatch(says(`${lead} await db.drop(id); return { success: true };`, shown), /server's own/);
  act(`${lead} ${caught}`, "try { await dropCup(1); toast.success('Gone'); } catch { toast.error('No'); }"); assert.match(only(scan().findings, 'done').says, /the server answers “drop cup” with an error, the screen still says it worked/);
  assert.match(says('const r = await db.drop(id); if (!r.ok) return { success: false, error: r.error.message }; const errors = r.data.errors; if (errors?.length) return errors[0].message ? { success: false, error: errors[0].message } : { success: false, errorKey: "x" }; return { success: true };', shown), /server's own errors are shown/);
  assert.doesNotMatch(says('const { error } = schema.safeParse(id); if (error) return { error: "bad" }; const { error: dbError } = await db.drop(id); return { success: true };', shown), /server's own/); // two errors, and only the form's is asked about
  assert.match(says('const p = schema.safeParse(id); if (!p.success) return { error: p.error.message }; const db2 = await createClient(); const { error } = await db2.from("cups").delete(); if (error) return { error: error.message }; return { success: true };', shown), /server's own errors are shown/);
  // Callers that hear it, whatever they ask, and actions whose failures are thrown all the same.
  const told = (body, page) => { act(body, `try { ${page} } catch { toast.error('No'); }`); assert.deepEqual(made(scan()).faults, [], `${body} ${page}`); };
  const pair = 'try { const cup = await db.drop(id); return { data: cup, error: null }; } catch (e) { return { data: null, error: "no" }; }';
  told(pair, "const r = await dropCup(1); if (r.error !== null) toast.error('No');"); told(pair, "const { data, error } = await dropCup(1); if (error) toast.error('No');");
  told('try { return await db.all(); } catch { return { error: "no" }; }', "const r = await dropCup(1); if (!Array.isArray(r)) toast.error('No');");
  told('try { await db.drop(id); return "gone"; } catch { return { error: "no" }; }', "const r = await dropCup(1); if (typeof r !== 'string') toast.error('No');");
  told('try { await db.drop(id); } catch { return { error: "no" }; }', 'const r = await dropCup(1); if (r) toast.error(r.error);');
  told('try { await db.drop(id); return { success: true } as const; } catch { return { success: false, message: "no" } as const; }', 'const r = await dropCup(1); if (r.message) toast.error(r.message);');
  told('const row = await db.drop(id); if (row) return { error: false, row }; throw new Error("no");', "const r = await dropCup(1); if (!r.error) toast.success('Gone');");
  for (const both of ['return { data, error };', 'return { success: !error, error: error?.message };']) told(`try { const { data, error } = await db.drop(id); ${both} } catch { return { data: null, error: "no" }; }`, "const r = await dropCup(1); if (r.error) toast.error('No');");
  for (const name of ['findByIdAndDelete', 'getOrCreateCart', 'checkInGuest', 'verifyEmail', 'ensureProfile', 'findOneAndReplace', 'cancelUserPlan', 'issueUserToken', 'updateLimit']) assert.doesNotMatch(says(`await db.${name}(id); try { await db.log(id); return { success: true }; } catch { return { error: "no" }; }`, shown), /server's own/, name);
  assert.doesNotMatch(says('const form = await schema.safeParseAsync(id); if (!form.success) return { success: false, errors: ["bad"] }; try { await db.drop(id); return { success: true }; } catch { return { success: false, message: "no" }; }', 'const r = await dropCup(1); if (r.errors) toast.error(r.errors[0]);'), /server's own/);
  for (const thrown of ['const cup = await db.find(id); if (!cup) return { error: "none" }; await db.drop(id); return { success: true };', 'const user = await requireUser(); if (!user) return { error: "who" }; await db.drop(id); return { success: true };', 'try { JSON.parse(id); } catch { return { error: "bad" }; } await db.drop(id); return { success: true };', 'try { await db.drop(id); return { success: true }; } catch (e) { if (e instanceof Odd) return { error: "odd" }; throw e; }']) assert.doesNotMatch(says(thrown, shown), /server's own/, thrown);
});

// A server action that hands a result on as it came. `body` is the action, `page` what the press does.
const RESULT = { 'src/result.ts': `export type Ok<T> = { data: T; errors?: never; ok: true };\nexport type Err = { errors: { code: string }[]; ok: false };\nexport type Result<T> = Ok<T> | Err;\nexport type Later<T> = Promise<Result<T>>;\nexport const ok = <T,>(data: T): Ok<T> => ({ ok: true, data });\nexport function err(errors): Err { return { ok: false, errors }; }`, 'src/cups.ts': `import type { Later } from './result'; import { send } from 'some-wire';\nclass Cups { async mark(id: string): Later<string> { return send(id); } async drop(id: string): Promise<string> { return send(id); } }\nexport const cups = new Cups();` };
const handsOn = (app, scan) => (body, page, more = '') => {
  app({ ...RESULT, 'src/act.ts': `'use server';\nimport { db, auth, update, revalidatePage } from './db'; import { cups } from './cups'; import { err, ok } from './result';\nexport async function dropCup(id) { ${body} }`, 'src/Cup.tsx': `'use client'; import { useState } from 'react'; import { toast } from 'sonner'; import { dropCup } from './act';\nexport function Cup() { const [busy, setBusy] = useState(false); const [st, setSt] = useState(null); return <><button disabled={busy} onClick={async () => { ${page} }}>Delete cup</button>${more}</>; }` }, { next: '15', react: '19', sonner: '1' });
  return scan().findings;
};
const TESTED = 'const token = await getAccessToken(); if (!token) return err([{ code: "WHO" }]); const r = await db.cupDrop(id); if (!r.ok) { return r; } const session = await auth(); await update({ ...session, cup: null }); await revalidatePage("/cups"); return r;';
const SHOWS = "const r = await dropCup(1); if (!r.ok) { toast.error('No'); return; } toast.success('Gone');";
test('a server action that hands on the result of its work: an error it answers with is told, a lost connection is not', ({ app, scan }) => {
  const run = handsOn(app, scan); const says = (body, page = SHOWS) => only(run(body, page), 'quiet').says; const net = /: if the connection fails, nothing on the screen says so; the server's own errors are shown\.$/; const strong = /: if the request fails, nothing on the screen says so\.$/;
  assert.match(says(TESTED), net);
  assert.match(says(TESTED, "const r = await dropCup(1); if (!r.ok) { r.errors.forEach(({ code }) => { toast.error(code); }); return; } toast.success('Gone');"), /: if the connection fails, /);
  assert.match(says('const r = await db.cupDrop(id); if (r.ok) { await revalidatePage("/cups"); } return r;'), net);
  assert.match(says('const r = await db.cupDrop(id); if (r.ok) return ok(1); return r;'), net);
  assert.match(says('try { await db.cupDrop(id); return ok(1); } catch { return err([]); }'), net); // made by a helper
  assert.match(says('const r = await cups.mark(id); return r;'), net); // the type of what it calls says that it can be refused
  assert.match(run(TESTED, `setBusy(true); ${SHOWS.replace('return;', 'setBusy(false); return;')} setBusy(false);`).find((f) => f.kind === 'stuck').says, /: if the connection fails, the button stays switched off.*the server's own errors are shown\.$/);
  // Nothing known of its errors, or nobody who looks at them: as strong as before.
  for (const body of ['const r = await cups.drop(id); return r;', 'const r = await db.cupDrop(id); return r;', 'const r = await db.cupDrop(id); if (!r.ok) throw new Error("no"); return r;', 'const r = await db.cupDrop(id); if (!r.ok) return r; await db.sendMail(id); return r;', 'let r = await db.cupDrop(id); if (!r.ok) r = await db.cupDrop(id); return r;']) assert.match(says(body), strong, body);
  for (const page of ['await dropCup(1);', "const r = await dropCup(1); toast.success('Gone'); setSt(r.data);", 'const r = await dropCup(1); if (r.data) setSt(r.data);']) for (const body of [TESTED, 'const r = await cups.mark(id); return r;', 'try { const c = await db.cupDrop(id); return { ok: true, data: c }; } catch { return { ok: false, error: "no" }; }']) { const all = run(body, page, '{st && <p>{st.name}</p>}').map((f) => f.says).join(); assert.match(all, /fails/, page); assert.doesNotMatch(all, /connection|server's own/, page); }
  // A form's action is a doubt and an action made by a package is not followed: both as before.
  const form = (act, page) => { app({ ...RESULT, 'src/act.ts': `'use server';\nimport { db, auth, update, revalidatePage } from './db'; import { err } from './result'; import { client } from 'some-safe-actions';\n${act}`, 'src/Cup.tsx': `'use client'; import { useActionState } from 'react'; import { toast } from 'sonner'; import { dropCup } from './act';\n${page}\n${TELLS}` }, { next: '15', react: '19', sonner: '1', 'some-safe-actions': '1' }); return scan().findings.map((f) => f.says).join('\n'); };
  const state = (shown) => `export function Cup() { const [st, act] = useActionState(dropCup, null); return <form action={act}>${shown}<button>Delete cup</button></form>; }`; const act = `export async function dropCup(was, id) { ${TESTED} }`;
  for (const shown of ['{st && !st.ok && <p>Could not delete it.</p>}', '']) assert.equal(form(act, state(shown)), ''); // what a form's action does is a doubt, as before
  assert.doesNotMatch(form(`export const dropCup = client.action(async (id) => { ${TESTED} });`, `export function Cup() { return <button onClick={async () => { ${SHOWS} }}>Delete cup</button>; }`), /server's own errors/);
});
test('a server action with two errors: shown for one of them is not shown', ({ app, scan }) => {
  const run = handsOn(app, scan); const two = 'const a = await db.cupDrop(id); if (!a.ok) return { success: false, error: "a" }; const b = await db.cupMark(id); if (!b.ok) return { success: false, reason: "b" }; return { success: true };';
  const f = only(run(two, 'const r = await dropCup(1); if (r.error) toast.error(r.error);'), 'quiet'); assert.doesNotMatch(f.says, /server's own errors are shown/);
  assert.match(only(run(two, "const r = await dropCup(1); if (!r.success) toast.error('No');"), 'quiet').says, /server's own errors are shown/);
});

// Where the code does not show that a person sees the server's error, the finding says what it says of any request. Each case that says
// otherwise is named, so one run gives the whole list.
const HANDED_BACK = 'const r = await db.cupDrop(id); if (!r.ok) return r; return r;';
const strongIn = (run, cases) => assert.deepEqual(cases.map(([name, body, page, more]) => [name, run(body, page, more).map((f) => f.says)]).filter(([, says]) => says.length !== 1 || !/: if the request fails, nothing on the screen says so\.$/.test(says[0])), []);
test('a server action that throws on a refusal, whatever its test looks like: no word of errors that are shown', ({ app, scan }) => {
  const run = handsOn(app, scan); const lead = 'const r = await db.cupDrop(id);';
  strongIn(run, ['if (!r || !r.ok) throw new Error("no"); return r;', 'if (r.ok === false) throw new Error("no"); return r;', 'if (r.ok !== true) throw new Error("no"); return r;', 'if (r.ok && r.data) return r; throw new Error("no");', 'if (!r.ok && r.status !== 404) throw new Error("no"); return r;', 'if (!r.ok) { if (r.status >= 500) throw new Error("no"); return r; } return r;', 'if (r.status === 404) return r; else if (!r.ok) throw new Error("no"); return r;', 'if (!r.ok) { fail(r); } return r; function fail(x) { throw new Error(x.message); }', 'if (!r.ok) { if (r.status >= 500) throw new Error("no"); return { ok: false }; } return { ok: true };'].map((rest) => [rest, `${lead} ${rest}`, SHOWS]));
});
test('a refusal that stands in the declared type and is never returned: no word of errors that are shown', ({ app, scan }) => {
  const run = handsOn(app, scan); const kept = RESULT['src/cups.ts'];
  const calls = (does) => { RESULT['src/cups.ts'] = `import type { Result } from './result'; import { ok, err } from './result';\nexport const cups = { async mark(id: string): Promise<Result<string>> { ${does} } };`; return 'const r = await cups.mark(id); return r;'; };
  const wrong = []; try {
    for (const does of ["const r = await fetch('https://x.io/c/' + id, { method: 'POST' }); if (!r.ok) throw new Error('no'); return ok(await r.json());", "await fetch('https://x.io/c/' + id, { method: 'POST' }); return ok('x');", "if (!id) return err([]); const r = await fetch('https://x.io/c/' + id, { method: 'POST' }); if (!r.ok) throw new Error('no'); return ok(await r.json());"]) if (!/: if the request fails, nothing on the screen says so\.$/.test(only(run(calls(does), SHOWS), 'quiet').says)) wrong.push(does);
    assert.deepEqual(wrong, []);
    const says = only(run(calls("const r = await fetch('https://x.io/c/' + id, { method: 'POST' }); if (!r.ok) return err([]); return ok(await r.json());"), SHOWS), 'quiet').says; assert.match(says, /server's own errors are shown/); // returned
  } finally { RESULT['src/cups.ts'] = kept; }
});
test('an error shown for some answers only: no word of errors that are shown', ({ app, scan }) => {
  const run = handsOn(app, scan);
  strongIn(run, ["if (r.status === 404) { toast.error('No'); return; } toast.success('Gone');", "if (r.code === 'GONE') { toast.error('No'); return; } toast.success('Gone');", "if (r.status === 404) setSt('No');"].map((shows) => [shows, HANDED_BACK, `const r = await dropCup(1); ${shows}`, '{st && <p>{st}</p>}']));
  strongIn(run, [['a refusal written out, with the status it came with', 'const r = await db.cupDrop(id); if (!r.ok) return { success: false, error: "no", status: r.status }; return { success: true };', "const r = await dropCup(1); if (r.status === 404) { toast.error('No'); return; } toast.success('Gone');"]]);
  // Pressed in a window that the page draws closed: the list of errors is kept there, and the window shows it.
  const inWindow = `'use client'; import { useState } from 'react'; import { toast } from 'sonner'; import { dropCup } from './act';\nconst Window = () => { const [bad, setBad] = useState([]); return <div><button onClick={async () => { const r = await dropCup(1); if (!r.ok) { setBad(r.errors.map(({ code }) => code)); return; } toast.success('Gone'); }}>Delete cup</button>{bad.map((x) => <p key={x}>{x}</p>)}</div>; };\nexport function Page() { const [open, setOpen] = useState(false); return <main><button onClick={() => setOpen(true)}>Open</button>{open && <Window />}</main>; }`;
  app({ 'src/act.ts': `'use server';\nimport { db } from './db';\nexport async function dropCup(id) { ${HANDED_BACK} }`, 'src/Cup.tsx': inWindow }, { next: '15', react: '19', sonner: '1' }); assert.match(only(scan().findings, 'quiet').says, /server's own errors are shown/);
  // A condition on anything else, on the way to the request, takes nothing away: the error of every answer is shown.
  assert.match(only(run(HANDED_BACK, "const x = window.name; if (x) { if (x.length > 3) { return; } throw new Error('odd'); } const r = await dropCup(1); if (!r.ok) { setSt(r.errors.map(({ code }) => code)); return; } toast.success('Gone');", '{st && st.map((x) => <p key={x}>{x}</p>)}'), 'quiet').says, /server's own errors are shown/);
});
test('a field drawn from the answer that says nothing of the error: no word of errors that are shown', ({ app, scan }) => {
  const run = handsOn(app, scan); const both = (field) => `try { const c = await db.cupDrop(id); return { success: true, ${field[0]} }; } catch (e) { return { success: false, error: "no", ${field[1]} }; }`;
  const whole = 'const r = await dropCup(1); setSt(r);'; const field = (f) => `const r = await dropCup(1); setSt(r.${f});`;
  strongIn(run, [
    ['a name, of a result handed on', HANDED_BACK, field('name'), '{st && <p>{st}</p>}'],
    ['the result kept, its id drawn', HANDED_BACK, whole, '{st && <p>{st.id}</p>}'],
    ['the result kept, only success drawn', HANDED_BACK, whole, '{st?.ok && <p>Gone</p>}'],
    ['the cup as it was', both(['cup: c', 'cup: was']), field('cup'), '{st && <p>{st.name}</p>}'],
    ['its name', both(['cup: c', 'cup: was']), field('cup.name'), '{st && <p>{st}</p>}'],
    ['the list as it was', both(['cups: c', 'cups: was']), field('cups'), '{st && st.map((x) => <p key={x}>{x}</p>)}'],
    ['a count, the result kept', both(['count: c', 'count: was']), whole, '{st && <p>{st.count}</p>}'],
    ['the id asked for', both(['id', 'id']), field('id'), '{st && <p>Cup {st}</p>}'],
    ['the id asked for, in a toast of its own', both(['id', 'id']), 'const r = await dropCup(1); toast(r.id);', ''],
  ]);
  // What the refusal says in its own words, whatever the field is called, is the error.
  const net = /: if the connection fails, nothing on the screen says so; the server's own errors are shown\.$/; const shown = (body, page, more = '') => assert.match(only(run(body, page, more), 'quiet').says, net, `${body} ${page}`);
  shown(both(['data: "Gone"', 'data: "Could not delete it"']), field('data'), '{st && <p>{st}</p>}');
  shown(both(['data: c.name', 'data: e.message']), field('data'), '{st && <p>{st}</p>}');
  shown(both(['cup: c', 'cup: was']), field('error'), '{st && <p>{st}</p>}');
  shown(both(['cup: c', 'cup: was']), whole, '{st && !st.success && <p>That did not work.</p>}');
  shown(both(['cup: c', 'cup: was']), whole, '{st?.error && <p>{st.error}</p>}');
  shown(HANDED_BACK, "const r = await dropCup(1); setSt(r.ok ? 'Gone' : 'Failed');", '{st && <p>{st}</p>}');
});

test('an independent review: a helper that throws, and a state that draws nothing of the refusal', ({ app, scan }) => {
  const run = handsOn(app, scan); const lead = 'const r = await db.cupDrop(id); if (r.ok) await revalidatePage("/cups");'; const must = 'function must(x) { if (!x.ok) throw new Error("no"); }'; const deeper = 'function deeper(x) { must(x); return x; }';
  const set = (v) => `const r = await dropCup(1); setSt(${v});`; const gone = "{st === 'done' && <p>Gone</p>}"; const text = '{st && <p>{st}</p>}';
  strongIn(run, [
    ['a test in a helper', `${lead} must(r); return r; ${must}`, SHOWS],
    ['two helpers deep', `${lead} deeper(r); return r; ${must} ${deeper}`, SHOWS],
    ['a helper in a constant', `const must = (x) => { if (!x.ok) throw new Error("no"); }; ${lead} must(r); return r;`, SHOWS],
    ['a word that draws nothing', HANDED_BACK, set("r.ok ? 'done' : 'idle'"), gone],
    ['a flag that draws nothing', HANDED_BACK, set('!r.ok'), '{st === false && <p>Gone</p>}'],
    ['the id asked for, in a text', HANDED_BACK, set('`Cup ${r.id}`'), text],
    ['the errors, one field of them drawn', HANDED_BACK, set('r.errors'), '{st?.email && <p>{st.email}</p>}'],
  ]);
  for (const [v, more] of [["r.ok ? 'done' : 'failed'", `${gone}{st === 'failed' && <p>Could not</p>}`], ['r.ok ? `Deleted ${r.id}` : `Could not delete ${r.id}`', text]]) assert.match(only(run(HANDED_BACK, set(v), more), 'quiet').says, /server's own errors are shown/, v);
});

test('words: a query that asks again, a load after a save, a list by its choices', ({ app, scan }) => {
  const q = (more) => { app(`import { useQuery } from '@tanstack/react-query';\nexport function Cups() { const { data } = useQuery({ queryKey: ['cups'], queryFn: async () => { const r = await fetch('/api/cups'); if (!r.ok) throw new Error('no'); return r.json(); }${more} }); if (!data) return <p>Loading…</p>; return <p>{data.name}</p>; }`, { react: '19', '@tanstack/react-query': '5' }); return only(scan().findings, 'stuck').says; };
  assert.match(q(''), /for good/); assert.match(q(', refetchInterval: false'), /for good/); assert.match(q(', refetchInterval: 5000'), /while it keeps asking\. Nothing says it failed/); assert.doesNotMatch(q(', refetchInterval: (x) => (x ? false : 900)'), /for good/);
  app(`import { useState } from 'react'; import { toast } from 'sonner';\nexport function Cup() { const [all, setAll] = useState([]); return <><button onClick={async () => { try { const s = await fetch('/api/cup', { method: 'PUT' }); if (!s.ok) throw new Error('no'); } catch { toast.error('Not saved'); return; } const r = await fetch('/api/cups'); if (r.ok) setAll(await r.json()); }}>Save</button>{all.map((x) => <p key={x.id}>{x.name}</p>)}</>; }`, { react: '19', sonner: '1' });
  assert.match(only(scan().findings, 'quiet-read').says, /^Pressing “Save” can go well while loading .* fails.*: the page keeps what it had and nothing says so/);
  const list = (attrs) => { app(`import { PickField, Item } from 'some-kit'; \nexport const Size = () => <PickField ${attrs} onValueChange={async (v) => { await fetch('/api/size', { method: 'PUT', body: v }); }}><Item>None</Item><Item>Large</Item></PickField>;`, { react: '19', 'some-kit': '1' }); return only(scan().findings, 'quiet').says; };
  assert.match(list(''), /^Changing this field/); assert.doesNotMatch(list(''), /None|Large/); assert.match(list('aria-label="Cup size"'), /^Changing “Cup size”/);
});

test('a button without words is named by what it asks for', ({ app, scan }) => {
  app({ 'src/act.ts': `'use server';\nimport { db } from './db';\nexport async function dropCup() { await db.drop(1); }`, 'src/Cup.tsx': `import { Bin } from 'some-icons'; import { dropCup } from './act';\nexport function Cup() { return <button onClick={async () => { await dropCup(); }}><Bin /></button>; }` }, { next: '15', react: '19', 'some-icons': '1' });
  assert.match(only(scan().findings, 'quiet').says, /^Pressing a button in Cup \(“drop cup”\)/);
});

test('Supabase: a sign-in call that fails gives data with nothing in it, a table is named, what is told is told', ({ app, scan }) => {
  const db = { 'src/db.ts': "import { createClient } from '@supabase/supabase-js'; export const supabase = createClient('u', 'k');" }; const deps = { react: '19', '@supabase/supabase-js': '2', sonner: '1' };
  const page = (work, view = '') => app({ ...db, 'src/Cups.tsx': `import { useEffect, useState } from 'react'; import { toast } from 'sonner'; import { supabase } from './db';\nexport function Cups() { const [cups, setCups] = useState([]); const [busy, setBusy] = useState(false); ${work} return <main>${view}{cups.map((c) => <p key={c.id}>{c.name}</p>)}</main>; }` }, deps);
  const save = (rest) => page(`const save = async () => { setBusy(true); const { data: { session } } = await supabase.auth.getSession(); if (!session) { toast.error('Not signed in'); setBusy(false); return; } ${rest} setBusy(false); };`, '<button disabled={busy} onClick={save}>Save cup</button>');
  save("const { error } = await supabase.from('cups').insert({ a: 1 }); if (error) toast.error('No');"); assert.deepEqual(made(scan()).faults, []); // it is taken apart, and nothing breaks
  save("await supabase.from('cups').insert({ a: 1 }); toast.success('Saved');"); assert.match(only(scan().findings, 'done').says, /still says it worked/); // the client throws nothing: only who looks at `error` knows
  // Two in one function are two, and each stands at its own line, whichever button leads there.
  page("const save = async () => {\n const { error } = await supabase.from('cups').update({ a: 1 }).eq('id', 1); if (error) { toast.error('No'); return; }\n await supabase.from('logs').insert({ b: 1 }); };", '<button onClick={() => save()}>Save cup</button>');
  const two = scan(); assert.deepEqual([two.read.asks, two.read.followed], [2, 2]); const lost = only(two.findings, 'quiet'); assert.match(lost.code.find((l) => l.n === lost.line).s, /'logs'/);
  page("useEffect(() => { supabase.from('cups').select('*').order('name').then(({ data }) => setCups(data ?? [])); }, []);", '{cups.length === 0 && <p>No cups yet.</p>}');
  assert.equal(scan().read.asks, 1); assert.match(only(scan().findings, 'none').says, /^If “cups” cannot be loaded, the screen says “No cups yet\.”/);
});

test('a read that failed and is then asked another way is a doubt; one that is let go is not', ({ app, scan }) => {
  const press = (body) => app(`import { useState } from 'react';\nconst probe = async (u, o) => { const r = await fetch(u, o); if (!r.ok) throw new Error('no'); return r.json(); };\nexport function Find() { const [found, setFound] = useState(null); const [me, setMe] = useState(null); return <><button onClick={async () => { ${body} }}>Find</button>{found && <p>{found.name}</p>}</>; }`);
  press("let x = null; try { x = await probe('/a'); } catch {} if (!x) { try { x = await probe('/b'); } catch {} } setFound(x);"); assert.equal(scan().findings.filter((f) => /cannot be loaded|nothing on the screen/.test(f.says) && f.line === 3 && /\/a/.test(f.says)).length, 0);
  press("try { setFound(await probe('/a')); } catch {}"); assert.equal(only(scan().findings, 'quiet-read').kind, 'quiet-read');
  press("try { setFound(await probe('/a')); } catch { await probe('/errors', { method: 'POST' }); }"); assert.ok(scan().findings.some((f) => f.kind === 'quiet-read')); // a report of the failure is no second way
  press("try { setFound(await probe('/a')); } catch { await probe('/audit', { method: 'POST' }); setFound([]); }"); assert.ok(scan().findings.some((f) => f.kind === 'quiet-read')); // an emptied list is not its answer
  press("let x = null; try { x = await probe('/a'); } catch {} if (!x) { setMe(await probe('/me')); return; } setFound(x);"); assert.ok(scan().findings.some((f) => f.kind === 'quiet-read')); // nor is what is asked for something else
 
  press("try { await fetch('/cup', { method: 'POST' }).then((r) => { if (!r.ok) throw 1; }); setFound(await probe('/cups')); } catch { setFound(await probe('/cups')); }"); only(scan().findings, 'quiet'); // the list is read again: the save that failed is still untold
});

test('a table called analytics or clipboard is a table, and a chain told to throw throws', ({ app, scan }) => {
  const press = (work) => app({ 'src/db.ts': "import { createClient } from '@supabase/supabase-js'; export const supabase = createClient('u', 'k');", 'src/Page.tsx': `import { toast } from 'sonner'; import { supabase } from './db';\nexport const Page = () => <button onClick={async () => { ${work} }}>Remove</button>;` }, { react: '19', '@supabase/supabase-js': '2', sonner: '1' });
  for (const name of ['analytics', 'track', 'clipboard']) { press(`await supabase.from('${name}').delete().eq('id', 1);`); const [f, ...more] = scan().findings.filter((x) => x.kind === 'quiet'); assert.ok(f, name); assert.equal(more.length, 0); assert.doesNotMatch(f.says, /browser refuses/); }
  const quiet = (work) => { press(work); return scan().findings.filter((x) => /quiet|done/.test(x.kind)).length; }; const save = "const { error } = await supabase.from('cups').insert({ a: 1 }); if (error) ";
  for (const after of ["supabase.from('audit_logs').insert({ a: 1 })", "supabase.from('orders').update({ status: 'failed' }).eq('id', 1)", "supabase.storage.from('pics').remove(['a'])", 'supabase.auth.signOut()']) assert.equal(quiet(`${save}{ await ${after}; return; }`), 1, after); // written down or put back, and nobody is told
  assert.equal(quiet(`${save}{ await supabase.storage.from('pics').remove(['a']); const { error: two } = await supabase.from('cups').delete().eq('id', 1); if (two) await supabase.from('notes').insert({ a: 1 }); }`), 1); // and so on
  app({ 'src/Page.tsx': "import { useState } from 'react'; import { supabase } from './db';\nexport function Page() { const [cups, setCups] = useState([]); return <main>{cups.map((c) => <button key={c.id} onClick={async () => { const { error } = await supabase.from('cups').delete().eq('id', c.id); if (error) { const { data } = await supabase.from('cups').select(); setCups(data ?? []); } }}>Remove</button>)}</main>; }", 'src/db.ts': "import { createClient } from '@supabase/supabase-js'; export const supabase = createClient('u', 'k');" }, { react: '19', '@supabase/supabase-js': '2', sonner: '1' });
  assert.equal(scan().findings.filter((x) => x.kind === 'quiet').length, 1); // the list is read again, and nobody hears that nothing was removed
  assert.equal(quiet("const { error } = await supabase.rpc('delete_cup', { id: 1 }); if (error) { const { error: again } = await supabase.from('cups').delete().eq('id', 1); if (again) { toast.error('No'); return; } } toast.success('Deleted');"), 0); // a second way, and whoever fails there says so
  press("try { await supabase.from('cups').delete().eq('id', 1).throwOnError(); } catch { toast.error('No'); }"); assert.deepEqual(scan().findings.filter((x) => x.kind === 'quiet'), []);
});

test('a failure shown in a dialog that the large screen does not draw open is no silence', ({ app, scan }) => {
  const text = (extra = '') => `import { useState } from 'react'; import { check } from './check';\nfunction Row({ id }) { const [bad, setBad] = useState(false); const run = async () => { setBad(false); try { await fetch('/api/row', { method: 'PUT' }); if (check(id)) throw new Error('changed'); } catch { setBad(true); } };\n return <section>{bad && <p role="alert">Something went wrong</p>}<button onClick={run}>Keep mine</button></section>; }\nexport function Page() { const [open, setOpen] = useState(false); return <main><button onClick={() => setOpen(true)}>Open</button>{open && <Row id="1" />}${extra}</main>; }`;
  app({ 'src/check.ts': 'export const check = (x) => localStorage.getItem(x) === null;', 'src/Page.tsx': text() }); assert.deepEqual(scan().findings.filter((f) => /connection|request/.test(f.says) && f.kind === 'quiet').map((f) => f.says), []);
});

test('a press whose good run ends in the same catch is a doubt', ({ app, scan }) => {
  app(`import { useState } from 'react';\nexport function Row() { const [bad, setBad] = useState(false); return <>{bad && <p>Could not do it</p>}<button onClick={async () => { setBad(false); try { await fetch('/api/row', { method: 'PUT' }); throw new Error('later'); } catch { setBad(true); } }}>Keep mine</button></>; }`);
  assert.deepEqual(scan().findings.filter((f) => f.kind === 'quiet'), []);
});

test('what is drawn only where two things hold is pressed with each of them known', ({ app, scan }) => {
  const page = (shown) => app({ 'src/P.tsx': `import { useParams } from 'react-router-dom'; export function P() { const { id, ok } = useParams(); const send = async () => { if (id === 'new') { await fetch('/api/create', { method: 'POST' }); return; } try { const r = await fetch('/api/send', { method: 'POST' }); if (!r.ok) throw 1; } catch { alert('No'); } }; return ${shown}; }` });
  page("id && id !== 'new' ? <button onClick={send}>Send</button> : <p>Empty</p>"); assert.deepEqual(scan().findings.filter((f) => f.kind === 'quiet'), []);
  page("!id || id === 'new' ? <p>Empty</p> : <button onClick={send}>Send</button>"); assert.deepEqual(scan().findings.filter((f) => f.kind === 'quiet'), []);
  page("<>{ok && id && id !== 'new' && <button onClick={send}>Send</button>}</>"); assert.deepEqual(scan().findings.filter((f) => f.kind === 'quiet'), []);
  page("!ok || !id || id === 'new' ? <p>Empty</p> : <button onClick={send}>Send</button>"); assert.deepEqual(scan().findings.filter((f) => f.kind === 'quiet'), []);
  page("ok && id === 'edit' ? <button onClick={send}>Send</button> : <p>Empty</p>"); assert.deepEqual(scan().findings.filter((f) => f.kind === 'quiet'), []);
  page("id && id !== 'old' ? <button onClick={send}>Send</button> : <p>Empty</p>"); assert.equal(scan().findings.filter((f) => f.kind === 'quiet').length, 1);
});

test('a button that shows only a picture when it sends goes by its other words, and still cannot be undone', ({ app, scan }) => {
  app("import { useState } from 'react'; import { Check } from 'kit'; export function L() { const [sure, setSure] = useState(false); return <button onClick={async () => { if (!sure) { setSure(true); return; } await fetch('/api/cup', { method: 'DELETE' }); }}>{sure ? <Check /> : 'Delete cup'}</button>; }", { react: '19', kit: '1' });
  const f = scan().findings.find((x) => x.kind === 'quiet'); assert.match(f.says, /^Pressing “Delete cup”/); assert.equal(f.final, true);
});

test('a menu item is chosen and a whiteboard is used; a calendar and a search box are fields', ({ app, scan }) => {
  const says = (tag) => { app(`import * as Kit from 'kit'; import { MenuItem, Board, Calendar, CommandInput, BoxPrimitive } from 'kit';\nexport const L = () => <main>${tag.replace('!', "={async (v) => { await fetch('/api/x', { method: 'PUT', body: v }); }}")}</main>;`, { react: '19', kit: '1' }); return scan().findings.find((x) => x.kind === 'quiet').says; };
  assert.match(says('<MenuItem onSelect!>Leave</MenuItem>'), /^Choosing “Leave”/); assert.match(says('<Board onChange! />'), /^Using <Board>/); assert.match(says('<Calendar onChange! />'), /^Changing this field/); assert.match(says('<CommandInput onSelect! />'), /^Changing this field/); assert.match(says('<BoxPrimitive.Root onValueChange! />'), /^Using <Box>/);
});

test('a link to a place on the page is no page', ({ app, scan }) => {
  const dead = (router, use) => { app({ 'src/App.tsx': `import { ${router} as Router, Routes, Route, Link } from 'react-router-dom';\nexport const App = () => <Router><Link to="/a">A</Link><button onClick={() => fetch('/api/x', { method: 'POST' }).catch(() => alert('No'))}>Go</button>${use}<Routes><Route path="/a" element={<p>a</p>} /><Route path="/b" element={<p>b</p>} /><Route path="/c" element={<p>c</p>} /></Routes></Router>;` }, { react: '19', 'react-router-dom': '6' }); return scan().findings.filter((f) => f.kind === 'link').length; };
  assert.equal(dead('BrowserRouter', '<a href="#/a/zed">Z</a>'), 0); assert.equal(dead('HashRouter', '<a href="#/a/zed">Z</a>'), 1); assert.equal(dead('BrowserRouter', '<Link to="/zed">Z</Link>'), 1);
});

test('a component drawn alone has the functions that every place gives it', ({ app, scan }) => {
  const rail = "export function Rail({ onSend }) { const go = async () => { if (onSend) { onSend('x'); return; } try { await fetch('/api/x', { method: 'POST' }); } catch {} }; return <button onClick={go}>Send</button>; }";
  const silent = (other = '', use = '', page = '') => { app({ 'src/Rail.tsx': rail, 'src/Page.tsx': `import { Rail } from './Rail';\nexport const Page = () => <main><Rail onSend={async (p) => { try { const r = await fetch('/api/p', { method: 'POST', body: p }); if (!r.ok) throw 1; } catch { alert('No'); } }} />${page}</main>;`, 'src/Other.tsx': `import { Rail } from './Rail'; ${use}\nexport const Other = () => <main><p>Other</p>${other}</main>;` }, { react: '19', kit: '1' }); return scan().findings.some((f) => f.kind === 'quiet' && f.file === 'src/Rail.tsx'); };
  assert.equal(silent(), false);
  assert.equal(silent('<Rail />'), true); assert.equal(silent('<Side />', "import { Rail as Side } from './Rail';"), true); assert.equal(silent('<Kit.Rail />', "import * as Kit from './Rail';"), true); // drawn without it
  const paged = (files, deps) => { app({ 'src/Rail.tsx': rail, 'src/Page.tsx': "import { Rail } from './Rail';\nexport const Page = () => <Rail onSend={(p) => console.log(p)} />;", ...files }, { react: '19', ...deps }); return scan().findings.some((f) => f.kind === 'quiet' && f.file === 'src/Rail.tsx'); };
  assert.equal(paged({ 'src/kit/index.ts': "export { Rail as default } from '../Rail';", 'src/Late.tsx': "import { lazy } from 'react'; const Late = lazy(() => import('./kit')); export const App = () => <Late />;" }), true); // a router draws it, through a file that only passes it on
  assert.equal(paged({ 'app/s/page.tsx': "export { Rail as default } from '../../src/Rail';" }, { next: '15' }), true);
  for (const use of ["import * as Kit from './Rail'; import { show } from 'kit'; show(Kit);", "import * as Kit from './Rail'; import { show } from 'kit'; show(Kit.Rail);", "import { show } from 'kit'; export const open = () => show(Rail);", "import { withAuth } from 'kit'; export default withAuth(Rail);", 'export const steps = [Rail];', 'export const kinds = { rail: Rail as any };', 'const Again = Rail;', "const Late = lazy(() => import('./Rail'));"]) assert.equal(silent('', use), true, use); // handed on: who draws it, and with what, is not to be seen
});

test('a button is named as it is drawn when it sends', ({ app, scan }) => {
  app("import { useState, useEffect } from 'react';\nexport function Cup({ cup, go }) { return <button onClick={async () => { if (cup.active) { go('/cups'); return; } await fetch('/api/cup', { method: 'PUT' }); }}>{cup.active ? 'Update cup' : 'Activate cup'}</button>; }");
  assert.match(only(scan().findings, 'quiet').says, /“Activate cup”/);
});

test('a picture made smaller on the device asks no server', ({ app, scan }) => {
  app("import shrink from 'browser-image-compression';\nexport const Photo = ({ onPick }) => <input type=\"file\" onChange={async (e) => { try { const f = await shrink(e.target.files[0], {}); onPick(await shrink.getDataUrlFromFile(f)); } catch (x) { console.error(x); } }} />;\nexport const Go = () => <button onClick={async () => { try { await fetch('/api/go', { method: 'POST' }); } catch { alert('No'); } }}>Go</button>;", { react: '19', 'browser-image-compression': '2' });
  const s = scan(); assert.equal(s.read.asks, 1); assert.deepEqual(s.findings.filter((f) => !/Go/.test(f.says)), []);
});

test('the page of findings says where it is written, and the feature stands before the shared button', ({ app, run, put }) => {
  put('src/ui/Button.tsx', 'export const Button = ({ onClick, children }) => <button onClick={async () => { await onClick(); }}>{children}</button>;');
  app({ 'src/Cup.tsx': "import { Button } from './ui/Button';\nexport const Cup = () => <Button onClick={() => fetch('/api/cup', { method: 'DELETE' })}>Delete cup</Button>;" });
  const said = run('--html', 'out.html'); assert.match(said.stderr, /The page is in out\.html/); assert.doesNotMatch(run().stderr, /page/);
  const used = said.stdout.indexOf('Used at'); if (used > 0) assert.ok(used < said.stdout.indexOf('src/', said.stdout.indexOf('\n', used)));
});

test('a service client called where no screen leads is counted, and named as not followed', ({ app, scan }) => {
  app({ 'src/rpc.ts': "import { createClient } from '@connectrpc/connect'; import { CupService } from './gen/cup_pb'; export const cups = createClient(CupService, {});", 'src/Cup.tsx': `import { useState } from 'react'; import { cups } from './rpc';
export const forget = async () => { await cups.deleteCup({ id: 1 }); };
export function Cup() { const [bad, setBad] = useState(false); return <>{bad && <p>Could not save it.</p>}<button onClick={async () => { try { await cups.saveCup({ id: 1 }); } catch { setBad(true); } }}>Save</button></>; }` }, { react: '19', '@connectrpc/connect': '2' });
  const s = scan(); assert.deepEqual([s.read.asks, s.read.followed, s.findings.length], [2, 1, 0]); assert.match(s.unsure[0].where[0], /Cup\.tsx:2$/);
});

test('what a file hangs on a component for good stays there', ({ app }) => {
  only(app(`const Menu = ({ children }) => <div>{children}</div>;
Menu.Item = ({ id }) => <button onClick={async () => { try { await fetch('/api/x/' + id, { method: 'DELETE' }); } catch (e) { console.error(e); } }}>Delete</button>;
export const Page = () => <Menu><Menu.Item id={1} /></Menu>;`, { react: '19' }), 'quiet');
});

test('a read before the write whose answer nobody looks at is not the fault', ({ app, scan }) => {
  const send = (after, read = "await fetch('/api/token');") => `import { useState } from 'react'; import { toast } from 'sonner';
export function Cup() { const [bad, setBad] = useState(''); return <>{bad && <p role="alert">{bad}</p>}<button onClick={async () => { setBad(''); try {
  ${read} ${after} toast.success('Saved'); } catch (e) { setBad('Could not save'); } }}>Save</button></>; }`;
  app(send("const r = await fetch('/api/cup', { method: 'POST' }); if (!r.ok) throw new Error('no');"), { react: '19', sonner: '1' }); assert.deepEqual(scan().findings, []);
  const write = (a = "'/api/cup'", more = '') => `const r = await fetch(${a}, { method: 'POST'${more} }); if (!r.ok) throw new Error('no');`;
  for (const used of [write("'/api/cup'", ', body: list.id'), write('`/api/cup/${list.id}`'), write("'/api/cup'", ", headers: { 'X-Token': list.token }"), `localStorage.setItem('list', list.id); ${write()}`, `await navigator.clipboard.writeText(list.id).catch(() => {}); ${write()}`]) {
    app(send(used, "const list = await (await fetch('/api/token')).json();"), { react: '19', sonner: '1' }); assert.ok(scan().findings.some((f) => f.kind === 'done'), used); // what it says is used
  }
  for (const kept of ["window.last = await fetch('/api/token');", "await fetch('/api/token').then((r) => { window.last = r; });", "const t = await fetch('/api/token'); window.keep(t);"]) { app(send(write(), kept), { react: '19', sonner: '1' }); assert.ok(scan().findings.some((f) => f.kind === 'done'), kept); } // or may be
  app(send(write(), "await fetch('/api/token').then(() => undefined).catch(() => { throw new Error('no'); });"), { react: '19', sonner: '1' }); assert.deepEqual(scan().findings, []);
  for (const said of ["await fetch('/api/token'); toast.success('Cleared');", "await fetch('/api/token').then(() => { toast.success('Sent'); });", "const ok = await fetch('/api/token').then(() => true).catch(() => false); setBad(ok ? 'Ready' : 'Not ready');"]) { app(send(write(), said), { react: '19', sonner: '1' }); assert.ok(scan().findings.some((f) => f.kind === 'done'), said); } // the screen says that the read went well
  const by = (after) => send(after).replace('Cup() {', 'Cup({ id, onStatus }) {'); // no write is surely sent, or it is one that is never judged, or the parent may have told
  for (const after of ["await fetch('/api/track', { method: 'POST' });", "fetch('/api/cup', { method: 'POST', keepalive: true });", `if (id) { ${write()} }`, `if (!id) { toast.success('Done'); return; } ${write()}`, `onStatus('Refreshed'); ${write()}`]) { app(by(after), { react: '19', sonner: '1' }); assert.equal(scan().findings.length, 1, after); }
  app({ 'src/App.tsx': `import { useState } from 'react'; import { useDispatch, useSelector } from 'react-redux'; import { toast } from 'sonner'; import { setNotice } from './notice';
export function Cup() { const dispatch = useDispatch(); const text = useSelector((s) => s.notice.text); const [bad, setBad] = useState(''); return <>{text && <p>{text}</p>}{bad && <p role="alert">{bad}</p>}<button onClick={async () => { setBad(''); try {
  await fetch('/api/token'); dispatch(setNotice('Refreshed')); ${write()} toast.success('Saved'); } catch (e) { setBad('Could not save'); } }}>Save</button></>; }`, 'src/notice.ts': `import { createSlice } from '@reduxjs/toolkit';
const notice = createSlice({ name: 'notice', initialState: { text: '' }, reducers: { setNotice: (s, a) => { s.text = a.payload; } } }); export const { setNotice } = notice.actions; export default notice.reducer;` }, { react: '19', sonner: '1', 'react-redux': '9', '@reduxjs/toolkit': '2' }); assert.equal(scan().findings.length, 1); // the store may tell
  for (const [how, call] of [["import { useDispatch } from 'react-redux'; const useSend = useDispatch.withTypes<any>();", "useSend()"], ["import { useNotify } from 'react-admin';", "useNotify()"]]) { app(by(`tell({ text: 'Refreshed' }); ${write()}`).replace("from 'sonner';", `from 'sonner'; ${how}`).replace('return <>', `const tell = ${call}; return <>`), { react: '19', sonner: '1', 'react-redux': '9', 'react-admin': '5' }); assert.equal(scan().findings.length, 1, how); }
  app(send(`const xsrf = document.cookie.split(';').map((c) => c.trim().split('=')).find((c) => c[0] === 'x')?.slice(1).join('='); ${write("'/api/cup'", ", headers: { 'X-Token': xsrf }")}`), { react: '19', sonner: '1' }); assert.deepEqual(scan().findings, []); // the token is read from its cookie
  app(send("await fetch('/api/cup', { method: 'POST' });"), { react: '19', sonner: '1' }); assert.deepEqual(scan().findings.map((f) => f.kind), ['done']); // the write itself still counts
});

test('bad input: no folder, an unknown option', ({ put, run }) => {
  put('a.txt', '');
  for (const args of [['--nope'], ['--html'], ['--html', 'no/such/folder/out.html'], ['--html', '.'], ['--html', 'a.txt/out.html'], ['--html', 'a.txt/sub/out.html'], ['--top', 'x'], ['two']]) assert.equal(run(...args).status, 2, args.join(' '));
  assert.equal(spawnSync('node', [SCRIPT, '/no/such/folder']).status, 2);
  const help = spawnSync('node', [SCRIPT, '--help'], { encoding: 'utf8' }); assert.equal(help.status, 0); assert.match(help.stdout, /^usage: flowchad \[folder\]/);
});

test('it runs with nothing but its own folder, on the folder it stands in, and says what it says of a named one', ({ app, dir, run }) => {
  app("export const Cup = () => <button onClick={async () => { await fetch('/api/cup', { method: 'DELETE' }); }}>Delete cup</button>;", { react: '19' });
  const alone = fs.mkdtempSync(path.join(os.tmpdir(), 'scan-alone-')); fs.cpSync(path.dirname(SCRIPT), path.join(alone, 'flow-scan', 'scripts'), { recursive: true });
  const named = run(); const here = spawnSync('node', [path.join(alone, 'flow-scan', 'scripts', 'scan.mjs')], { cwd: dir, encoding: 'utf8' });
  assert.match(here.stderr, /^Reading the source\. [^\n]+\n$/); assert.equal(here.stdout, named.stdout); assert.match(here.stdout, /Delete cup/); fs.rmSync(alone, { recursive: true });
});

test('the page loads nothing, and what came from the repository is text', ({ app, dir, run }) => {
  app("export const Bad = () => <button title='</pre><script>alert(1)</script>' onClick={async () => { try { const r = await fetch('/api/\"><img src=x>', { method: 'POST' }); if (!r.ok) throw 1; } catch {} }}>{'<img src=x onerror=alert(1)>'}</button>;");
  assert.equal(run('--html', 'out.html').status, 0);
  const html = fs.readFileSync(path.join(dir, 'out.html'), 'utf8');
  assert.doesNotMatch(html, /<(?:script|img|link|iframe)\b/i); assert.match(html, /&lt;img src=x onerror/);
  assert.match(html, /default-src 'none'/); assert.match(html, /prefers-color-scheme: dark/); assert.match(html, /width=device-width/);
});

test('nothing of the repository is run, and two scans say the same', ({ app, run, dir }) => {
  app("require('fs').writeFileSync('ran', 'x');\nexport const A = () => <button onClick={async () => { try { await fetch('/api/x', { method: 'POST' }); } catch {} }}>Go</button>;");
  assert.equal(run('--json').stdout, run('--json').stdout); assert.equal(fs.existsSync(path.join(dir, 'ran')), false);
});

test('the parser is the file its note says it is', () => {
  const dir = path.join(SKILL, 'scripts/vendor'); const note = fs.readFileSync(path.join(dir, 'README.md'), 'utf8');
  const sum = crypto.createHash('sha256').update(fs.readFileSync(path.join(dir, 'babel-parser.cjs'))).digest('hex');
  assert.ok(note.includes(sum), `sha256 ${sum} is not in vendor/README.md`);
  assert.match(fs.readFileSync(path.join(dir, 'babel-parser.LICENSE'), 'utf8'), /MIT|Permission is hereby granted/);
});

console.log(`share done, of ${nth}`); process.exitCode = failures ? 1 : 0;
