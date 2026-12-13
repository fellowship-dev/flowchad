// states.js — how to tell which state the deletion of an account is in, today and in
// the proposal. Every id is a state of flows/delete-account.md. Today the dialog says
// nothing while the preview loads or when it failed: there, only the server's side of
// it tells the states apart.
import { EMAIL } from './server.js';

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

export const regions = {
  delete: {
    'delete.closed': (see) => see.on() && !dialog(see).open,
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
