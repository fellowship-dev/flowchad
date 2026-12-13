// states.js — how to tell which state the deletion of an account and the invitation of a
// member are in, today and in the proposal. Every id is a state of flows/*.md. Today the dialog says
// nothing while the preview loads or when it failed: there, only the server's side of
// it tells the states apart.
import { EMAIL, server } from './server.js';

const FIELD = '#confirm-account-delete'; const FORM = `[role=dialog] form:has(${FIELD})`;

const dialog = (see) => {
  const open = see.on() && see.sees(FORM); const field = see.all(FIELD)[0];
  const busy = open && see.sees(`${FORM} button[type=submit][aria-busy=true]`);
  const refused = open && !busy && see.sees(`${FORM} [role=alert]`, 'You are the only owner of');
  const failed = open && !busy && !refused && see.tried(FORM) === 'failed';
  const asking = see.waiting('previewDeletion'); const outcome = see.outcome('previewDeletion');
  const preview = outcome === 'answered' ? 'shown' : asking ? 'loading' : outcome;
  return { open, busy, refused, failed, quiet: open && !busy && !refused && !failed, preview, typed: field?.value.trim().toLowerCase() === EMAIL, left: see.sees(`${FORM} [data-testid=connections-left-behind]`) };
};
const still = (preview, typed) => (see) => { const d = dialog(see); return d.quiet && d.preview === preview && d.typed === typed; };

// Today the message says that the link was copied when it was not: whether it was is
// known from the clipboard.
const invite = (see) => {
  const form = 'form:has(#invite-email)'; if (!see.on() || !see.sees(form)) return null;
  if (see.waiting('createInvite')) return 'creating';
  if (!see.sees('[data-testid=invite-link]')) return see.tried(form) === 'failed' ? 'failed' : 'ready';
  const said = see.notices().some((n) => n.text.includes('Invite link copied')); const refused = see.sees(`${form} ~ [role=status] [role=alert]`, 'Could not copy');
  if (!said && !refused) return 'link';
  return server.data().copy === 'done' ? 'copied' : 'not_copied';
};

export const regions = {
  invite: Object.fromEntries(['ready', 'creating', 'failed', 'link', 'copied', 'not_copied'].map((s) => [`invite.${s}`, (see) => invite(see) === s])),
  delete: {
    'delete.closed': (see) => see.on() && window.location.hash.includes('/settings') && !dialog(see).open,
    'delete.checking': still('loading', false),
    'delete.unchecked': still('failed', false),
    'delete.listed': (see) => still('shown', false)(see) && !dialog(see).left,
    'delete.left_behind': (see) => still('shown', false)(see) && dialog(see).left,
    'delete.typed_checking': still('loading', true),
    'delete.typed_unchecked': still('failed', true),
    'delete.typed': still('shown', true),
    'delete.deleting': (see) => dialog(see).busy,
    'delete.refused': (see) => dialog(see).refused,
    'delete.failed': (see) => dialog(see).failed,
    'delete.deleted': (see) => !see.on() && see.lastWrite()?.name === 'deleteAccount' && see.lastWrite().outcome === 'answered',
  },
};
