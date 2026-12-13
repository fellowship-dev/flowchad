// states.js — how to tell, from the page itself, which state each part of it is
// in. Every id here is a state of flows/*.md, and the checker holds them to
// each other. `see` is described in flow-mock/runtime/mock.js.

const PAGE = '[data-slot=sidebar-inset]';
const ROWS = `${PAGE} a[href^="/p/"][href$="/settings"]`;
const RESTORE = `${PAGE} section li button`;
// The archived part is a <section> of its own: what it says of itself is not about the list.
const LIST_ERROR = `${PAGE} [data-slot=alert]:not(section *)`;
const DIALOG = '[data-slot=dialog-content]';
const ERRORS = `${DIALOG} [data-slot=field-error]`;

const list = (see) => {
  const rows = see.sees(ROWS); const error = see.sees(LIST_ERROR); const again = see.sees(`${LIST_ERROR} button[aria-busy=true]`);
  return { rows, error, again, waiting: see.sees(`${PAGE} [data-slot=skeleton]:not(section *)`), nothing: !rows && see.sees(`${PAGE} ul:empty`) };
};

// The archived part shows nothing at all while it loads, when it failed and when
// there is nothing: there, only the server's last answer tells the states apart.
const archived = (see) => {
  const buttons = see.all(RESTORE); const last = see.notices().filter((n) => n.after === 'restoreProject' && !n.old).at(-1);
  return {
    rows: buttons.length > 0,
    busy: buttons.length > 0 && buttons.every((b) => b.disabled),
    message: last?.outcome,
    answer: see.outcome('getArchivedProjects'),
    asking: see.waiting('getArchivedProjects'),
  };
};

const dialog = (see) => {
  const last = see.notices().filter((n) => n.after === 'createProject' && !n.old).at(-1);
  return {
    open: see.on() && see.sees(DIALOG),
    busy: see.sees(`${DIALOG} button[type=submit][aria-busy=true]`),
    countries: see.sees('[data-slot=combobox-content]'),
    languages: see.sees('[data-slot=select-content]'),
    error: see.all(ERRORS).map((e) => e.textContent).join(' '),
    // this dialog's own try: a message may still be there from one that was closed
    failed: last?.outcome === 'failed' && see.tried(`${DIALOG} form`) === 'failed',
  };
};
const quiet = (d) => d.open && !d.busy && !d.countries && !d.languages;

export const regions = {
  list: {
    'list.loading': (see) => { const l = list(see); return see.on() && l.waiting && !l.rows && !l.error; },
    'list.shown': (see) => { const l = list(see); return see.on() && l.rows && !l.error; },
    'list.empty': (see) => { const l = list(see); return see.on() && l.nothing && !l.error; },
    'list.failed': (see) => { const l = list(see); return see.on() && !l.rows && l.error; },
    'list.outdated': (see) => { const l = list(see); return see.on() && l.rows && l.error && !l.again; },
    'list.refreshing': (see) => { const l = list(see); return see.on() && l.rows && l.error && l.again; },
  },
  archived: {
    'archived.loading': (see) => { const a = archived(see); return see.on() && !a.rows && !a.message && (!a.answer || (a.answer === 'failed' && a.asking)); },
    'archived.none': (see) => { const a = archived(see); return see.on() && !a.rows && !a.message && a.answer === 'answered'; },
    'archived.failed': (see) => { const a = archived(see); return see.on() && !a.rows && !a.message && a.answer === 'failed' && !a.asking; },
    'archived.shown': (see) => { const a = archived(see); return see.on() && a.rows && !a.busy && !a.message && a.answer === 'answered'; },
    'archived.restoring': (see) => { const a = archived(see); return see.on() && a.rows && a.busy; },
    'archived.restored': (see) => { const a = archived(see); return see.on() && !a.busy && a.message === 'answered' && a.answer === 'answered'; },
    'archived.outdated': (see) => { const a = archived(see); return see.on() && a.rows && !a.busy && a.message !== 'failed' && a.answer === 'failed'; },
    'archived.not_restored': (see) => { const a = archived(see); return see.on() && !a.busy && a.message === 'failed'; },
  },
  create: {
    'create.closed': (see) => see.on() && !dialog(see).open,
    'create.open': (see) => { const d = dialog(see); return quiet(d) && !d.error && !d.failed; },
    'create.country': (see) => { const d = dialog(see); return d.open && d.countries; },
    'create.language': (see) => { const d = dialog(see); return d.open && d.languages; },
    'create.name_missing': (see) => { const d = dialog(see); return quiet(d) && d.error.includes('name is required'); },
    'create.saving': (see) => { const d = dialog(see); return d.open && d.busy; },
    'create.domain_refused': (see) => { const d = dialog(see); return quiet(d) && d.error.includes('valid domain'); },
    'create.name_refused': (see) => { const d = dialog(see); return quiet(d) && d.error.includes('already exists'); },
    'create.failed': (see) => { const d = dialog(see); return quiet(d) && !d.error && d.failed; },
    'create.created': (see) => !see.on() && see.lastWrite()?.name === 'createProject' && see.lastWrite().outcome === 'answered',
  },
};
