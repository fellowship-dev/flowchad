// server.js — the made-up server behind OpenSEO's Projects page. It follows the
// rules of the real one (src/server/features/projects/services/projects.ts at
// 236761ad) and keeps its data in memory, so a click has a real effect.
import { fault } from '../../.flowchad/skills/flow-mock/runtime/mock.js';

const row = (id, name, domain, createdAt, locationCode = 2840, languageCode = 'en') => ({ id, name, domain, locationCode, languageCode, createdAt });
const ACTIVE = [
  row('harbor-coffee', 'Harbor Coffee Roasters', 'harborcoffee.example', '2026-10-02 14:12:00'),
  row('tidewater', 'Tidewater Kayaks', 'tidewaterkayaks.example', '2026-09-11 09:40:00'),
  row('default', 'Default', null, '2026-08-20 18:05:00'),
];
const ARCHIVED = [
  row('old-mill', 'Old Mill Bakery', 'oldmillbakery.example', '2026-05-03 11:00:00'),
  row('spring-fair', 'Spring Fair 2026', null, '2026-02-14 16:30:00'),
];

const store = { active: [], archived: [], made: 0 };
const fillWith = (active, archived) => () => { store.active = structuredClone(active); store.archived = structuredClone(archived); store.made = 0; };

// normalizeBacklinksTarget asks for a host with a public suffix; this is as much
// of it as the mockup needs.
function domainOf(text) {
  if (!text?.trim()) return null;
  const host = text.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').split('/')[0];
  if (!/^([a-z0-9-]+\.)+[a-z]{2,}$/.test(host)) throw fault('VALIDATION_ERROR');
  return host;
}

export const server = {
  data: () => store,
  scenarios: {
    usual: fillWith(ACTIVE, ARCHIVED),
    'nothing-archived': fillWith(ACTIVE, []),
    // The real server makes a "Default" project rather than answer with none.
    'no-projects': fillWith([], []),
  },
  reads: {
    getProjects: () => store.active,
    getArchivedProjects: () => store.archived,
  },
  writes: {
    createProject: ({ name, domain, locationCode, languageCode }) => {
      const host = domainOf(domain);
      if (name === 'Default' && !host && store.active.some((p) => p.name === 'Default' && !p.domain)) throw fault('CONFLICT');
      const made = row(`new-${++store.made}`, name, host, '2026-12-11 12:00:00', locationCode, languageCode);
      store.active.unshift(made);
      return { ...made, initialAudit: host ? { status: 'started' } : null };
    },
    restoreProject: ({ archivedProjectId }) => {
      const i = store.archived.findIndex((p) => p.id === archivedProjectId);
      if (i < 0) throw fault('NOT_FOUND');
      store.active.push(...store.archived.splice(i, 1));
      return { success: true };
    },
  },
  always: { getSeoApiKeyStatus: () => ({ configured: true }) },
  requests: { '/api/auth/get-session': null },
};
