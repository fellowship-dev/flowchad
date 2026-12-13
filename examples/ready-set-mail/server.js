// server.js — the made-up server behind Ready Set Mail's Settings and Members pages,
// hosted. Its rules are those of the real one (src/account/routes.ts and the invites in
// src/api/router.ts at 880d9f93), kept in memory, so a click has a real effect. People, shops and domains are made up.
import { askedWith, refuse } from '../../.flowchad/skills/flow-mock/runtime/http.js';

export const EMAIL = 'nora@lanternbooks.example';
const day = (d) => Date.parse(`${d}T12:00:00Z`) / 1000;
const workspace = (id, name, role, member_count, owner_count, more = {}) => ({ id, name, role, member_count, owner_count, created_at: day('2026-08-20'), connections: [], ...more });

// Connections there are hers: `created_by` is left out.
const LANTERN = workspace('ws_lantern', 'Lantern Books', 'owner', 1, 1, { connections: [{ label: 'Lantern Books', cf_account_name: 'Lantern Books' }] });
const TIDEWATER = workspace('ws_tidewater', 'Tidewater Kayaks', 'member', 6, 2);
const TIDEWATER_HERS = { ...TIDEWATER, role: 'admin', connections: [{ label: 'Tidewater DNS', cf_account_name: 'Tidewater Kayaks' }] };
const HARBOR = workspace('ws_harbor', 'Harbor Coffee Roasters', 'owner', 4, 1);

const store = {};
const fillWith = (workspaces, more = {}) => () => { Object.assign(store, { signedIn: true, page: 'settings', workspaces: structuredClone(workspaces), cloudflare: true, invites: [], made: 0, clipboard: true, copy: null, email: { summary: true, tips: false } }, more); };

// impactOf in the real server: asked by the dialog, and again before anything is deleted.
function impact() {
  const deleted = []; const blocking = []; const connections = [];
  for (const w of store.workspaces) {
    const staying = !(w.role === 'owner' && w.member_count <= 1);
    if (w.role === 'owner' && w.owner_count === 1) { if (w.member_count > 1) blocking.push({ id: w.id, name: w.name, members: w.member_count }); else deleted.push(w.name); }
    if (staying) connections.push(...w.connections.map((c) => ({ workspace: w.name, ...c })));
  }
  return { blocking, deleted_workspaces: deleted, connections_left_behind: connections };
}

const emails = () => ({ role: 'owner', summary: { offered: true, enabled: store.email.summary }, tips: { offered: true, enabled: store.email.tips } });
const CONNECTION = { id: 'cf_lantern', label: 'Lantern Books', auth_type: 'oauth', status: 'active', status_detail: null, cf_account_id: 'acc_lantern', cf_account_name: 'Lantern Books', scopes: [], zones: [{ id: 'z1', name: 'lanternbooks.example' }, { id: 'z2', name: 'lanternpress.example' }], accounts: [{ id: 'acc_lantern', name: 'Lantern Books' }] };
const DOMAINS = ['lanternbooks.example', 'lanternpress.example'].map((domain, i) => ({ id: i + 1, domain, dmarc_policy: i ? 'none' : 'quarantine', rua_address: '', parent_id: null, created_at: day('2026-08-20'), alerts_enabled: 1, is_default: 0, cf_account_id: 'acc_lantern', verified_via: 'cloudflare' }));

// The browser's clipboard is made up too: a closed frame has none, and refusing is the point.
export const clipboard = {
  writeText: async () => {
    store.copy = store.clipboard ? 'done' : 'refused';
    if (!store.clipboard) throw new DOMException('Write permission denied.', 'NotAllowedError');
  },
};
export const PAGE = /^#\/w\/ws_lantern\/(settings|members)(\?|$)/; // the two pages there are
export const address = () => `#/w/${LANTERN.id}/${store.page}`; // where a scenario opens

export const server = {
  data: () => store,
  scenarios: {
    usual: fillWith([LANTERN, TIDEWATER]),
    'left-behind': fillWith([LANTERN, TIDEWATER_HERS]),
    'others-remain': fillWith([LANTERN, HARBOR]),
    'cloudflare-down': fillWith([LANTERN, TIDEWATER], { cloudflare: false }),
    'sole-member': fillWith([LANTERN, TIDEWATER], { page: 'members' }),
    'no-clipboard': fillWith([LANTERN, TIDEWATER], { page: 'members', clipboard: false }),
  },
  network: askedWith({
    'GET /api/account': 'previewDeletion',
    'DELETE /api/account': 'deleteAccount',
    'GET /api/team': 'members',
    'GET /api/team/invites': 'invites',
    'POST /api/team/invite': 'createInvite',
    'DELETE /api/team/invites/:id': 'revokeInvite',
    'GET /api/auth/status': 'status',
    'GET /api/me': 'me',
    'POST /api/auth/logout': 'signOut',
    'GET /api/auth/signup/pending': 'pendingSignup',
    'GET /api/workspaces': 'workspaces',
    'PATCH /api/workspaces/:id': 'renameWorkspace',
    'GET /api/domains': 'domains',
    'GET /api/version': 'version',
    'GET /api/billing': 'billing',
    'GET /api/email-preferences': 'emails',
    'PUT /api/email-preferences': 'setEmail',
    'GET /api/cloudflare/connections': 'cloudflare',
    'GET /api/mcp/connections': 'agents',
    'GET /api/metrics/google/connections': 'google',
  }),
  reads: { previewDeletion: () => ({ email: EMAIL, ...impact() }) },
  writes: {
    deleteAccount: ({ body }) => {
      if (body?.confirm?.trim().toLowerCase() !== EMAIL) throw refuse(400, { error: 'type your account email address to confirm', code: 'confirm_required' });
      const { blocking, deleted_workspaces } = impact();
      if (blocking.length) throw refuse(409, { error: `you are the only owner of ${blocking.map((b) => `"${b.name}"`).join(', ')}, which has other members or cannot be deleted: transfer ownership to another member first (or delete the workspace)`, code: 'transfer_required', workspaces: blocking });
      if (!store.cloudflare) throw refuse(502, { error: `Cloudflare cannot be reached for ${DOMAINS[0].domain}; nothing was deleted. Fix that (or reconnect Cloudflare) and try again.`, code: 'cloudflare_preflight_failed' });
      Object.assign(store, { signedIn: false, workspaces: [] });
      return { ok: true, deleted_workspaces };
    },
    createInvite: ({ body }) => {
      const email = body.email.toLowerCase().trim(); if (email === EMAIL) throw refuse(409, { error: 'already a member' });
      const now = Math.floor(Date.now() / 1000); const kept = store.invites.filter((i) => i.email !== email); const replaced = store.invites.length - kept.length;
      store.invites = [...kept, { id: `invite-${++store.made}`, email, role: body.role, invited_by: EMAIL, created_at: now, expires_at: now + 7 * 24 * 3600 }];
      return { token: `5b0c7d1e-3f52-4c1a-9a86-${String(store.made).padStart(12, '0')}`, replaced };
    },
  },
  // The rest of both pages. It answers at once: no flow is about it.
  always: {
    // The sign-in page's human check is Cloudflare's own box, and is left out.
    status: () => ({ configured: true, mode: 'saas', signup_open: true, signin_available: true, oauth_providers: [], prefill: { name: '', email: '' }, product_analytics: false, turnstile_site_key: null, custom_domain: null, base_domain: null, has_domain: true, help_url: 'https://booking.example/max', signin_codes: true, signin_codes_reason: 'hosted', legal: { terms_url: 'https://readysetmail.com/terms', privacy_url: 'https://readysetmail.com/privacy', operator_name: null } }),
    me: () => { if (!store.signedIn) throw refuse(401, { error: 'authentication required' }); return { user: { id: 'u_nora', email: EMAIL, name: 'Nora Whitfield' }, role: 'owner', workspace_id: LANTERN.id, kind: 'session' }; },
    members: () => ({ users: [{ id: 'u_nora', email: EMAIL, name: 'Nora Whitfield', role: 'owner', last_login_at: day('2026-12-01'), created_at: day('2026-08-20') }], current_user_id: 'u_nora' }),
    invites: () => ({ invites: store.invites }),
    revokeInvite: ({ params }) => { store.invites = store.invites.filter((i) => i.id !== params.id); return { ok: true }; },
    signOut: () => { store.signedIn = false; return { ok: true }; },
    pendingSignup: () => ({ pending: false }),
    workspaces: () => ({ workspaces: store.workspaces.map(({ connections, ...w }) => w) }),
    renameWorkspace: ({ params, body }) => { store.workspaces.find((w) => w.id === params.id).name = body.name; return { ok: true }; },
    domains: () => ({ domains: DOMAINS, pending_claims: [], first_run_domain: null }),
    version: () => ({ current: '3.0.0', latest: null, status: 'off', update_available: false, release_url: '' }),
    billing: () => ({ enabled: true, role: 'owner', can_manage: true, billing_email: null, has_customer: false, card_on_file: false, card: null, offer: null, offer_problem: null, orders: [], terms_url: null, refund_policy_url: null }),
    emails, setEmail: ({ body }) => { store.email[body.kind] = body.enabled; return emails(); },
    cloudflare: () => ({ connections: [CONNECTION], accounts: [{ id: 'acc_lantern', name: 'Lantern Books', domains: 2, state: 'working', connected_by: EMAIL, connected_at: day('2026-08-20'), connections: [{ id: CONNECTION.id, label: CONNECTION.label, status: 'active' }] }], oauth: { available: true, scopes: [], via_relay: false }, token_paste: true, encryption_configured: true }),
    agents: () => ({ connections: [] }),
    google: () => ({ configured: false, connections: [] }),
  },
};
