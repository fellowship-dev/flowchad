// library.mjs — what the machine knows about code outside the repository: the
// browser, React and Preact, the request libraries, the stores. A call nobody
// here knows is noted as unknown and never taken for an answer.
import { spot, visit } from './source.mjs';
import { way, BROKEN, ERROR, FALSE, HINGE, NULL, PENDING, Paused, TRUE, Thrown, UNDEF, arr, bool, brief, called, fail, isFn, isLit, kindOf, lit, native, obj, ok, sym } from './machine.mjs';

export const last = (id) => id.replace(/\([^]*$/, '').split(/[.:]/).pop();
const cut = (s) => brief(s, 160);

// Said to nobody on the screen.
export const QUIET = /^(?:console|Sentry|posthog|analytics|logger|log|Math|JSON|performance|crypto|localStorage|sessionStorage|Intl|Reflect|Symbol|process|indexedDB|caches)\b/;
const QUIET_CALL = /^(?:capture\w*|log\w*|track\w*|report(?:Error|Exception|Event|WebVitals)?|record\w*|warn|debug|info|trace|identify|preventDefault|stopPropagation|stopImmediatePropagation|abort|focus|blur|select|setSelectionRange|scroll\w*|invalidate\w*|refetch\w*|refresh\w*|prefetch\w*|cancelQueries|removeQueries|resetQueries|cancel|clear(?:Timeout|Interval|Errors|Cache)|cancelAnimationFrame|add|delete|set|has|get|clear|subscribe|unsubscribe|on|off|emit|send(?:Beacon|Event)|removeEventListener|observe|unobserve|disconnect|revokeObjectURL|createObjectURL|getItem|setItem|removeItem|now|toISOString|getTime|format\w*|parse\w*|stringify|is[A-Z]\w*|has[A-Z]\w*|to[A-Z]\w*|get[A-Z]\w*|from\w*|cn|clsx|cx|cva|t|z|assign|freeze|keys|values|entries|matches|contains|closest|test|exec|match|replaceAll|append|noop|flush\w*|memoize|random\w*|uuid\w*|nanoid|decode\w*|encode\w*|btoa|atob|Number|String|Boolean|BigInt|Symbol|parseInt|parseFloat|isNaN|next|return|register\w*|start|stop|vibrate|requestSubmit|play|pause|getContext|setPointerCapture|releasePointerCapture|digest|sign|verify|safeParse|pick|omit|uniq\w*|groupBy|sortBy|debounce|throttle|sleep|delay|wait)$/;
const HANDS_ON = /^(?:emit|add|set|next|append|send\w*|register\w*|start|return)$/; // quiet, unless it is the failure that is handed on
const TELLS = /toast|snack|notif|\balert$|^message$|banner|announce|showError|setError$|setFormError|addError|error$|^fail$|handleError|onError$/i;
const GOES = /^(?:navigate|push|redirect|reload|goto|assign|back|forward|navigateTo|signOut|logout)$/i;
const LISTEN = /^(?:click|dblclick|submit|keydown|keyup|keypress|change|input|pointerdown|mousedown|touchstart|touchend)$/;
export const READS = /^(?:get|head|query|fetch|list|find|read|search|load|select)/i;
// What a call into code that is not here has to be named, to be taken for one that asks a server; it also has to be
// waited for, or to change something on a client (`api.user.remove(id)`).
export const REMOTE = /^(?!removeDefault$)(?:create|add|update|edit|delete|remove|destroy|save|upsert|insert|patch|put|post|send|submit|mutate|query|fetch|list|load|find|search|get|upload|invite|revoke|cancel|publish|archive|invoke|sign(?:In|Out|Up)|login|logout)(?:[A-Z]\w*)?$/;

const TOAST_LIBS = /^(?:sonner|react-hot-toast|react-toastify|notistack|@radix-ui\/react-toast|react-hot-toast\/headless|burnt|goey-toast|vaul-toast)/;
const STORE = /^zustand(?:\/|$)/;

// ---------- imports from packages ----------

export function external(m, spec, name) {
  if (name === '*' || name === 'default') {
    if (/^(?:react|preact|preact\/hooks|preact\/compat|react-dom|react-dom\/client)$/.test(spec)) return { k: 'lib', spec };
    if (spec === 'axios') return client('axios', 'axios');
    if (spec === 'swr') return native('useSWR', (a, node) => swr(m, a, node));
    if (spec === 'swr/mutation') return native('useSWRMutation', (a, node) => { const r = mutation(m, obj({ mutationFn: a[1] ?? UNDEF }), node); r.props.set('trigger', r.props.get('mutateAsync')); r.props.set('isMutating', r.props.get('isPending')); return r; });
    if (/^(?:ky|got|ofetch|wretch|superagent|redaxios|node-fetch|cross-fetch)$/.test(spec)) return client('plain', spec);
    if (spec === 'next/dynamic' || spec === '@loadable/component') return native('lazy', (a, node) => lazy(m, a[0], node));
    if (STORE.test(spec)) return store(m);
    if (name === '*') return { k: 'lib', spec };
  }
  const known = fromLib(m, spec, name);
  if (known) return known;
  return sym(`${spec}:${name}`, /^[A-Z]/.test(name) || isLibFn(name) ? { t: true } : undefined);
}
const isLibFn = (n) => /^(?:use|create|with)[A-Z]/.test(n);

function fromLib(m, spec, name) {
  if (/^(?:react|preact(?:\/hooks|\/compat)?|react-dom(?:\/client)?)$/.test(spec)) return react(m, name);
  if (/^@preact\/signals(?:-react|-core)?(?:\/runtime)?$/.test(spec)) return signals(m, name);
  if (/^@tanstack\/(?:react|preact)-(?:start|router)(?:\/|$)|^@tanstack\/start/.test(spec)) {
    if (name === 'createServerFn') return native(name, ([o]) => ({ k: 'builder', write: isLit(o?.k === 'obj' ? m.get(o, 'method') : UNDEF, 'POST') }));
    if (name === 'useServerFn') return native(name, ([f]) => f);
  }
  if (name === 'useNavigate' || name === 'useRouter') return native(name, () => router(m));
  if (name === 'redirect') return native(name, (a, node) => { m.note('go', { key: 'redirect', val: a[0] ?? UNDEF, node }); return sym('redirect', { t: true }); });
  if (/^@tanstack\/(?:react-query|query-core|preact-query|react-query-persist-client)|^@apollo\/client|^@trpc\/|^urql$|^react-query$/.test(spec)) return queries(m, spec, name);
  const again = native('mutate', (a, node) => (isFn(a[1]) ? m.later(false, () => m.callValue(a[1], [UNDEF], node, null)) : a[1]?.k === 'promise' ? a[1] : ok(UNDEF))); // a key alone asks the screens that show it to look again
  if (spec === 'swr' && name === 'useSWRConfig') return native(name, () => obj({ mutate: again, cache: sym('swr cache', { t: true }) }));
  if (spec === 'swr' || spec === 'swr/infinite') return name === 'mutate' ? again : native(name, (a, node) => swr(m, a, node));
  if (STORE.test(spec)) return /^create(?:WithEqualityFn|Store)?$/.test(name) ? store(m) : native(name, ([f]) => f ?? UNDEF);
  if (spec.startsWith('jotai')) {
    if (name === 'atom') return native(name, ([init = NULL], node) => (init.k === 'fn' ? sym(`atom@${spot(node)}`) : { k: 'atom', slot: Object.assign(m.stateSlot(spot(node), m.naming, init), { shared: true }) }));
    const set = (a) => native('set', ([v = UNDEF], node) => { if (a.k === 'atom') m.setState(a.slot, isFn(v) ? m.callValue(v, [m.readState(a.slot)], node, null) : v, node); else m.note('unknown', { name: 'set', node }); return UNDEF; });
    const read = (a) => (a.k === 'atom' ? m.readState(a.slot) : sym(`value of ${m.ser(a)}`));
    if (name === 'useAtom') return native(name, ([a]) => arr([read(a), set(a)]));
    if (name === 'useAtomValue') return native(name, ([a]) => read(a));
    if (name === 'useSetAtom') return native(name, ([a]) => set(a));
  }
  if (TOAST_LIBS.test(spec) && name !== 'Toaster' && !/^[A-Z]/.test(name)) return sym(`${spec}:toast.${name}`, { t: true, toast: true });
  if (/^(?:react-i18next|next-i18next|next-intl|i18next|use-intl)(?:\/|$)/.test(spec)) {
    if (name === 'useTranslation') return native(name, ([part, o]) => { const t = translate(m, part, o?.k === 'obj' ? m.get(o, 'keyPrefix') : UNDEF); return obj({ t, i18n: sym('i18next:i18n', { t: true }), ready: TRUE, 0: t, 1: sym('i18next:i18n', { t: true }) }); });
    if (name === 'useTranslations') return native(name, ([part]) => translate(m, UNDEF, part));
    if (name === 'getTranslations') return native(name, ([o]) => ok(translate(m, UNDEF, o?.k === 'obj' ? m.get(o, 'namespace') : o)));
    if (name === 't') return translate(m);
  }
  // TanStack Table draws nothing itself: `flexRender`, or `<FlexRender cell={cell} />`, is asked for each cell, and which column it is of nobody knows, so it draws them all.
  if (/^@tanstack\/(?:react|preact)-table$/.test(spec)) {
    if (name === 'useReactTable' || name === 'useTable') return native(name, ([o], node) => { const frame = m.frames.at(-1); if (frame && o?.k === 'obj') (frame.columns ||= []).push(opt(m, o, 'columns')); return sym(`${spec}:${name}@${spot(node)}`, { t: true }); });
    if (name === 'flexRender') return native(name, ([x = UNDEF, given = UNDEF], node) => { const part = x.k === 'sym' && x.id.match(/\.(cell|header|footer)$/)?.[1]; return part ? cellsOf(m, part, given, node) : m.cell(x, [given], node); });
    if (name === 'FlexRender') return { ...native(name, () => NULL), draws: true }; // see tableCells
    if (name === 'createColumnHelper') return native(name, () => obj({ accessor: native('accessor', ([, o = obj()]) => o), ...Object.fromEntries(['display', 'group', 'columns'].map((n) => [n, native(n, ([o = obj()]) => o)])) }, { open: true, id: `${spec}:helper` }));
  }
  if (/^(?:@ai-sdk\/react|ai\/react)$/.test(spec) && name === 'useChat') return native(name, ([o = obj()], node) => chat(m, m.settle(o), node));
  if (/^react-hook-form$/.test(spec) && name === 'useForm') return native(name, (a, node) => hookForm(m, a[0], node));
  if (/^@tanstack\/react-form/.test(spec) && name === 'useForm') return native(name, ([o], node) => { const f = obj({}, { open: true, id: `form@${spot(node)}` }); f.props.set('handleSubmit', { v: native('handleSubmit', (a, at) => submitting(m, () => { const s = o?.k === 'obj' ? m.get(o, 'onSubmit') : UNDEF; const seed = m.fresh && o.props.has('defaultValues') ? opt(m, o, 'defaultValues') : null; if (seed) m.seeds.push(seed); return isFn(s) ? m.callValue(s, [obj({ value: seed || sym('the form', { t: true }), formApi: f })], at, null) : UNDEF; })) }); return f; });
  if (spec === 'formik' && name === 'useFormik') return native(name, ([o], node) => formik(m, o, node));
  // A service client made from a definition: every method of it asks the server.
  if ((/^@connectrpc\/connect$|^@bufbuild\/connect$/.test(spec) && /^create(?:Promise|Callback)?Client$/.test(name)) || (/^nice-grpc(?:-web)?$/.test(spec) && name === 'createClient')) return native(name, (a) => client('rpc', 'rpc', mayTell(m, a)));
  if (/^nice-grpc(?:-web)?$/.test(spec) && name === 'createClientFactory') { const factory = (made) => obj({ create: native('create', (a) => client('rpc', 'rpc', made || mayTell(m, a))), use: native('use', (a) => factory(made || mayTell(m, a))) }); return native(name, () => factory(false)); }
  if (/^firebase\//.test(spec) && /^(?:get|add|set|update|delete|sign|create|send|upload|run|write)/.test(name) && !/^(?:getFirestore|getAuth|getStorage|getAnalytics|getFunctions|getApp|getDatabase)/.test(name)) return native(name, (a, node) => m.request({ node, what: name, write: !READS.test(name) }));
  if (/^@supabase\//.test(spec) && /^create\w*Client$/.test(name)) return native(name, () => client('supabase', 'supabase'));
  if (/^better-auth\//.test(spec) && name === 'createAuthClient') return native(name, ([o]) => { const c = client('auth', 'auth'); if (o?.k === 'obj') { c.options = opt(m, o, 'fetchOptions'); c.made.v = [...o.props].some(([n, s]) => n !== 'fetchOptions' && mayTell(m, m.readSlot(s))); } return c; });
  if (spec === 'hono/client' && name === 'hc') return native(name, (a) => client('hono', 'api', mayTell(m, a)));
  if (spec === 'openapi-fetch' || (spec === 'graphql-request' && /client/i.test(name))) return native(name, (a) => client('plain', spec, mayTell(m, a)));
  if (/^axios$/.test(spec) && name === 'isAxiosError') return null;
  if (/^(?:ky|ofetch)$/.test(spec)) return client('plain', spec);
  if (name === 'createPortal') return native(name, ([x = NULL]) => x);
  if (/^@base-ui(?:-components)?\/react(?:\/|$)/.test(spec)) {
    if (name === 'useRender') return native(name, ([o = UNDEF], node) => rendered(m, m.settle(o), node));
    if (name === 'mergeProps') return native(name, (a, node) => merged(m, a, node));
  }
  if (spec === '@reduxjs/toolkit') {
    if (name === 'createAsyncThunk') return native(name, ([type = UNDEF, make = UNDEF, o = UNDEF], node) => asyncThunk(m, type.k === 'lit' ? String(type.v) : m.ser(type), make, o, node));
    if (name === 'createSlice') return native(name, ([o = UNDEF], node) => slice(m, o, node));
    if (name === 'createAction') return native(name, ([type = UNDEF]) => (type.k === 'lit' ? action(String(type.v)) : sym(`createAction(${cut(m.ser(type))})`)));
    if (/^is(?:Rejected|RejectedWithValue|Fulfilled|Pending|AnyOf|AllOf)$/.test(name)) return native(name, (a) => matcher(m, name, a));
  }
  if (/^(?:react-redux)$/.test(spec)) {
    if (name === 'useDispatch') return native(name, () => dispatcher(m));
    if (name === 'useSelector') return native(name, ([f]) => sym(`store ${f?.node ? spot(f.node) : m.ser(f)}`));
  }
  // next-auth: signIn leaves the page, for its own error page when it fails, unless it is told not to; then what went wrong comes back.
  if (spec === 'next-auth/react' && name === 'signIn') return native(name, (a, node) => {
    if (a[1]?.k !== 'obj' || !isLit(opt(m, a[1], 'redirect'), false)) return m.then(m.request({ node, what: name, write: true, value: TRUE, none: TRUE, err: FALSE }), native('left', ([v]) => { const e = { key: name, name: 'the error page of next-auth', val: UNDEF, args: [], node }; if (!isLit(v, true)) m.note('tell', e); m.note('go', { ...e }); return UNDEF; }), null);
    const end = (good) => obj({ ok: bool(good), error: good ? NULL : ERROR, status: good ? lit(200) : BROKEN, url: good ? sym('url', { t: true }) : NULL });
    return m.request({ node, what: name, write: true, value: end(true), none: end(true), err: end(false) });
  });
  if (spec === 'next-auth/react' && name === 'signOut') return native(name, (a, node) => m.request({ node, what: name, write: true }));
  return null;
}

// Base UI draws a tag through a hook: `useRender({ defaultTagName: 'button', props })`, or as the tag or the function in `render`.
function rendered(m, o, node) {
  const get = (n) => m.settle(opt(m, o, n)); if (isLit(get('enabled'), false)) return NULL;
  const props = get('props'); const tag = get('defaultTagName'); const name = tag.k === 'lit' && tag.v ? tag.v : 'div';
  const as = (r) => {
    if (r.k === 'cond') return m.either(r.c, as(r.a), as(r.b)); if (isFn(r)) return m.callValue(r, [props, get('state')], node, null);
    const el = r.k === 'jsx' ? r : { k: 'jsx', node, by: m.maker, type: lit(name), name, props: new Map(), children: [] };
    const own = obj({}, el.props.has('...') ? { open: true, id: m.ser(el.props.get('...')) } : {}); for (const [n, v] of el.props) if (n !== '...') own.props.set(n, { v });
    const all = merged(m, [...(el !== r && name === 'button' ? [obj({ type: lit('button') })] : []), props, own], node); const out = new Map([...all.props].map(([n, s]) => [n, s.v])); if (all.open) out.set('...', sym(all.id));
    return { ...el, props: out, children: el.children.length || !out.has('children') ? el.children : [out.get('children')] };
  };
  return as(get('render'));
}
// Its `mergeProps`: the later wins, but of two handlers both run, the later one first.
function merged(m, all, node) {
  const out = obj({});
  for (const p of all.map((x) => m.settle(x))) {
    if (p.k !== 'lit' && (p.k !== 'obj' || p.open)) Object.assign(out, { open: true, id: p.id || m.ser(p) });
    if (p.k === 'obj') for (const [n, s] of p.props) {
      let v = m.readSlot(s); const was = out.props.get(n)?.v;
      if (/^on[A-Z]/.test(n) && was && was.k !== 'lit') { const last = v; v = v.k === 'lit' ? was : Object.assign(native(n, (a, at) => { const kept = { v: lit(false) }; const e = a[0]?.k === 'sym' ? obj({ preventBaseUIHandler: native('preventBaseUIHandler', () => { m.write(kept, lit(true)); return UNDEF; }) }, { open: true, id: a[0].id }) : a[0]; const r = m.callValue(last, [e, ...a.slice(1)], at, null); if (m.truth(m.readSlot(kept)) !== true) m.callValue(was, a, at, null); return r; }), { node: [last.node, was.node].find((x) => x && x.mod !== node?.mod) || last.node || was.node || node, with: [last, was].map((x) => `|${x.node?.mod ? `${x.node.mod.file}:${x.node.start}${x.with || ''}` : m.ser(x)}`).join('') }); }
      out.props.set(n, { v });
    }
  }
  return out;
}

// What every column of the table at hand draws there: its `cell`, `header` or `footer`.
function cellsOf(m, part, given, node) {
  const each = (v) => { v = v && m.settle(v); return v?.k === 'arr' ? v.items.flatMap(each) : v?.k === 'spread' ? each(v.v) : v?.k === 'cond' ? [...each(v.a), ...each(v.b)] : v?.k === 'obj' ? [m.get(v, part), ...(v.props.has('columns') ? each(m.get(v, 'columns')) : [])] : []; };
  return arr((m.frames.findLast((f) => f.columns)?.columns || []).flatMap(each).filter((f) => isFn(f) || f?.k === 'jsx' || f?.k === 'lit').map((f) => m.cell(f, [given], node)));
}
// `<FlexRender cell={cell} />`, imported or taken from the table.
export function tableCells(m, props, node) { const part = ['cell', 'header', 'footer'].find((n) => props.props.has(n)); return part ? cellsOf(m, part, sym(`the ${part}`, { t: true }), node) : NULL; }
function dispatcher(m) { // `dispatch(c ? one() : other())` is followed down both sides
  const d = native('dispatch', ([a = UNDEF], node) => { a = m.settle(a); return a.k === 'cond' ? m.choose(a.c, () => d.call([a.a], node), () => d.call([a.b], node)) : a.k === 'fn' || a.thunk ? m.callValue(a, [d, native('getState', () => sym('store'))], node, null) : (SHOWS.test(typeOf(a) || '') ? m.note('tell', { name: typeOf(a), args: [a.props.get('payload')?.v ?? a], node }) : m.note('unknown', { name: 'dispatch', args: [a], node }), sym(`dispatched ${cut(m.ser(a))}`)); });
  return d;
}
// Redux Toolkit. What createAsyncThunk makes, dispatched, runs its payload creator. The promise dispatch gives back
// always resolves, to the rejected action when that failed; only `.unwrap()` rejects. A slice that reduces the rejected
// action keeps the failure in the store, for screens to read; which screen does, the scan does not follow. A `condition`
// is read as a guard against a second send while the first is under way only when it reads the loading state through
// `getState()`; any other is noted, for a doubt where a second press would send again. The first is taken as sent.
// An action whose type says that it shows a message: `@message/create`, `toast/show`, `ADD_NOTIFICATION`.
const SHOWS = /(?:^|[@/:_-])(?:toast|snackbar|alert|notification|message|flash|banner)s?(?:[/:_-](?:show|add|push|create|open|display|enqueue|set|error)\w*)$|(?:show|add|push|enqueue|open|display)_?(?:toast|snackbar|alert|notification|message|error)$/i;
const typeOf = (a) => { const t = a?.k === 'obj' ? a.props.get('type')?.v : null; return t?.k === 'lit' ? t.v : null; };
const action = (type) => { const a = native(type, ([payload = UNDEF]) => obj({ type: lit(type), payload })); a.action = type; a.props = new Map([['type', { v: lit(type) }], ['match', { v: native('match', ([x]) => { const t = typeOf(x); return t === null ? sym(`is ${type}`, { bool: true }) : bool(t === type); }) }]]); return a; };
// isRejected(save), isAnyOf(a, b) and the like: a predicate on an action's type, unknown when that is not known.
function matcher(m, name, args) {
  const [, kind] = name.match(/^is(Rejected|Fulfilled|Pending|AnyOf|AllOf)/); const status = kind.toLowerCase();
  return native(name, ([x = UNDEF], node) => {
    if (kind === 'AnyOf' || kind === 'AllOf') { const all = args.map((f) => (f.action ? (typeOf(x) === null ? undefined : typeOf(x) === f.action) : isFn(f) ? m.truth(m.callValue(f, [x], node, null)) : undefined));
      if (kind === 'AnyOf' ? all.includes(true) : all.length && all.every((t) => t === true)) return TRUE; if (kind === 'AnyOf' ? all.every((t) => t === false) : all.includes(false)) return FALSE; return sym(`${name}(…)`, { bool: true }); }
    const t = typeOf(x); if (t === null) return sym(`${name}(…)`, { bool: true });
    return bool(args.length ? args.some((f) => f.action && t === `${f.action}/${status}`) : t.endsWith(`/${status}`));
  });
}
const LOADING = /loading|pending|inProgress|busy|submitting|fetching/i; // a name; or a status compared with 'loading' or 'pending'
const readsLoading = (f) => { let state = false, loading = false; if (f.k === 'fn' && f.node) visit(f.node, (n) => { if (/CallExpression$/.test(n.type) && /(?:^|\.)getState$/.test(called(n))) state = true; if ((n.type === 'Identifier' && LOADING.test(n.name)) || (n.type === 'StringLiteral' && /^(?:loading|pending)$/i.test(n.value))) loading = true; }); return state && loading; };
function asyncThunk(m, type, make, o, at) {
  const [fulfilled, rejected] = ['fulfilled', 'rejected'].map((s) => action(`${type}/${s}`));
  const cond = opt(m, o, 'condition'); const guarded = isFn(cond) && readsLoading(cond); const unsure = isFn(cond) && !guarded; const busy = { v: false };
  const run = (arg, dispatch, getState, node) => {
    if (unsure) m.note('condition', { node });
    if (guarded && busy.v) return { ...ok(obj({ type: lit(rejected.action), meta: obj({ arg, requestStatus: lit('rejected'), condition: TRUE }) })), unwrap: fail(obj({ name: lit('ConditionError') })) };
    const api = obj({ dispatch, getState, extra: UNDEF, requestId: sym('requestId', { t: true }), signal: sym('signal', { t: true }), rejectWithValue: native('rejectWithValue', ([v = UNDEF]) => obj({ payload: v }, { rejects: true })), fulfillWithValue: native('fulfillWithValue', ([v = UNDEF]) => v) });
    const p = m.later(false, () => (isFn(make) ? m.callValue(make, [arg, api], node, null) : UNDEF));
    if (p.s === 'pending') { if (guarded) m.write(busy, true); return p; }
    const got = m.settle(p.v); const meta = (status) => obj({ arg, requestStatus: lit(status), rejectedWithValue: bool(!!got.rejects) });
    if (p.s === 'ok' && !got.rejects) m.note('fulfilled', { key: fulfilled.action, val: got, node }); // the reducers are given it, whether or not it is the answer
    if (p.s === 'ok' && !got.rejects) return { ...ok(obj({ type: lit(fulfilled.action), payload: p.v, meta: meta('fulfilled') }), p.f), unwrap: ok(p.v, p.f) };
    const payload = got.rejects ? m.get(got, 'payload') : UNDEF;
    const act = obj({ type: lit(rejected.action), payload, error: got.rejects ? obj({ message: lit('Rejected') }) : p.v, meta: meta('rejected') });
    if (reduces(m, act, node, { type, mod: at?.mod })) m.later(true, () => { m.note('unknown', { name: rejected.action, stored: true, node }); return UNDEF; });
    return { ...ok(act, true), unwrap: fail(got.rejects ? payload : p.v) };
  };
  const creator = native(type, ([arg = UNDEF]) => ({ ...native(type, ([dispatch = UNDEF, getState = UNDEF], node) => run(arg, dispatch, getState, node)), thunk: true }));
  creator.action = type; creator.props = new Map([['pending', { v: action(`${type}/pending`) }], ['fulfilled', { v: fulfilled }], ['rejected', { v: rejected }], ['typePrefix', { v: lit(type) }]]);
  return creator;
}
// Whether a slice reduces this thunk's action: by its type, or by a matcher that says yes. A matcher the scan cannot
// settle is taken to say yes only for a thunk its slice is about: one made in the slice's file, or one whose other
// actions it reduces by type. Otherwise one unreadable matcher would hide every failure in the app.
function reduces(m, act, node, thunk) {
  const type = m.get(act, 'type').v;
  return [...m.cases].some((c) => {
    if (typeof c === 'string') return c === type;
    const was = { log: m.log.length, hit: m.hit.v, failed: m.failed.v }; let t;
    try { t = m.truth(m.callValue(c.match, [act], node, null)); } catch (e) { if (!(e instanceof Thrown || e instanceof Paused)) throw e; } finally { m.log.length = was.log; m.hit.v = was.hit; m.failed.v = was.failed; }
    return t === true || (t !== false && (c.about.mod === thunk.mod || c.about.prefixes.has(thunk.type)));
  });
}
// Which action types the slice reduces, and its matchers, in the builder's form or the older object's; and the
// action creators of its own reducers, `${name}/${key}`.
function slice(m, o, node) {
  const extra = opt(m, o, 'extraReducers'); const about = { mod: node?.mod, prefixes: new Set() };
  const add = (type) => { m.cases.add(type); about.prefixes.add(type.replace(/\/[^/]*$/, '')); };
  const keep = (a = UNDEF) => { a = m.settle(a); const type = a.action ?? (a.k === 'lit' ? String(a.v) : null); if (type) add(type); };
  if (isFn(extra)) {
    const b = obj({}); for (const n of ['addCase', 'addMatcher', 'addDefaultCase']) b.props.set(n, { v: native(n, ([a]) => { if (n === 'addCase') keep(a); else if (n === 'addMatcher' && isFn(a)) m.cases.add({ match: a, about }); return b; }) });
    try { m.callValue(extra, [b], node, null); } catch (e) { if (!(e instanceof Thrown || e instanceof Paused)) throw e; }
  } else if (extra.k === 'obj') for (const k of extra.props.keys()) add(k);
  const name = opt(m, o, 'name'); const reducers = opt(m, o, 'reducers');
  const actions = obj(name.k === 'lit' && reducers.k === 'obj' ? Object.fromEntries([...reducers.props.keys()].map((k) => [k, action(`${name.v}/${k}`)])) : {}, { open: !(name.k === 'lit' && reducers.k === 'obj'), id: `slice@${spot(node)}.actions` });
  return obj({ name, actions }, { open: true, id: `slice@${spot(node)}` });
}
const go = (m, name) => native(name, (a, node) => { m.note('go', { key: name, val: a[0] ?? UNDEF, node }); return ok(UNDEF); });
function router(m) {
  const r = go(m, 'navigate');
  r.props = new Map(['push', 'replace', 'back', 'navigate', 'forward'].map((n) => [n, { v: go(m, n) }]).concat(['refresh', 'prefetch', 'invalidate'].map((n) => [n, { v: native(n, () => ok(UNDEF)) }])));
  return r;
}

// ---------- React, Preact and signals ----------

const effect = (m) => (a, node) => { if (isFn(a[0])) m.effects.push({ fn: a[0], node, deps: a[1], frames: m.frames.slice(), contexts: m.contexts.slice(), assume: new Map(m.assume) }); return UNDEF; };
function setter(m, slot) { return slot.setter ||= native(`set ${slot.name || 'state'}`, ([v = UNDEF], node) => { m.setState(slot, isFn(v) ? m.callValue(v, [m.readState(slot)], node, null) : v, node); return UNDEF; }); }
function lazy(m, load) {
  const at = load?.node; let got = null;
  if (!isFn(load)) return sym('lazy', { t: true });
  return { k: 'fn', lazy: true, name: 'Lazy', node: at, env: load.env, props: new Map(), get type() { if (!got) { const p = m.callFn(load, [], at, null); const v = p.k === 'promise' ? p.v : p; got = v.k === 'ns' || v.k === 'obj' ? (m.get(v, 'default').k === 'fn' ? m.get(v, 'default') : v) : v; } return got; } };
}
function react(m, name) {
  switch (name) {
    case 'useState': return native(name, ([init = UNDEF], node) => { const key = m.place(node); const n = m.naming; const slot = m.states.get(key) || m.stateSlot(key, n, isFn(init) ? m.callValue(init, [], node, null) : init); slot.node = node; slot.via = m.hooks(node).pop(); if (m.fresh && !m.fresh.has(slot)) { m.fresh.add(slot); if (slot.v === null) m.write(slot, isFn(init) ? m.callValue(init, [], node, null) : init); } return arr([m.readState(slot), setter(m, slot)]); });
    case 'useReducer': return native(name, ([reduce, init = UNDEF, make], node) => {
      const slot = m.stateSlot(m.place(node), m.naming, isFn(make) ? m.callValue(make, [init], node, null) : init); slot.node = node;
      return arr([m.readState(slot), slot.setter ||= native('dispatch', ([a = UNDEF], at) => { m.setState(slot, isFn(reduce) ? m.callValue(reduce, [m.readState(slot), a], at, null) : sym(`after ${m.ser(a)}`), at); return UNDEF; })]);
    });
    // A ref that starts at null is taken to hold an element, as most do, until the code fills it itself (`unset`).
    case 'useRef': case 'createRef': return native(name, ([init = name === 'useRef' ? UNDEF : NULL], node) => {
      const key = `ref ${m.place(node)}${isFn(init) && init.node ? ` ${spot(init.node)}` : ''}`; /* one component given two functions keeps each in a ref of its own */ if (!m.boxes.has(key)) m.boxes.set(key, obj({ current: isLit(init, null) ? sym(`the element of ${m.naming || 'a ref'}@${spot(node)}`, { unset: true }) : init }, { ref: true }));
      return m.boxes.get(key);
    });
    case 'useMemo': return native(name, ([f], node) => (isFn(f) ? m.callValue(f, [], node, null) : UNDEF));
    case 'useCallback': case 'useEffectEvent': case 'useDeferredValue': return native(name, ([f = UNDEF]) => f);
    case 'useEffect': case 'useLayoutEffect': case 'useInsertionEffect': return native(name, effect(m));
    case 'createContext': return native(name, ([init = UNDEF], node) => { const c = { k: 'context', id: m.naming || spot(node), init }; c.provider = { k: 'provider', ctx: c }; return c; });
    case 'useContext': case 'use': return native(name, ([c = UNDEF]) => {
      if (c.k === 'promise') return m.wait(c);
      if (c.k !== 'context') return sym(`context ${m.ser(c)}`);
      for (let i = m.contexts.length - 1; i >= 0; i--) if (m.contexts[i][0] === c) return m.contexts[i][1];
      return handedDown(m, c) ?? sym(`context ${c.id}`);
    });
    case 'memo': return native(name, ([f = UNDEF]) => f);
    case 'forwardRef': return native(name, ([f = UNDEF]) => f);
    case 'lazy': return native(name, ([f]) => lazy(m, f));
    case 'Fragment': return lit('<>');
    case 'Suspense': case 'StrictMode': case 'Profiler': case 'ViewTransition': return lit('<>');
    case 'createElement': case 'h': case 'cloneElement': return native(name, ([type = UNDEF, p, ...kids], node) => {
      if (name === 'cloneElement') return type;
      const props = new Map(); if (p?.k === 'obj') for (const [n, s] of p.props) props.set(n, m.readSlot(s));
      return { k: 'jsx', node, by: m.maker, type, name: type.k === 'lit' ? type.v : type.name || last(m.ser(type)), props, children: kids.length ? kids : props.has('children') ? [props.get('children')] : [] };
    });
    case 'useId': return native(name, (a, node) => sym(`id@${spot(node)}`, { t: true }));
    case 'useSyncExternalStore': return native(name, (a, node) => sym(`outside store@${spot(node)}`));
    case 'useTransition': return native(name, (a, node) => { const slot = m.stateSlot(`${m.place(node)} pending`, 'isPending', FALSE); return arr([m.readState(slot), native('startTransition', ([f], at) => transition(m, slot, f, at))]); });
    case 'startTransition': return native(name, ([f], node) => transition(m, null, f, node));
    case 'useActionState': case 'useFormState': return native(name, ([f, init = UNDEF], node) => { const s = m.stateSlot(m.place(node), m.naming, init); const p = m.stateSlot(`${m.place(node)} pending`, 'isPending', FALSE); return arr([m.readState(s), native('action', (a, at) => transition(m, p, native('run', () => { const r = isFn(f) ? m.callValue(f, [m.readState(s), ...a], at, null) : UNDEF; if (r.k === 'promise' && r.s === 'ok') m.later(r.f, () => { m.setState(s, r.v, at); return UNDEF; }); return r; }), at)), m.readState(p)]); });
    case 'useOptimistic': return native(name, ([v = UNDEF]) => arr([v, native('setOptimistic', () => UNDEF)]));
    case 'useImperativeHandle': case 'useDebugValue': return native(name, () => UNDEF);
    case 'flushSync': case 'unstable_batchedUpdates': return native(name, ([f], node) => (isFn(f) ? m.callValue(f, [], node, null) : UNDEF));
    case 'createPortal': return native(name, ([x = NULL]) => x);
    case 'preconnect': case 'prefetchDNS': case 'preload': case 'preloadModule': case 'preinit': case 'preinitModule': return native(name, () => UNDEF); // a hint to the browser: nothing is asked, and nothing can fail
    case 'render': case 'hydrate': return native(name, ([x = NULL], node) => { m.mount(x, node); return UNDEF; });
    case 'createRoot': case 'hydrateRoot': return native(name, (a, node) => { if (a[1]) m.mount(a[1], node); return obj({ render: native('render', ([x = NULL], at) => { m.mount(x, at); return UNDEF; }), unmount: native('unmount', () => UNDEF) }); });
    case 'isValidElement': return native(name, ([x]) => bool(x?.k === 'jsx'));
    case 'Children': return sym('Children', { t: true });
    default: return sym(`react:${name}`, { t: true });
  }
}
function transition(m, slot, f, node) {
  if (!isFn(f)) return UNDEF;
  if (slot) m.setState(slot, TRUE, node);
  const p = m.later(false, () => m.callValue(f, [], node, null));
  if (p.s === 'pending') return p;
  if (p.s === 'fail') m.note('boundary', { node, failed: true });
  if (slot) m.setState(slot, FALSE, node);
  return UNDEF;
}
function signals(m, name) {
  switch (name) {
    case 'signal': case 'useSignal': return native(name, ([init = UNDEF], node) => ({ k: 'signal', node, slot: m.stateSlot(spot(node), m.naming, init) }));
    case 'computed': case 'useComputed': return native(name, ([f], node) => ({ k: 'signal', node, compute: f }));
    case 'effect': return native(name, ([f], node) => { if (m.initial) m.roots.push({ fn: f, node, assume: new Map(m.assume) }); return native('dispose', () => UNDEF); });
    case 'useSignalEffect': return native(name, effect(m));
    case 'batch': case 'untracked': return native(name, ([f], node) => (isFn(f) ? m.callValue(f, [], node, null) : UNDEF));
    case 'useSignals': return native(name, () => UNDEF);
    default: return null;
  }
}

// ---------- queries and mutations ----------

function queries(m, spec, name) {
  if (/^(?:query|infiniteQuery|mutation)Options$/.test(name)) return native(name, ([o = UNDEF]) => o);
  if (name === 'QueryClient') return native(name, ([o]) => { const c = obj({}, { open: true, id: 'queryClient' }); if (o?.k === 'obj' || !o) m.clients.push(o || obj()); return c; });
  if (/^(?:Query|Mutation)Cache$/.test(name)) return native(name, ([o = obj()]) => o);
  if (name === 'useQueryClient') return native(name, () => sym('queryClient', { t: true }));
  if (/^use(?:Infinite)?Query$/.test(name)) return native(name, (a, node) => query(m, options(a), node));
  if (/^useLazyQuery$/.test(name)) return native(name, (a, node) => arr([native('run', (x, at) => m.request({ node: at, what: 'query' })), query(m, options(a), node)]));
  if (name === 'useMutation') return native(name, (a, node) => (/^@apollo|^urql/.test(spec) ? apolloMutation(m, options(a), node) : mutation(m, options(a), node)));
  return null;
}
const options = (a) => [...a].reverse().find((x) => x?.k === 'obj') || a.find((x) => x?.k === 'cond') || obj({}, { open: true, id: 'options' });
const opt = (m, o, name) => (o.k === 'obj' ? (o.props.has(name) ? m.readSlot(o.props.get(name)) : UNDEF) : UNDEF);
const site = (m, node) => [...m.stack.slice(-2).map(spot), spot(node)].filter((x, i, all) => all.indexOf(x) === i).join('>');

// What useQuery gives back when the request is in a chosen state.
export function query(m, o, node, more = {}) {
  o = m.settle(o); if (o.k === 'cond') o = m.settle(o.a);
  const key = spot(node); const how = m.queries.get(key) || 'other';
  m.touched?.push({ key, node, options: o, frames: m.frames.slice(), stack: m.stack.slice() });
  const select = opt(m, o, 'select');
  const through = (v) => {
    if (!isFn(select)) return v;
    const got = m.settle(m.callValue(select, [v], node, null));
    return v.k === 'empty' && got.k === 'empty' ? { k: 'empty', id: got.id } : v.full && got.k === 'sym' ? sym(got.id, { t: true, full: true }) : got;
  };
  const first = opt(m, o, 'initialData'); const had = !isLit(first, undefined);
  const held = opt(m, o, 'placeholderData');
  const id = `answer of ${key}`;
  const full = () => through(sym(id, { t: true, full: true }));
  const say = (status, data, flags = {}) => {
    const is = (s) => bool(status === s);
    const q = obj({ data, error: status === 'error' ? ERROR : NULL, status: lit(status), isError: is('error'), isLoadingError: is('error'), isRefetchError: FALSE, isSuccess: is('success'), isPending: is('pending'), isLoading: is('pending'), isInitialLoading: is('pending'), loading: is('pending'), fetching: is('pending'), isFetching: is('pending'), isRefetching: FALSE, isFetched: bool(status !== 'pending'), isFetchedAfterMount: bool(status !== 'pending'), isPlaceholderData: FALSE, isStale: FALSE, isPaused: FALSE, fetchStatus: lit(status === 'pending' ? 'fetching' : 'idle'), failureReason: status === 'error' ? ERROR : NULL, failureCount: lit(status === 'error' ? 1 : 0), errorUpdateCount: lit(status === 'error' ? 1 : 0), dataUpdatedAt: lit(status === 'success' ? 1 : 0), hasNextPage: sym(`${id} has more`, { bool: true }), isFetchingNextPage: FALSE, isFetchingPreviousPage: FALSE, called: TRUE, ...flags }, { query: key });
    for (const n of ['refetch', 'fetchNextPage', 'fetchPreviousPage', 'fetchMore', 'remove', 'mutate']) q.props.set(n, { v: native(n, () => ok(sym(`${id} again`))) });
    for (const [n, v] of Object.entries(more)) q.props.set(n, { v });
    for (const n of ['error', 'status', 'isError', 'isLoadingError', 'failureReason', 'failureCount', 'errorUpdateCount']) m.watch(q, n, key);
    return q;
  };
  switch (how) {
    case 'pending': return had ? say('success', first) : !isLit(held, undefined) ? say('success', isFn(held) ? UNDEF : held, { isPlaceholderData: TRUE, isFetching: TRUE, fetchStatus: lit('fetching') }) : say('pending', UNDEF);
    case 'error': return say('error', had ? first : UNDEF);
    // The same nothing with the error left out: a screen that draws both alike never looked.
    case 'unseen': return say('error', had ? first : UNDEF, { error: NULL, status: lit('success'), isError: FALSE, isLoadingError: FALSE, failureReason: NULL, failureCount: lit(0), errorUpdateCount: lit(0) });
    case 'none': return say('success', through({ k: 'empty', id }));
    case 'full': return say('success', full());
    case 'swallowed': return say('success', through(m.swallowed ?? UNDEF));
    default: return say('success', full());
  }
}

function swr(m, a, node) { return query(m, options(a.filter((x) => x.k === 'obj' && !isLit(x, null))), node, { isValidating: bool(m.queries.get(spot(node)) === 'pending') }); }

// An onSuccess that asks whether the answer is ok: the failure may come inside it.
function answers(f) {
  const name = f.node?.params?.[0]?.name; let yes = false;
  if (name) visit(f.node.body, (n) => { if (n.type === 'MemberExpression' && n.object.name === name && /^(?:ok|error|success|failed)$/.test(n.property.name)) yes = true; return !yes; });
  return yes;
}
export function mutation(m, o, node, kept = null) {
  o = m.settle(o);
  const key = kept?.key ?? site(m, node); let slot = m.mutations.get(key);
  if (!slot) { slot = { v: 'idle', node, key }; m.mutations.set(key, slot); if (node.mod?.made) { const way = m.stack.filter((n) => n.mod); slot.by = way[way.findIndex((n) => n.mod.made) - 1] || way.at(-1); } }
  const status = slot.v; const is = (s) => bool(status === s);
  const r = obj({ error: status === 'error' ? ERROR : NULL, status: lit(status === 'unseen' ? 'idle' : status), isError: is('error'), isSuccess: is('success'), isIdle: bool(status === 'idle' || status === 'unseen'), isPending: is('pending'), isLoading: is('pending'), loading: is('pending'), data: status === 'success' ? sym(`result of ${key}`, { t: true }) : UNDEF, variables: status === 'idle' ? UNDEF : sym(`variables of ${key}`, { same: true }), failureReason: status === 'error' ? ERROR : NULL, failureCount: lit(0), submittedAt: lit(0), reset: native('reset', () => { m.write(slot, 'idle'); return UNDEF; }) }, { mutation: slot });
  r.again = () => mutation(m, o, node, slot); // the same one as it stands now
  for (const n of ['error', 'status', 'isError', 'isIdle', 'variables', 'failureReason']) m.watch(r, n, slot); // whoever draws the error asks for one of these
  const run = (args, at) => {
    const [vars = UNDEF, mine] = args; const start = m.log.length;
    m.note('mutate', { slot, node: at });
    const call = (f, ...rest) => (isFn(f) ? m.callValue(f, rest, f.node || at, null) : UNDEF);
    const kept = call(opt(m, o, 'onMutate'), vars); const ctx = kept.k === 'promise' ? kept.v : kept;
    const fn = opt(m, o, 'mutationFn');
    m.writing = (m.writing || 0) + 1; const guard = m.guard; m.guard = 0;
    const by = m.by; m.by = slot.by; let p; try { p = isFn(fn) ? m.later(false, () => call(fn, vars)) : null; } finally { m.by = by; }
    if (!p || (p.s === 'ok' && !p.f && !m.log.slice(start).some((e) => e.type === 'request'))) {
      p = m.request({ node: at, what: 'mutation', write: true, data: vars });
      if (p.s === 'fail' && isFn(fn) && answers(opt(m, o, 'onSuccess'))) m.later(true, () => { m.note('unknown', { name: 'onSuccess', args: [p.v], node: at }); return UNDEF; });
    }
    m.writing--; m.guard = guard;
    if (p.s === 'pending') { m.write(slot, 'pending'); return p; }
    const err = p.s === 'fail'; m.write(slot, err ? 'error' : 'success');
    const all = m.clients.flatMap((c) => { const cache = opt(m, c, 'mutationCache'); const d = opt(m, opt(m, c, 'defaultOptions'), 'mutations'); return [[cache, true], [d, false]]; });
    const self = obj({ options: o, meta: opt(m, o, 'meta'), state: r }, { open: true, id: 'mutation' });
    const p2 = m.later(p.f || err, () => {
      for (const on of err ? ['onError', 'onSettled'] : ['onSuccess', 'onSettled']) {
        const given = on === 'onSettled' ? [err ? UNDEF : p.v, err ? p.v : NULL, vars, ctx] : [p.v, vars, ctx];
        for (const [c, cache] of all) if (c.k === 'obj' && (cache || isLit(opt(m, o, on), undefined))) m.wait(call(opt(m, c, on), ...given, ...(cache ? [self] : [])));
        m.wait(call(opt(m, o, on), ...given));
        if (mine?.k === 'obj') m.wait(call(opt(m, mine, on), ...given));
      }
      return UNDEF;
    });
    return err ? p : p2.s === 'fail' ? p2 : { ...ok(p.v), f: p.f };
  };
  r.props.set('mutateAsync', { v: native('mutateAsync', run) });
  r.props.set('mutate', { v: native('mutate', (a, at) => { run(a, at); return UNDEF; }) });
  return r;
}
// A component drawn alone has no provider around it. Where one single place of the source provides a context, the mutations
// in what it gives are the ones this component calls; the rest stays unknown. So does a mutation that is used in any way
// but to send it or to see that it is under way: that other part of the screen may tell of its failure.
const plainName = (n) => { while (n && /^TS(?:As|Satisfies|NonNull)|^Parenthesized/.test(n.type)) n = n.expression; return n; };
function handedDown(m, c) {
  if (!m.provided) return null;
  if (c.handed === undefined) { // settled once, whatever is judged first
    const all = [...c.given?.values() || []]; const v = all.length === 1 && providers(m, c.id) === 1 && inParts(m, c.id) ? m.settle(all[0]) : null; c.handed = null;
    if (v?.k === 'obj') { const got = [...v.props].map(([n, s]) => [n, s.v && m.settle(s.v)]).filter(([n, x]) => x?.again && onlySent(m, n, x.mutation.node)); if (got.length) c.handed = got; }
  }
  if (!c.handed) return null; const out = obj({}, { open: true, id: `context ${c.id}` });
  for (const [n, x] of c.handed) out.props.set(n, { get: () => x.again() });
  return out;
}
// How many places of the source provide the context with this name. Infinity where it goes by a name that cannot be followed.
function providers(m, name) {
  const mods = [...m.repo.modules.values()]; const names = new Set(); let n = 0; const is = (x) => /MemberExpression$/.test(x?.type) && x.property.name === 'Provider' && (x.object.name === name || x.object.property?.name === name);
  for (const { ast } of mods) visit(ast.program, (x) => { if (x.type === 'VariableDeclarator' && is(plainName(x.init))) names.add(x.id.name); return true; });
  const known = (x) => x === name || names.has(x);
  for (const { ast } of mods) visit(ast.program, (x, up) => {
    if (x.type === 'JSXOpeningElement') { const t = x.name; const end = t.type === 'JSXMemberExpression' ? t.property.name : t.name; if (known(end) || (end === 'Provider' && known(t.object?.name ?? t.object?.property?.name))) n++; }
    else if (is(x) && x.type !== 'JSXMemberExpression' && !/^(?:VariableDeclarator|TS\w+)$/.test(up?.type)) n = Infinity;
    else if ((x.type === 'ImportSpecifier' || x.type === 'ExportSpecifier') && (x.type === 'ImportSpecifier' ? known(x.imported.name ?? x.imported.value) : known(x.local?.name)) && (x.local.name !== (x.imported ?? x.exported).name)) n = Infinity;
    else if (x.type === 'ExportDefaultDeclaration' && (known(x.declaration.name) || is(x.declaration))) n = Infinity;
    else if (/CallExpression$/.test(x.type) && x.arguments.some((a) => names.has(a.name))) n = Infinity; // createElement(CupProvider)
    return true;
  });
  return n;
}
// Is what the context gives only ever taken apart by name (`const { saveCup } = useCup()`, `useCup().cup`), wherever it is
// read? Used whole (spread, listed, looked up by a key, given to a part), nobody knows who else gets the mutation.
function inParts(m, name) {
  const mods = [...m.repo.modules.values()].map(({ ast }) => { const above = new Map(); visit(ast.program, (n, up) => { above.set(n, up); return true; }); return above; }); const hooks = new Set(); const mine = (n) => n?.type === 'Identifier' && n.name === name;
  const home = (n, above) => { while (n && !/Function|Method/.test(n.type)) n = above.get(n); return n; };
  const fine = (n, above) => {
    let up = above.get(n); while (/^TS(?:As|Satisfies|NonNull)|^Parenthesized|^Logical/.test(up.type)) { n = up; up = above.get(n); }
    if (/Member/.test(up.type)) return up.object === n && !up.computed;
    if (up.type === 'UnaryExpression' || up.type === 'BinaryExpression' || (up.type === 'IfStatement' && up.test === n) || (up.type === 'ConditionalExpression' && up.test === n)) return true;
    if (up.type === 'VariableDeclarator' && up.init === n) {
      if (up.id.type === 'ObjectPattern') return up.id.properties.every((p) => p.type === 'ObjectProperty' && !p.computed); if (up.id.type !== 'Identifier') return false;
      let yes = true; const at = home(up, above); if (!at) return false;
      visit(at, (x, over) => { if (x.type === 'Identifier' && x.name === up.id.name && x !== up.id && !(/Member/.test(over.type) && over.property === x && !over.computed) && !(over.type === 'ObjectProperty' && over.key === x && !over.computed) && !fine(x, above)) yes = false; return yes; }); return yes;
    }
    const at = up.type === 'ReturnStatement' ? home(up, above) : up.type === 'ArrowFunctionExpression' && up.body === n ? up : null; if (!at) return false;
    const over = above.get(at); const called = at.id?.name ?? (over?.type === 'VariableDeclarator' ? over.id.name : null); if (!called) return false; hooks.add(called); return true; // a hook of its own
  };
  for (let size = -1; size !== hooks.size;) {
    size = hooks.size;
    for (const above of mods) for (const [n, up] of above) {
      if (/CallExpression$/.test(n.type)) { const reads = /^(?:React\.)?use(?:Context)?$/.test(called(n)) && mine(n.arguments[0]); if ((reads || hooks.has(called(n))) && !fine(n, above)) return false; if (!reads && n.arguments.some(mine)) return false; }
      else if (n.type === 'JSXMemberExpression' && n.object.name === name && n.property.name === 'Consumer') return false;
      else if (n.type === 'ImportSpecifier' && hooks.has(n.imported.name) && n.local.name !== n.imported.name) return false;
      else if (n.type === 'Identifier' && hooks.has(n.name) && !/^(?:Import|Export|Function|VariableDeclarator)/.test(up.type) && !(/CallExpression$/.test(up.type) && up.callee === n)) return false;
    }
  }
  return true;
}
// Is the mutation that goes by this name used in no file but to send it? A name it has only in one file (where it is made,
// `value={{ saveCup: save }}`) is looked for there too. Any use not known to be harmless hands it on: a hook that gives it
// back, a list, a part it is given to.
const SENT = /^(?:mutate|mutateAsync|reset|isPending|isLoading)$/;
function onlySent(m, name, made) {
  for (const mod of m.repo.modules.values()) {
    const own = mod === made?.mod; if (!own && !mod.text.includes(name)) continue; const names = new Set([name]); const above = new Map(); let bad = false; let held = !own;
    visit(mod.ast.program, (n, up) => { above.set(n, up);
      if (n.type === 'ObjectExpression') for (const p of n.properties) { const v = p.type === 'ObjectProperty' && (p.key.name ?? p.key.value) === name && plainName(p.value); if (v?.type === 'Identifier') names.add(v.name); if (v === made) held = true; }
      if (n.type === 'VariableDeclarator' && plainName(n.init) === made) { held = true; if (n.id.type === 'Identifier') names.add(n.id.name); else bad = true; }
      if ((n.type === 'ReturnStatement' && plainName(n.argument) === made) || (n.type === 'ArrowFunctionExpression' && n.body === made)) held = true; // a hook that gives it back as it is
      return true; });
    if (bad || !held) return false;
    const fine = (n) => {
      let up = above.get(n); if (n.type === 'StringLiteral') return !(/Member/.test(up.type) && up.computed) && !(up.type === 'ObjectProperty' && up.key === n && above.get(up).type === 'ObjectPattern');
      if (/Member/.test(up.type) && up.property === n && !up.computed) { if (n.name !== name) return true; n = up; up = above.get(n); }
      while (/^TS(?:As|Satisfies|NonNull)|^Parenthesized/.test(up.type)) { n = up; up = above.get(n); }
      if (/^(?:TS|Import)/.test(up.type)) return true;
      if (/Member/.test(up.type)) return up.object !== n || (!up.computed && SENT.test(up.property.name));
      if (up.type === 'ObjectProperty') {
        const into = above.get(up).type === 'ObjectPattern'; const key = up.computed ? null : up.key.name ?? up.key.value;
        if (into) return key !== name || plainName(up.value.left ?? up.value).name === name;
        return (up.key === n && !up.computed) || (key === name && !/CallExpression$/.test(above.get(above.get(up)).type));
      }
      if (up.type === 'VariableDeclarator') return up.id === n || (up.id.type === 'Identifier' ? names.has(up.id.name) : up.id.type === 'ObjectPattern' && up.id.properties.every((p) => p.type === 'ObjectProperty' && !p.computed && SENT.test(p.key.name)));
      if (/CallExpression$/.test(up.type)) return up.callee === n;
      if (/Function|Method/.test(up.type)) return up.body !== n;
      if (up.type === 'ArrayExpression') { const call = above.get(up); return /CallExpression$/.test(call.type) && call.arguments.indexOf(up) === 1 && /^(?:React\.)?use(?:Callback|Memo|(?:Layout)?Effect)$/.test(called(call)); } // what it waits for
      return false;
    };
    for (const n of above.keys()) if ((n.type === 'Identifier' && names.has(n.name)) || (n.type === 'StringLiteral' && n.value === name)) if (!fine(n)) return false;
  }
  return true;
}
// The chat hook of the AI SDK. Sending never rejects: a failure goes to its `error` and `status`, which the screen may draw,
// and to `onError`. The answer itself comes in pieces and is not followed. Where the failure may also be told in a place that
// cannot be seen, it is a doubt: options nobody can read or with a function of their own (`fetch`, `onResponse`, a transport),
// a chat made elsewhere, and one that another place may show by the same id.
const CHAT_DATA = /^(?:id|api|messages|initialMessages|initialInput|body|headers|credentials|resume|maxSteps|streamProtocol|(?:experimental_)?throttle)$/;
// Has this value no function in it, as far as it is written out? What is only data may be unknown.
const noFn = (m, v, data = false, deep = 0) => { v = v && m.settle(v); const each = (x) => noFn(m, x, data, deep + 1); if (!v || deep > 4) return false;
  return v.k === 'lit' || v.k === 'empty' ? true : v.k === 'sym' ? (v.args ? v.args.every(each) : data && !v.toast) : v.k === 'cond' ? each(v.a) && each(v.b) : v.k === 'arr' ? v.items.every(each)
    : v.k === 'obj' ? (!v.open || data) && !v.cls && [...v.props].every(([n, s]) => noFn(m, m.readSlot(s), data || CHAT_DATA.test(n), deep + 1)) : false; };
function chat(m, o, node) {
  const uses = [...m.repo.modules.values()].map((x) => [x, (x.text.match(/\buseChat\b/g) || []).length]).filter(([, n]) => n); // its import and this call, and no more: a name of its own, or a hook that others use, cannot be counted
  const alone = uses.length === 1 && uses[0][0] === node.mod && uses[0][1] === 2 && !m.hooks(node).length;
  const read = (n) => { const f = opt(m, o, n); return isLit(f, undefined) || isFn(f); };
  const vague = o.k !== 'obj' || o.open || !read('onError') || !read('onFinish') || (o.props.has('id') && !alone) || [...o.props].some(([n, s]) => !/^on(?:Error|Finish)$/.test(n) && !noFn(m, m.readSlot(s), CHAT_DATA.test(n)));
  const key = site(m, node); let slot = m.mutations.get(key); if (!slot) { slot = { v: 'idle', node, key }; m.mutations.set(key, slot); }
  const bad = slot.v === 'error'; const id = `chat@${spot(node)}`; slot.chat = `${id}.messages`;
  const send = (name) => native(name, (a, at) => {
    m.rpc.add(spot(at)); m.note('mutate', { slot, node: at }); const p = m.request({ node: at, what: 'chat', write: true, data: arr(a), theirs: vague && 'made' });
    if (p.s === 'pending') { m.write(slot, 'pending'); return p; }
    const failed = p.s === 'fail'; m.write(slot, failed ? 'error' : 'success'); const f = opt(m, o, failed ? 'onError' : 'onFinish');
    m.later(failed, () => (isFn(f) ? m.callValue(f, [failed ? ERROR : sym(`${id} answer`, { t: true })], f.node || at, null) : UNDEF));
    // Later versions call `onFinish` after a failure too: what it says then is a doubt, and what it puts back is put back.
    const end = failed ? opt(m, o, 'onFinish') : UNDEF; const from = m.log.length; if (isFn(end)) m.later(true, () => m.callValue(end, [obj({ isError: TRUE, isAbort: FALSE }, { open: true, id: `${id} end` })], end.node || at, null));
    for (const e of m.log.slice(from)) if (e.type === 'tell') Object.assign(e, { type: 'unknown', handed: true });
    return ok(UNDEF, failed);
  });
  const nothing = (name, run = () => {}) => native(name, () => { run(); return UNDEF; });
  const c = obj({ id: opt(m, o, 'id'), messages: sym(`${id}.messages`, { t: true }), error: bad ? ERROR : UNDEF, status: lit(bad ? 'error' : slot.v === 'pending' ? 'submitted' : 'ready'), isLoading: bool(slot.v === 'pending') }, { open: true, id });
  for (const n of ['sendMessage', 'regenerate', 'append', 'reload', 'handleSubmit']) c.props.set(n, { v: send(n) });
  for (const n of ['stop', 'resumeStream', 'setInput', 'handleInputChange']) c.props.set(n, { v: nothing(n) });
  c.props.set('clearError', { v: nothing('clearError', () => m.write(slot, 'idle')) });
  c.props.set('setMessages', { v: native('setMessages', (a, at) => { m.note('unknown', { name: 'setMessages', args: a, node: at }); return UNDEF; }) }); // a message put in by hand may be the word of the failure
  for (const n of ['error', 'status', 'isLoading']) m.watch(c, n, slot);
  return c;
}
function apolloMutation(m, o, node) { const r = mutation(m, o, node); const run = r.props.get('mutateAsync').v; return arr([native('mutate', (a, at) => { const p = run.call(a, at); return p.s === 'fail' && isFn(opt(m, o, 'onError')) ? ok(obj({ errors: ERROR }), true) : p; }), r]); }

// ---------- stores and forms ----------

function store(m) {
  const create = native('create', ([make, ...rest], node) => {
    if (!make) return create;
    if (!isFn(make)) return sym(`store@${spot(node)}`, { t: true });
    const state = obj({}, { id: `store@${spot(node)}`, open: true, ref: true });
    const set = native('set', ([v = UNDEF], at) => {
      const x = isFn(v) ? m.callValue(v, [state], at, null) : v;
      if (x.k === 'obj' && x !== state) for (const [n, s] of x.props) { const t = state.props.get(n); if (t?.state) m.setState(t, m.readSlot(s), at); } else if (x.k !== 'lit' && x !== state) m.note('unknown', { name: 'set', node: at });
      return UNDEF;
    });
    const get = native('get', () => state);
    const first = m.callValue(make, [set, get, sym('store api', { t: true })], node, null);
    if (first.k === 'obj') for (const [n, s] of first.props) { const v = m.readSlot(s); state.props.set(n, isFn(v) ? { v } : Object.assign(m.stateSlot(`${spot(node)}.${n}`, n, v), { shared: true })); }
    const use = native('store', ([pick], at) => (isFn(pick) ? m.callValue(pick, [state], at, null) : state));
    use.props = new Map([['getState', { v: get }], ['setState', { v: set }], ['subscribe', { v: native('subscribe', () => native('off', () => UNDEF)) }], ['use', { v: obj({}, { open: true, id: 'store.use' }) }]]);
    return use;
  });
  return create;
}
function submitting(m, run) {
  const slot = (m.submitting ||= { v: false }); m.write(slot, true);
  const p = m.later(false, run);
  if (p.s !== 'pending') m.write(slot, false);
  return p;
}
// What a form from a package starts from is kept only while the scan asks about it.
function hookForm(m, o, node) {
  const slot = m.stateSlot(`form ${m.place(node)}`, 'form', UNDEF); const from = (n) => (o?.k === 'obj' ? opt(m, o, n) : UNDEF);
  if (m.fresh) { const now = from('values'); if (!isLit(now, undefined)) m.write(slot, now); else if (!m.fresh.has(slot) && slot.v === null) m.write(slot, isFn(from('defaultValues')) ? UNDEF : from('defaultValues')); m.fresh.add(slot); }
  const typed = () => { const v = m.fresh ? m.settle(m.readState(slot)) : UNDEF; if (isLit(v, undefined)) return sym('the form', { t: true }); m.seeds.push(v); return v; };
  const f = obj({}, { open: true, id: `form@${spot(node)}` });
  f.props.set('handleSubmit', { v: native('handleSubmit', ([yes]) => native('submit', (a, at) => submitting(m, () => (isFn(yes) ? m.callValue(yes, [typed()], at, null) : UNDEF)))) });
  f.props.set('reset', { v: native('reset', ([v], at) => { if (m.fresh && v) m.write(slot, v); else if (!m.fresh) m.note('unknown', { name: 'reset', args: [], node: at }); return UNDEF; }) });
  f.props.set('setValue', { v: native('setValue', ([n, v = UNDEF], at) => { if (m.fresh && n?.k === 'lit') { const next = obj({}); const was = m.settle(m.readState(slot)); if (was.k === 'obj') m.spread(next, was); next.props.set(String(n.v), { v }); m.write(slot, next); } else if (!m.fresh) m.note('unknown', { name: 'setValue', args: [], node: at }); return UNDEF; }) });
  f.props.set('setError', { v: native('setError', (a, at) => { m.note('tell', { name: 'setError', args: a, node: at }); return UNDEF; }) });
  return f;
}

// ---------- requests ----------

// Formik gives the values and a set of helpers to one onSubmit; what a helper is told of an error, the form shows where the screen reads it.
function formik(m, o, node) {
  const from = (n) => (o?.k === 'obj' ? opt(m, o, n) : UNDEF); const f = obj({}, { open: true, id: `form@${spot(node)}` });
  const typed = () => { const v = from('initialValues'); if (isLit(v, undefined)) return sym('the form', { t: true }); m.seeds.push(v); return v; };
  const submit = native('submit', (a, at) => submitting(m, () => { const yes = from('onSubmit'); return isFn(yes) ? m.callValue(yes, [typed(), f], at, null) : UNDEF; }));
  f.props.set('handleSubmit', { v: submit }); f.props.set('submitForm', { v: submit });
  for (const n of ['setFieldError', 'setErrors', 'setStatus']) f.props.set(n, { v: native(n, (a, at) => { m.note('tell', { name: n, args: a, node: at }); return UNDEF; }) });
  for (const n of ['handleChange', 'handleBlur', 'handleReset', 'resetForm', 'setSubmitting', 'setFieldValue', 'setFieldTouched', 'setTouched', 'setValues', 'validateForm']) f.props.set(n, { v: native(n, () => UNDEF) });
  return f;
}
const client = (kind, path, made = false) => ({ k: 'client', kind, path, t: true, hooks: [], made: { v: made } });
// Is there a function among what a client was made with, or was given with a call, that may show a failure itself (an
// interceptor, a middleware, an `onError`)? It is not run, so what fails there is a doubt. Its calls say so by their names,
// or those of the app's own functions it calls do. One that adds a header, or writes to the console, is not one.
const SHOWN = /[tT]oast|[sS]nack|[nN]otif|[aA]lert|[bB]anner|(?:^|\.)(?:message|show|show[A-Z]\w*|dispatch|emit|fail|setState|(?!(?:is|as|to|get|parse|create|throw|map|wrap|normalize|from|report|log|capture)[A-Z])\w*[eE]rrors?)$|(?:[sS]tore|[sS]tate|[uU]i|UI)\.set$/;
export const LOGS = /(?:^|\.)(?:console|logger|log|Sentry)\./;
export const NAMED = (n) => n.type === 'Identifier' || (n.type === 'MemberExpression' && !n.computed && NAMED(n.object)); // `tell`, `ui.tell`
function fnTells(m, f, seen = new Set()) {
  const { node } = f; if (!node?.mod || seen.has(node) || seen.size > 40) return false; if (m.tellers.has(node)) return m.tellers.get(node);
  const top = !seen.size; seen.add(node); let yes = false;
  const follow = (n) => { let to = null; try { to = m.eval(n, f.env); } catch (e) { if (!(e instanceof Thrown || e instanceof Paused)) throw e; } return to?.k === 'fn' && fnTells(m, to, seen); };
  visit(node, (n) => {
    if (yes) return false; if (!/^(?:Optional)?CallExpression$/.test(n.type)) return true;
    const path = called(n); if (QUIET.test(path) || LOGS.test(path)) return true;
    yes = SHOWN.test(path) || (NAMED(n.callee) && follow(n.callee)) || n.arguments.some((a) => NAMED(a) && (/toast|snack|notif|^alert$|^message\./i.test(called(a)) || follow(a))); return !yes; // `.catch(tell)` hands it on
  });
  if (yes || top) m.tellers.set(node, yes); return yes; // what is not found from halfway round a circle is not settled
}
export function mayTell(m, v, deep = 0) {
  if (Array.isArray(v)) return v.some((x) => mayTell(m, x, deep)); if (!v || deep > 4) return false;
  if (v.k === 'fn') return fnTells(m, v);
  if (v.k === 'native') return TELLS.test(v.name || '');
  if (v.k === 'arr') return mayTell(m, v.items, deep + 1);
  if (v.k === 'cond') return mayTell(m, [v.a, v.b], deep + 1);
  if (v.k === 'obj') return !v.dom && [...v.props.values()].some((s) => mayTell(m, s.v, deep + 1));
  return v.k === 'sym' && (!!v.toast || (TELLS.test(last(v.id)) && !QUIET.test(v.id)) || madeSo(m, v.id));
}
// The same of a package nobody here knows, by the name of what it was made with: `createSdk({ onError })`, `sdk.on('error', tell)`.
export const madeSo = (m, id) => { const from = way(id.replace(/^new /, '')); return [...m.telling].some((x) => from === x || (from.startsWith(x) && /^[.@]/.test(from.slice(x.length)))); };
// What an app adds to every answer and every failure of a client.
const hooked = (m, c, p) => (m.hooking ? p : c.hooks.reduce((was, [yes, no]) => { m.hooking = true; try { return m.then(was, yes, no); } finally { m.hooking = false; } }, p));
const interceptors = (c) => obj({ request: obj({ use: native('use', () => UNDEF) }), response: obj({ use: native('use', ([yes = UNDEF, no = UNDEF], node) => { if (!c.hooks.some((h) => h[2] === node)) c.hooks.push([isFn(yes) ? yes : null, isFn(no) ? no : null, node]); return UNDEF; }), eject: native('eject', () => UNDEF) }) });
const response = (good, full, node) => obj({
  ok: bool(good), status: good ? lit(200) : BROKEN, statusText: lit(''), redirected: FALSE, headers: sym(good ? 'headers' : 'the error headers', { t: true }), body: sym('body', { t: true }), type: lit('basic'), url: sym('url', { t: true }),
  ...Object.fromEntries(['json', 'text', 'blob', 'arrayBuffer', 'formData'].map((n) => [n, native(n, () => ok(full))])), clone: native('clone', () => response(good, full, node)),
}, { id: 'response' });
const pathOf = (m, v) => { v = v && m.settle(v); return !v ? null : v.k === 'lit' ? (typeof v.v === 'string' ? v.v : null) : v.k === 'cond' ? pathOf(m, v.a) || pathOf(m, v.b) : v.parts ? v.parts.map((p) => { p = m.settle(p); return p.k === 'lit' ? p.v : p.k === 'cond' || p.parts ? pathOf(m, p) ?? '…' : '…'; }).join('') : null; };
function fetchCall(m, a, node) {
  const o = a[1]; const how = o?.k === 'obj' ? m.settle(opt(m, o, 'method')) : UNDEF;
  const verb = how.k === 'lit' ? String(how.v || 'GET').toUpperCase() : how.k === 'cond' ? '?' : 'GET';
  const url = a[0]?.k === 'sym' && a[0].parts ? a[0].parts.map((p) => (p.k === 'lit' ? p.v : '…')).join('') : a[0]?.k === 'lit' ? a[0].v : null;
  const none = sym(`body@${spot(node)}`, { t: true });
  return m.request({ node, what: 'fetch', bad: { ...ERROR, from: 'fetch' }, url, path: pathOf(m, a[0]), data: o?.k === 'obj' ? opt(m, o, 'body') : null, verb, aside: o?.k === 'obj' && m.truth(opt(m, o, 'keepalive')) === true, write: verb !== 'GET' && verb !== 'HEAD' && verb !== '?', value: response(true, sym(m.answerId(node), { t: true, full: true }), node), http: response(false, sym('the error body', { t: true, bad: true }), node), none: response(true, { k: 'empty', id: none.id }, node) });
}
// isAxiosError(e), isCancel(e), isAbortError(e). What any other helper looks at is not known by its name.
const isKind = (m, name, x) => { const is = /^is(?:AxiosError|Error|\w*(?:Abort|Cancel)\w*)$/.test(name) && x ? kindOf(m, x, name.slice(2)) : undefined; return is === undefined ? null : bool(is); };
function clientCall(m, c, a, node) {
  const name = c.path.split('.').pop();
  if (c.kind === 'supabase') return /^(?:channel|on|subscribe|removeChannel|onAuthStateChange|getPublicUrl)$/.test(name) ? sym(`supabase.${name}()`, { t: true }) : { ...c, at: node, path: `${c.path}()`, throws: c.throws || name === 'throwOnError', of: /^(?:from|rpc|invoke)$/.test(name) && a[0]?.k === 'lit' && typeof a[0].v === 'string' ? a[0].v : c.of, write: c.write || /insert|update|upsert|delete|sign|upload|remove|invoke|rpc/i.test(name) };
  if (name === 'create' || name === 'extend') return client(c.kind, c.path.replace(/\.\w+$/, ''), c.made.v || mayTell(m, a)); // it can be called itself, as axios can
  if (name === 'use' && mayTell(m, a)) c.made.v = true;
  if (/^(?:isAxiosError|isCancel|use|eject|CancelToken)$/.test(name)) return isKind(m, name, a[0]) ?? sym(`${c.path}(${a.map((x) => m.ser(x, 2))})`);
  if (c.kind === 'rpc') { m.rpc.add(spot(node)); return m.request({ node, what: name, write: !READS.test(name), path: `/${name}`, data: arr(a), theirs: c.made.v && 'made' }); }
  if (c.kind === 'auth') return authCall(m, name, a, node, c);
  const full = sym(m.answerId(node), { t: true, full: true });
  const o = a.find((x) => x?.k === 'obj' && x.props.has('method')); const verb = o ? m.settle(opt(m, o, 'method')) : UNDEF;
  const write = /^\$?(?:post|put|patch|delete|mutate)$/i.test(name) || (verb.k === 'lit' && !/^(?:get|undefined)$/i.test(String(verb.v)));
  const sent = { theirs: c.made.v && 'made', verb: (verb.k === 'lit' && verb.v ? String(verb.v) : name.replace('$', '')).toUpperCase(), path: c.kind === 'hono' ? c.path.replace(/\./g, '/') : pathOf(m, a[0]) || (o && pathOf(m, opt(m, o, 'url'))), data: arr(a) };
  if (c.kind === 'axios') return hooked(m, c, m.request({ node, what: c.path, bad: { ...ERROR, from: 'axios' }, write, ...sent, value: obj({ data: full, status: lit(200), headers: sym('headers', { t: true }) }), none: obj({ data: { k: 'empty', id: full.id }, status: lit(200) }) }));
  if (c.kind === 'hono') return m.request({ node, what: c.path, write, ...sent, value: response(true, full, node), http: response(false, sym('the error body', { t: true, bad: true }), node), none: response(true, { k: 'empty', id: full.id }, node) });
  return m.request({ node, what: c.path, write, ...sent });
}
// better-auth: what the server refuses comes back as `error`, and to an `onError` given with the call; a lost connection is thrown.
function authCall(m, name, a, node, c) {
  if (/^use[A-Z]/.test(name)) return sym(`auth.${name}@${spot(node)}`, { t: true });
  const o = a[1]?.k === 'obj' ? a[1] : a[0]?.k === 'obj' ? opt(m, a[0], 'fetchOptions') : null; const say = (n, x) => { const own = o?.k === 'obj' ? opt(m, o, n) : UNDEF; const f = isFn(own) ? own : c.options?.k === 'obj' ? opt(m, c.options, n) : null; if (isFn(f)) m.callValue(f, [obj(x, { open: true, id: 'auth context' })], node, null); };
  m.rpc.add(spot(node)); say('onRequest', {}); const full = sym(m.answerId(node), { t: true, full: true });
  const p = m.request({ node, what: name, write: !/^(?:get|list|check|has|is|verify)(?:[A-Z]|$)/.test(name), path: `/auth/${name}`, data: arr(a), theirs: c.made.v && 'made', value: obj({ data: full, error: NULL }), http: obj({ data: NULL, error: ERROR }), none: obj({ data: { k: 'empty', id: full.id }, error: NULL }) });
  return m.then(p, native('answered', ([v]) => { const bad = v.props.get('error').v === ERROR; say('onResponse', {}); say(bad ? 'onError' : 'onSuccess', bad ? { error: ERROR } : { data: full }); return v; }), null);
}
export function settleClient(m, c, node) {
  node = c.at || node; const own = m.stack.at(-1) !== node; if (own) m.stack.push(node); // it is sent when it is waited for, and it stands where the chain is written: two in one function are two
  try {
    m.rpc.add(spot(node)); const full = sym(m.answerId(node), { t: true, full: true }); const auth = c.kind === 'supabase' && /\.auth\.(?!admin)/.test(c.path); // a sign-in call gives `data` in both cases, with the person in it or with nothing, so that it can be taken apart
    return m.request({ node, what: c.path, of: c.of || null, chain: true, write: c.write, value: obj({ data: auth ? obj({ user: full, session: full }, { open: true, id: full.id }) : full, error: NULL }), none: obj({ data: auth ? obj({ user: NULL, session: NULL }) : { k: 'empty', id: full.id }, error: NULL }), err: c.throws ? null : obj({ data: auth ? obj({ user: NULL, session: NULL }) : NULL, error: ERROR }) });
  } finally { if (own) m.stack.pop(); }
}

// ---------- the browser ----------

const ident = (name) => native(name, ([x = UNDEF]) => x);
const soon = (m) => ([f], node) => { if (isFn(f)) m.later(false, () => m.callValue(f, [], node, null)); return sym(`timer@${spot(node)}`, { t: true }); };
export function globalValue(m, name) {
  switch (name) {
    case 'undefined': return UNDEF; case 'NaN': return lit(NaN); case 'Infinity': return lit(Infinity);
    case 'window': case 'globalThis': case 'self': case 'document': case 'navigator': case 'location': case 'history': return sym(name, { t: true });
    case 'fetch': return native(name, (a, node) => fetchCall(m, a, node));
    case 'setTimeout': case 'requestAnimationFrame': case 'queueMicrotask': case 'requestIdleCallback': case 'setInterval': return native(name, soon(m));
    case 'alert': return native(name, (a, node) => { m.note('tell', { name, args: a, node }); return UNDEF; });
    case 'confirm': case 'prompt': return native(name, (a, node) => sym(`${name}@${spot(node)}`, { t: true }));
    case 'structuredClone': return ident(name);
    case 'Boolean': return native(name, ([x = UNDEF]) => { const t = m.truth(x); return typeof t === 'boolean' ? bool(t) : m.not(m.not(x)); });
    case 'String': return native(name, ([x = lit('')]) => (x.k === 'lit' ? { ...x, v: String(x.v) } : x));
    case 'Number': return native(name, ([x = lit(0)]) => (x.k === 'lit' ? { ...x, v: Number(x.v) } : sym(`Number(${cut(m.ser(x))})`)));
    case 'Promise': return native(name, (a, node, self, isNew) => (isNew ? promise(m, a[0], node) : UNDEF));
    case 'Error': case 'TypeError': case 'DOMException': case 'RangeError': return native(name, (a, node) => sym(`error@${spot(node)}`, { t: true, err: true, whole: true, from: name }));
    case 'Array': case 'Object': return sym(name, { t: true });
    case 'React': return { k: 'lib', spec: 'react' };
    case 'axios': return client('axios', 'axios');
    case '__DEV__': return FALSE;
    default: return sym(name);
  }
}
function promise(m, run, node) {
  let got = null;
  if (isFn(run)) {
    try { m.callValue(run, [native('resolve', ([v = UNDEF]) => { got ||= ok(v, m.failed.v); return UNDEF; }), native('reject', ([e = UNDEF]) => { got ||= { ...fail(e), f: m.failed.v }; return UNDEF; })], node, null); } catch (e) { if (e instanceof Thrown) return fail(e.value); if (e instanceof Paused) return PENDING; throw e; }
  }
  return got || ok(sym(`promise@${spot(node)}`));
}

// ---------- members ----------

const ITSELF = /(?:^|[.:])\w*(?:router|form|table|navigat\w*)(?:@[^.]*)?$/i; // a router, a form or a table is no list; what it holds, and a list of platforms, may be
const LIST = /^(?:map|flatMap|filter|forEach|find|findLast|some|every|reduce|reduceRight|includes|slice|concat|join|sort|reverse|toSorted|toReversed|flat|at|indexOf|findIndex|push|unshift|pop|shift|splice|entries|keys|values|fill|with|toSpliced)$/;
const TEXT = /^(?:trim|trimEnd|trimStart|toLowerCase|toUpperCase|split|slice|substring|substr|startsWith|endsWith|includes|replace|replaceAll|charAt|padStart|padEnd|indexOf|lastIndexOf|concat|repeat|at|toString|toFixed|charCodeAt|toLocaleString|toLocaleUpperCase|toLocaleLowerCase)$/;

// The value of v.name for what is not an object of this repository; null when there is none.
export function member(m, v, name, node) {
  const n = String(name);
  switch (v.k) {
    case 'lib': return external(m, v.spec, n);
    case 'lit':
      if (typeof v.v === 'string' && n === 'length') return lit(v.v.length);
      if (typeof v.v === 'string' && typeof name === 'number') return lit(v.v[name]);
      if (TEXT.test(n) && typeof v.v !== 'object') return native(n, (a) => {
        if (n === 'split' && a[0]?.k === 'lit' && typeof v.v === 'string') return arr(v.v.split(a[0].v).map(lit));
        if (a.every((x) => x.k === 'lit') && typeof v.v[n] === 'function' && !/Locale/.test(n)) { try { return lit(v.v[n](...a.map((x) => x.v))); } catch { /* left unknown */ } }
        return /^(?:startsWith|endsWith|includes)$/.test(n) ? sym(`${m.ser(v)}.${n}(${a.map((x) => m.ser(x))})`, { bool: true }) : sym(`${m.ser(v)}.${n}(${a.map((x) => m.ser(x))})`);
      });
      return sym(`${m.ser(v)}.${n}`);
    case 'context': return n === 'Provider' ? v.provider : n === 'Consumer' ? sym('Consumer', { t: true }) : UNDEF;
    case 'provider': return UNDEF;
    case 'atom': return UNDEF;
    case 'signal':
      if (n === 'value') return read(m, v, node);
      if (n === 'peek') return native(n, () => read(m, v, node));
      return n === 'subscribe' ? native(n, () => UNDEF) : UNDEF;
    case 'promise':
      if (n === 'then') return native(n, (a) => m.then(v, a[0], a[1]));
      if (n === 'catch') return native(n, (a) => m.then(v, null, a[0]));
      if (n === 'finally') return native(n, (a) => m.anyway(v, a[0]));
      if (n === 'unwrap') return native(n, () => v.unwrap || v);
      return /^(?:json|text|blob|arrayBuffer)$/.test(n) ? native(n, () => (v.s === 'ok' ? ok(v.v.k === 'empty' ? v.v : sym(`answer@${node ? spot(node) : ''}`, { t: true, full: true }), v.f) : v)) : UNDEF;
    case 'builder': return n === 'handler' ? native(n, (a, at) => native('server function', (b, use) => m.request({ node: use, what: 'server function', write: v.write }))) : native(n, () => v);
    case 'client': {
      if (v.path.endsWith('()') || v.kind === 'supabase') { if (n === 'then' || n === 'catch' || n === 'finally') return member(m, settleClient(m, v, node), n, node); }
      if (n === 'interceptors') return interceptors(v);
      if (n === 'defaults') return sym(`${v.path}.${n}`, { t: true });
      return { ...v, path: `${v.path}.${n}` };
    }
    case 'native': return v.props?.get(n)?.v ?? (n === 'call' || n === 'bind' ? native(n, (a, at) => (n === 'bind' ? v : v.call(a.slice(1), at))) : null);
    case 'fn': return v.props?.has(n) ? m.readSlot(v.props.get(n)) : n === 'call' || n === 'apply' ? native(n, (a, at) => m.callFn(v, n === 'apply' ? (a[1]?.items || []) : a.slice(1), at, a[0])) : n === 'bind' ? native(n, (a, at) => (a.length > 1 ? native('bound', (b) => m.callFn(v, [...a.slice(1), ...b], at, a[0])) : { ...v, bound: a[0] })) : n === 'toString' ? ident(n) : n === 'name' ? lit(v.name || '') : statics(m, v, n);
    case 'obj': return v.open ? null : n === 'hasOwnProperty' ? native(n, () => sym('has own', { bool: true })) : null;
    case 'empty':
      if (n === 'length' || n === 'size') return lit(0);
      if (LIST.test(n)) return list(m, arr([]), n, node);
      if (TEXT.test(n)) return native(n, () => v);
      return typeof name === 'number' ? UNDEF : { k: 'empty', id: `${v.id}.${n}`, sub: true };
    case 'arr':
      if (n === 'length') return v.open ? sym(`${m.ser(v)}.length`, { ...(v.items.length && v.items.some((x) => x.k !== 'spread') ? { t: true, pos: true } : {}) }) : lit(v.items.length);
      if (typeof name === 'number' || /^\d+$/.test(n)) return v.items[+n] && v.items[+n].k !== 'spread' ? v.items[+n] : v.open ? sym(`${m.ser(v)}[${n}]`) : UNDEF;
      return LIST.test(n) ? list(m, v, n, node) : UNDEF;
    case 'sym': return symMember(m, v, n, name, node);
    default: return null;
  }
}
const read = (m, v, node) => (v.slot ? m.readState(v.slot) : isFn(v.compute) ? m.callValue(v.compute, [], node || v.node, null) : UNDEF);
function statics(m, f, n) {
  if (!f.cls) return null;
  const c = f.node.body.body.find((x) => x.static && (x.key?.name ?? x.key?.value) === n);
  if (!c) return null;
  return /Method$/.test(c.type) ? { k: 'fn', node: c, env: f.env, name: n, bound: f, props: new Map() } : c.value ? m.eval(c.value, m.env(f.env, { self: f })) : UNDEF;
}

// The app as people use it: built for them, and their own connection up. A failure told only in development, or only to
// those who are offline, is not told.
const LIVE = { 'navigator.onLine': true, 'process.env.NODE_ENV': 'production', 'import.meta.env.DEV': false, 'import.meta.env.PROD': true, 'import.meta.env.MODE': 'production' };
const ADDRESS = /(?:^|\.)location\.(?:pathname|search|hash|href|host|hostname|origin)$/; // text to look at: nobody goes anywhere by it
// What each ClipboardItem of a copy holds. It may be a promise, and the copy fails when that does.
const copied = (m, v) => { v = v && m.settle(v); return !v ? [] : v.k === 'arr' ? v.items.flatMap((x) => copied(m, x)) : v.k === 'cond' ? [...copied(m, v.a), ...copied(m, v.b)] : v.k === 'sym' && /^new (?:.*\.)?ClipboardItem@/.test(v.id) && v.args[0]?.k === 'obj' ? [...v.args[0].props.values()].map((s) => m.readSlot(s)) : []; };
function symMember(m, v, n, name, node) {
  if (v.re && n === 'test') return native(n, ([x = UNDEF]) => (x.k === 'lit' && typeof x.v === 'string' ? bool(new RegExp(v.re.pattern, v.re.flags.replace(/[gy]/g, '')).test(x.v)) : sym(`${v.id}.test(${cut(m.ser(x))})`, { bool: true })));
  if (Object.hasOwn(LIVE, `${v.id}.${n}`)) return lit(LIVE[`${v.id}.${n}`]);
  if (v.id === 'window' || v.id === 'globalThis' || v.id === 'self') return m.heap.has(`${v.id}.${n}`) ? null : globalValue(m, n);
  if (n === 'isSubmitting' || n === 'isMutating') return m.submitting?.v ? TRUE : null;
  if (v.id === 'document' && n === 'getElementById') return native(n, ([x], at) => sym(`#${x?.k === 'lit' ? x.v : spot(at)}`));
  if (v.id === 'document' && n === 'createElement') return native(n, ([x]) => sym(`<${x?.k === 'lit' ? x.v : '?'}>@${m.stack.slice(-3).map(spot).join('>')}`, { t: true }));
  if (n === 'addEventListener') return native(n, ([type, f], at) => { if (type?.k === 'lit' && LISTEN.test(type.v) && isFn(f)) m.listen({ fn: f, attr: `on${type.v}`, el: v, node: at, host: true }); return UNDEF; });
  if (v.id === 'navigator.clipboard' && /^write/.test(n)) return native(n, (a, at) => { const got = n === 'write' ? together(m, 'all', arr(copied(m, a[0]))) : null; if (got && got.s !== 'ok') return got; const p = m.request({ node: at, what: 'clipboard', write: true }); return got?.f ? { ...p, f: true } : p; });
  if (v.id === 'navigator' && n === 'sendBeacon') return native(n, (a, at) => { m.request({ node: at, what: n, path: pathOf(m, a[0]), write: true, aside: true }); return TRUE; });
  if (v.id === 'navigator.mediaDevices' && n === 'getUserMedia') return native(n, (a, at) => m.request({ node: at, what: 'microphone or camera' }));
  if (v.id === 'Array') { if (n === 'isArray') return native(n, ([x = UNDEF]) => (x.k === 'arr' || x.k === 'empty' ? TRUE : x.k === 'sym' ? sym(`isArray(${x.id})`, { bool: true }) : FALSE)); if (n === 'from') return native(n, ([x = UNDEF, f], at) => { if (isFn(f)) return arr([m.callValue(f, [sym(`one of ${m.ser(x)}`), sym('index')], at, null)], true); return x.k === 'arr' || x.k === 'empty' ? x : sym(`Array.from(${cut(m.ser(x))})`, { t: true }); }); }
  if (v.id === 'Object') return objectStatic(m, n);
  if (v.id === 'Promise') return null;
  if (v.id === 'JSON' && n === 'stringify') return native(n, ([x = UNDEF]) => sym(`JSON.stringify(${cut(m.ser(x))})`, { of: x }));
  if (v.full && n === 'length') return sym(`${v.id}.length`, { t: true, pos: true });
  if (TEXT.test(n) && !LIST.test(n) && !GOES.test(n) && (ADDRESS.test(v.id) || !/location|history|router|navigat/i.test(v.id))) return native(n, (a) => sym(`${v.id}.${n}(${cut(a.map((x) => m.ser(x)).join(','))})`, /^(?:startsWith|endsWith)$/.test(n) ? { bool: true } : {}));
  if (LIST.test(n) && !/^(?:push|entries|keys|values|with|fill|find|at|join|replace)$/.test(n) && !ITSELF.test(v.id)) return list(m, v, n, node);
  return null;
}
function objectStatic(m, n) {
  return native(n, ([x = UNDEF, ...from], node) => {
    x = m.settle(x);
    if (n === 'assign' && from.length) {
      const more = obj(); if (x.k === 'obj' || (isFn(x) && x.props)) m.spread(more, { ...x, k: 'obj' }); for (const y of from) m.spread(more, m.settle(y)); // the last one wins
      if (x.k === 'obj') { for (const [k, s] of more.props) { const had = x.props.get(k); if (!had || m.readSlot(had) !== s.v) m.put(x, k, s.v, node); } if (more.open && !x.open) m.fill(x, node); } else if (x.whole) for (const [k, s] of more.props) m.put(x, k, s.v, node); else if (isFn(x)) return { ...x, props: more.props };
    }
    if (n === 'assign') return x;
    if (n === 'freeze' || n === 'seal') return x;
    if (/^(?:keys|values|entries)$/.test(n)) {
      if (x.k === 'empty') return arr([]);
      if (x.k !== 'obj' || x.open) return x.k === 'cond' ? m.choose(x.c, () => objectStatic(m, n).call([m.settle(x.a)], node), () => objectStatic(m, n).call([m.settle(x.b)], node)) : sym(`Object.${n}(${cut(m.ser(x))})`, { t: true });
      return arr([...x.props].map(([k, s]) => (n === 'keys' ? lit(k) : n === 'values' ? m.readSlot(s) : arr([lit(k), m.readSlot(s)]))));
    }
    return sym(`Object.${n}(${cut(m.ser(x))})`, { t: true });
  });
}

function list(m, v, n, node) {
  return native(n, (a, at) => {
    const items = v.k === 'arr' ? v.items.slice(0, 30) : v.k === 'empty' ? [] : [sym(`one of ${v.id}`, v.full ? { t: true } : {})];
    const open = v.k === 'sym' || v.open; const f = a[0];
    const call = (x, i) => m.callValue(f, [x.k === 'spread' ? sym(`one of ${m.ser(x.v)}`) : x, v.k === 'sym' ? sym('index') : lit(i), v], at, null);
    const same = (more = {}) => (v.k === 'sym' ? sym(`${v.id}.${n}(${cut(a.map((x) => m.ser(x)).join(','))})`, { t: true, ...more }) : arr(items, true));
    switch (n) {
      case 'map': return isFn(f) ? arr(items.map(call), open) : arr(items, true);
      case 'flatMap': return isFn(f) ? arr(items.map(call).flatMap((x) => (x.k === 'arr' ? x.items : x.k === 'empty' ? [] : [{ k: 'spread', v: x }])), open || items.length > 0) : arr(items, true);
      case 'forEach': if (isFn(f)) { const all = () => { items.forEach((x, i) => call(x, i)); return UNDEF; }; if (v.k === 'sym' && HINGE.test(v.id)) m.choose({ key: `any ${v.id}` }, all, () => UNDEF); else all(); } return UNDEF;
      case 'filter': {
        if (!open && !items.length) return arr([]);
        if (v.k === 'sym') { if (isFn(f)) call(items[0], 0); return same(); }
        if (!isFn(f)) return f && m.ser(f) === 'Boolean' || f?.name === 'Boolean' ? arr(items.filter((x) => m.truth(x) !== false), open || items.some((x) => m.truth(x) !== true)) : arr(items, true);
        const kept = []; let sure = true;
        items.forEach((x, i) => { const t = m.truth(call(x, i)); if (t === true) kept.push(x); else if (t !== false) { sure = false; kept.push({ k: 'spread', v: x }); } });
        return arr(kept, open || !sure);
      }
      case 'find': case 'findLast': {
        if (!open && !items.length) return UNDEF;
        if (v.k !== 'sym' && isFn(f) && !open) for (let i = 0; i < items.length; i++) { const t = m.truth(call(items[i], i)); if (t === true) return items[i]; if (t !== false) break; if (i === items.length - 1) return UNDEF; }
        return sym(`${cut(m.ser(v))}.find(${cut(m.ser(f))})`);
      }
      case 'some': case 'every': {
        if (!open && !items.length) return bool(n === 'every');
        if (isFn(f) && open && items.length && n === 'some' && m.hit.v && items.some((x, i) => m.truth(call(x, i)) === true)) return TRUE; // the one that failed is in the list
        if (!open && isFn(f)) { const all = items.map((x, i) => m.truth(call(x, i))); if (n === 'some' && all.includes(true)) return TRUE; if (n === 'every' && all.includes(false)) return FALSE; if (all.every((t) => typeof t === 'boolean')) return bool(n === 'every'); }
        return sym(`${cut(m.ser(v))}.${n}(${cut(m.ser(f))})`, { bool: true });
      }
      case 'includes': if (!open && a[0]?.k === 'lit' && items.every((x) => x.k === 'lit')) return bool(items.some((x) => x.v === a[0].v)); return !open && !items.length ? FALSE : sym(`${cut(m.ser(v))}.includes(${cut(m.ser(f))})`, { bool: true });
      case 'reduce': case 'reduceRight': if (!open && !items.length) return a[1] ?? UNDEF; return sym(`${cut(m.ser(v))}.reduce(${cut(m.ser(f))})`);
      case 'indexOf': case 'findIndex': if (n === 'indexOf' && !open && f?.k === 'lit' && items.every((x) => x.k === 'lit')) return lit(items.findIndex((x) => x.v === f.v)); return !open && !items.length ? lit(-1) : sym(`${cut(m.ser(v))}.${n}(${cut(m.ser(f))})`);
      case 'join': return !open && items.every((x) => x.k === 'lit') ? lit(items.map((x) => x.v).join(a[0]?.v ?? ',')) : sym(`${cut(m.ser(v))}.join()`);
      case 'at': return v.k === 'sym' || open ? sym(`${cut(m.ser(v))}.at(${m.ser(f)})`) : items.at(f?.v ?? 0) ?? UNDEF;
      case 'pop': case 'shift': return v.k === 'sym' ? sym(`${v.id}.${n}()`) : items[0] ?? UNDEF;
      case 'push': case 'unshift': if (v.k === 'arr') v.items.push(...a.slice(0, 5)); if (v.k === 'arr' && v.items.length > 60) { v.items.length = 60; v.open = true; } return lit(1);
      case 'slice': if (v.k === 'arr' && !v.open && a.every((x) => x.k === 'lit')) return arr(v.items.slice(...a.map((x) => x.v))); return v.k === 'sym' ? same() : items.length ? arr(items, true) : v;
      case 'concat': return v.k === 'sym' ? same() : arr([...items, ...a.flatMap((x) => (x.k === 'arr' ? x.items : [{ k: 'spread', v: x }]))], open || a.some((x) => x.k !== 'arr' || x.open));
      case 'sort': case 'toSorted': case 'reverse': case 'toReversed': return v.k === 'sym' ? same(v.full ? { full: true } : {}) : v;
      default: return v.k === 'sym' ? same() : items.length || open ? arr(items, true) : arr([]);
    }
  });
}

// ---------- translated texts ----------

// `t('users.delete')` is what the app's own file of texts says there. A name that is worked out, or that no file holds,
// stays unknown, unless the call brings a text of its own.
function translate(m, part = UNDEF, prefix = UNDEF) {
  const parts = (part.k === 'arr' ? part.items : [part]).filter((x) => x.k === 'lit' && typeof x.v === 'string').map((x) => x.v); const first = prefix.k === 'lit' && prefix.v ? `${prefix.v}.` : '';
  const open = [part, prefix].some((x) => !isLit(x, undefined) && x.k !== 'lit' && !(x.k === 'arr' && x.items.every((y) => y.k === 'lit'))); // a part whose name nobody knows: any text could be meant
  const t = native('t', ([key = UNDEF, ...more], node) => {
    key = m.settle(key); if (key.k === 'cond') return m.choose(key.c, () => m.callValue(t, [key.a, ...more], node, null), () => m.callValue(t, [key.b, ...more], node, null));
    const given = more.map((x) => m.settle(x)); const own = given.find((x) => x.k === 'lit' && typeof x.v === 'string') || (given[0]?.k === 'obj' && m.get(given[0], 'defaultValue'));
    const text = key.k === 'lit' && typeof key.v === 'string' && !open ? m.repo.words(first + key.v, parts, node?.mod) ?? own?.v : open ? own?.v : null;
    if (typeof text !== 'string') return sym(`t(${[key, ...given].map((x) => m.ser(x, 2)).join()})`, { t: true });
    const values = given.find((x) => x.k === 'obj'); const pieces = text.replace(/<\/?\w+\s*\/?>/g, '').split(/\{\{?\s*([\w.]+)[^{}]*\}\}?/);
    return pieces.length < 2 ? lit(pieces[0]) : m.joinText(pieces.map((s, i) => (i % 2 ? (values ? m.get(values, s) : sym(`t.${s}`)) : lit(s))));
  });
  for (const [n, f] of [['rich', t], ['markup', t]]) t.props = (t.props || new Map()).set(n, { v: f });
  return t;
}

// ---------- calls to what nobody here knows ----------

// Packages that work on this device: storage, databases in the browser, translations, files. No server is asked.
export const LOCAL = /^[^:]*(?:^|[/@-])(?:dexie|idb|localforage|async-storage|mmkv|secure-store|encrypted-storage|keychain|sqlite|pouchdb|rxdb|i18next|intl|i18n|lingui|file-system|filesystem|fs|plugin-store|preferences|clipboard|haptics|jszip|jspdf|browser-image-compression|compressorjs|heic2any|pica|qrcode|html2canvas|html-to-image|dom-to-image|papaparse|tesseract\.js|pdfjs-dist|exceljs|xlsx|ffmpeg|util|webextension-polyfill|expo-(?!auth|updates|notifications)[a-z-]+)(?:[/-][^:]*)?:/;
const NODE = /^(?:node:)?(?:fs|fs\/promises|path|os|zlib|crypto):/; // part of Node: a file, a path, a digest; never a screen, nor handed one
export const OUTSIDE = /^(?!react)(?![^:(]*\.[cm]?[jt]sx?:)[@~./\w-]+:/; // named after where it is imported from, when that is no file of this app
export function callUnknown(m, f, args, node, self, isNew = false) {
  if (f.k === 'signal' || f.k === 'lit') return UNDEF;
  if (f.k === 'client') return clientCall(m, f, args, node);
  if (f.k === 'store') return UNDEF;
  const c = node.callee; const id = (f.k === 'sym' ? f.id : m.ser(f)).replace(/^native /, '');
  const name = c?.property?.name && !c.computed ? c.property.name : c?.type === 'Identifier' && f.k === 'sym' && !/[:.]/.test(id) ? c.name : last(id);
  const out = (more) => sym(`${id}(${cut(args.map((x) => m.ser(x, 2)).join(','))})`, more);
  if (isNew) {
    if (id === 'Set' || id === 'Map') return sym(`${id}@${spot(node)}`, { t: true });
    if (OUTSIDE.test(id) && mayTell(m, args)) m.telling.add(id);
    for (const a of args) if (isFn(a)) tryOnce(m, a, node);
    return sym(`new ${id}@${spot(node)}`, { t: true, args });
  }
  if (!/^use[A-Z]/.test(name)) for (const a of args) offers(m, a, node);
  if (f.lent) { if (m.hooking || name !== 'success') m.note('unknown', { name: id, args, node }); return out(); } // who gave it is not followed (lent.mjs); a page's `toaster.success()` tells no failure
  if (f.toast || /^(?:sonner|react-hot-toast|react-toastify):/.test(id) || (/(?:toast|snackbar)/i.test(id) && /^(?:add|show|open|create|push|present|error|warning|success|message|toast\w*|enqueue\w*)$/i.test(name))) { m.note('tell', { name: id, args, node }); return sym(`toast@${spot(node)}`, { t: true }); }
  if (/Promise\.(?:all|allSettled|race|any)$/.test(id)) return together(m, name, args[0]);
  if (id === 'Promise.resolve') return ok(args[0] ?? UNDEF);
  if (id === 'Promise.reject') return { ...fail(args[0] ?? UNDEF), f: m.failed.v };
  if (/^use(?:Suspense)?(?:Infinite)?Query$/.test(name) || (/^use[A-Z]\w*Query$/.test(name) && /^[^:]*\.use|createApi/.test(id))) { if (!name.includes('Suspense')) return query(m, options(args), node); const o = options(args); m.touched?.push({ key: spot(node), node, options: obj({ queryFn: opt(m, o, 'queryFn'), suspense: TRUE }), frames: m.frames.slice(), stack: m.stack.slice() }); return sym(`suspended@${spot(node)}`, { t: true }); }
  if (name === 'useMutation') return mutation(m, options(args), node);
  if (/^use[A-Z]\w*Mutation$/.test(name) && /\.use|createApi/.test(id)) { const r = mutation(m, obj(), node); const run = r.props.get('mutateAsync').v; return arr([native('trigger', (a, at) => { const p = run.call(a, at); return p.s === 'fail' ? { ...ok(obj({ error: ERROR }), true), unwrap: p } : p; }), r]); }
  if (/^(?:fetchQuery|ensureQueryData|fetchInfiniteQuery)$/.test(name) && args[0]?.k === 'obj') { const q = opt(m, args[0], 'queryFn'); if (!isFn(q)) return m.request({ node, what: name }); const was = m.warm; m.warm = true; try { return m.later(false, () => m.callValue(q, [sym('query', { t: true })], node, null)); } finally { m.warm = was; } }
  if (/trpc/i.test(id) && /^(?:query|mutate|fetch)$/.test(name)) return m.request({ node, what: id, path: id, data: arr(args), write: name === 'mutate' });
  if (/^use[A-Z]/.test(name)) return isFn(args[0]) && /callback|event|handler|debounce|throttle|memo/i.test(name) ? args[0] : sym(`${id}@${spot(node)}`, /Client|Router|Form|Table|Virtual/.test(name) ? { t: true } : {});
  if (isFn(args[0]) && /^(?:observer|memo|connect|track|debounce|throttle|once|memoize|with[A-Z]\w*|wrap\w*|styled)$/.test(name)) return args[0];
  if (/\b(?:observer|connect|with[A-Z]\w*)\(/.test(id) && isFn(args[0])) return args[0];
  const is = isKind(m, name, args[0]); if (is) return is;
  const path = args.slice(0, 2).find((x) => x && ((x.k === 'lit' && typeof x.v === 'string') || x.parts));
  const start = path && (path.k === 'lit' ? path.v : path.parts[0].k === 'lit' ? path.parts[0].v : '');
  if (start && /^(?:\/api\/|https?:\/\/)/.test(start) && !m.initial && !/^(?:startsWith|endsWith|includes|open\w*|\w*URL|\w*[lL]ink|match|navigate|push|replace|split|test|cn|replaceAll)$/.test(name)) return m.request({ node, what: id, url: start, path: pathOf(m, path), data: arr(args), write: !READS.test(name) && args.some((x) => x?.k === 'lit' && /^(?:POST|PUT|PATCH|DELETE)$/.test(x.v)) || /^(?:post|put|patch|delete)/i.test(name) });
  if (OUTSIDE.test(id) && args[0]?.k === 'client' && args[0].kind === 'axios') return args[0]; // axiosRetry(client), setupCache(client): the client again
  if (OUTSIDE.test(id) && mayTell(m, args)) m.telling.add(way(id).replace(/\.(?:on|use|addListener|addEventListener|subscribe)$/, ''));
  if (OUTSIDE.test(id) && !m.inner && !m.writing) m.outside.add(spot(node));
  const ran = /^(?:off|unsubscribe|remove\w*Listener)$/.test(name) ? [] : args.filter(isFn).map((a) => tryOnce(m, a, node)); // a listener taken off is not called
  const bad = ran.find((p) => p?.s === 'fail' && p.f); const wait = ran.find((p) => p?.s === 'pending');
  if (QUIET.test(id)) return /^(?:localStorage|sessionStorage)/.test(id) && name === 'getItem' ? sym(`${id}(${args.map((x) => m.ser(x))})`) : out();
  if (/(?:^|\.)classList\b|^location\b|\.location\b/.test(id)) { m.note(/location/.test(id) ? 'go' : 'dom', { key: `${id}()`, val: args[0] ?? UNDEF, node }); return UNDEF; }
  if ((TELLS.test(name) && !/^(?:use|is|get|to)[A-Z]/.test(name)) || (name === 'fire' && /^(?:new )?sweetalert2/.test(id))) { m.note('tell', { name: id, args, node }); return out(); }
  if (GOES.test(name)) { m.note('go', { key: name, val: args[0] ?? UNDEF, node }); return ok(UNDEF); }
  if (/^#|^<|^document\b|^the element of/.test(id)) { if (/^(?:append|prepend|replaceChildren|insertBefore|insertAdjacent\w*|replaceWith|remove|showModal|show|close|setAttribute|removeAttribute|toggleAttribute|hidePopover|showPopover)$/.test(name)) m.note('dom', { key: `${id}()`, val: args[0] ?? UNDEF, node }); return out(); }
  if (name === 'setQueryData') { m.note('cache', { node }); return out(); }
  // What fails inside a function the parent handed down fails in the parent's hands, and it may well say so.
  if (bad && /^props of /.test(id)) m.later(true, () => { m.note('unknown', { name: id, args, node, handed: true }); return UNDEF; });
  if (/^props of /.test(id)) m.note('parent', { node }); // what it does with it, nobody here can say
  if (bad) return bad; if (wait) return wait;
  if (NODE.test(id)) return out();
  if (!QUIET_CALL.test(name) || (m.failed.v && HANDS_ON.test(name) && args.some((x) => x.err || /the error/.test(m.ser(x, 2))))) m.note('unknown', { name: id, args, node });
  return out();
}
// Buttons a library is asked to draw: `Modal.confirm({ okText: 'Delete', onOk })`, `toast('Gone', { action: { label: 'Undo', onClick } })`.
function offers(m, o, node, deep = 0) {
  if (o?.k !== 'obj') return; const text = (...names) => { for (const n of names) { const v = o.props.get(n)?.v; if (v?.k === 'lit' && typeof v.v === 'string' && v.v.trim()) return v.v.trim(); } return ''; };
  for (const [attr, s] of o.props) {
    if (/^on(?:Ok|Confirm|Accept|Continue|Proceed|Click|Press|Submit)$/.test(attr) && isFn(s.v)) m.listen({ fn: s.v, attr, node: s.v.node || node, label: text('okText', 'confirmText', 'confirmLabel', 'confirmButtonText', 'okLabel', 'label', 'title') });
    else if (!deep && /^(?:action|cancel)$/.test(attr)) offers(m, s.v, node, 1);
  }
}
function tryOnce(m, f, node) { if (f.k !== 'fn' || m.depth > 25) return null; return m.later(false, () => m.callFn(f, [sym('given', {}), sym('given 2'), sym('given 3')], node, null)); }
function together(m, name, list) {
  list = list ? m.settle(list) : arr([]);
  if (list.k !== 'arr') return ok(sym(`all of ${cut(m.ser(list))}`));
  const one = (x) => { if (x.k !== 'cond') return x; const [a, b] = [one(x.a), one(x.b)]; return [a, b].find((p) => p.k === 'promise' && (p.f || p.s !== 'ok')) || [a, b].find((p) => p.k === 'promise') || x; };
  const all = list.items.map(one).map((x) => (x.k === 'promise' ? m.flat(x) : x.k === 'client' ? settleClient(m, x, m.stack[m.stack.length - 1]) : ok(x)));
  const f = all.some((p) => p.f);
  if (all.some((p) => p.s === 'pending')) return PENDING;
  if (name === 'allSettled') return ok(arr(all.map((p) => obj({ status: lit(p.s === 'fail' ? 'rejected' : 'fulfilled'), value: p.s === 'fail' ? UNDEF : p.v, reason: p.s === 'fail' ? ERROR : UNDEF })), list.open), f);
  const bad = all.find((p) => p.s === 'fail');
  if (bad) return bad;
  return ok(name === 'all' ? arr(all.map((p) => p.v), list.open) : all[0]?.v ?? UNDEF, f);
}
