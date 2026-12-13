// boundary.mjs — a Vite plugin that swaps an app's server boundary for a
// made-up server, and nothing else: every component, style and client library
// stays the app's own.
//
//   root, entry       the app's folder, and one of its own source files: a mockup's
//                     packages are looked up from there
//   serverFunctions   folder of files whose exports call the server (TanStack
//                     Start's createServerFn). Each export becomes a call to
//                     the made-up server, by its own name. Left out for an app that
//                     uses fetch(): its requests are answered in the page (http.js).
//   routes            folder of route files. A .ts file there only answers
//                     requests, so it becomes a route that shows nothing. Optional.
//   cloudflare:*      exists on the server only: touching it is an error.
//   edits             [{ file, find, replace }] single changes to the app's own
//                     files, each found exactly once or the build stops. For a
//                     line that cannot work away from a server, and for faults
//                     planted to prove that the checker finds them.
//
// An export this cannot classify stops the build. A guess would be a screen
// that looks right and is not. Node built-ins only.

import path from 'node:path';

export class BoundaryError extends Error {}

const NAME = '([A-Za-z_$][\\w$]*)';

// The stand-in for one file of server functions.
export function stubServerFunctions(source, file = 'source') {
  const out = [];
  for (const [i, line] of source.split(/\r?\n/).entries()) {
    if (!/^export\b/.test(line) || /^export\s+(declare\s+)?(type|interface)\b/.test(line)) continue;
    const m = line.match(new RegExp(`^export\\s+const\\s+${NAME}\\s*=\\s*createServerFn\\b`));
    if (!m) throw new BoundaryError(`${file}:${i + 1}: cannot tell what this exports: ${line.trim()}`);
    out.push(`export const ${m[1]} = (input) => globalThis.flowMock.call(${JSON.stringify(m[1])}, input?.data);`);
  }
  if (!out.length) throw new BoundaryError(`${file}: exports no server function`);
  return `${out.join('\n')}\n`;
}

// The stand-in for a route that only answers requests.
export function stubRoute(source, file = 'source') {
  const m = source.match(/createFileRoute\(\s*("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')\s*,?\s*\)/);
  if (!m) throw new BoundaryError(`${file}: no createFileRoute("…") to keep`);
  return `import { createFileRoute } from '@tanstack/react-router';\nexport const Route = createFileRoute(${m[1]})({});\n`;
}

const CLOUDFLARE = `const gone = (name) => new Proxy(function () {}, {
  get: (_, key) => { throw new Error('cloudflare: ' + name + '.' + String(key) + ' exists on the server only'); },
  apply: () => { throw new Error('cloudflare: ' + name + '() exists on the server only'); },
});
export const env = gone('env');
export const waitUntil = gone('waitUntil');
export class WorkerEntrypoint {}
export class DurableObject {}
export class WorkflowEntrypoint {}
export class RpcTarget {}
`;

export function edit(source, edits, file) {
  for (const p of edits) {
    if (source.split(p.find).length !== 2) throw new BoundaryError(`${file}: "${p.find.slice(0, 60)}" must be there exactly once to be changed`);
    source = source.replace(p.find, () => p.replace);
  }
  return source;
}

export function boundary({ root, entry, serverFunctions, routes, edits = [] }) {
  const inRoot = (id) => { const rel = path.relative(root, id.split('?')[0]).split(path.sep).join('/'); return rel.startsWith('..') ? null : rel; };
  const seen = { functions: 0, routes: 0, edited: new Set() };
  return {
    name: 'flow-mock-boundary',
    enforce: 'pre',
    async resolveId(id, importer) {
      if (id.startsWith('cloudflare:')) return `\0${id}`;
      // A mockup's own files live outside the app and use the app's packages.
      if (importer && !/^[./\0]/.test(id) && !path.isAbsolute(id) && inRoot(importer.replace(/^\0/, '')) === null) {
        return this.resolve(id, path.join(root, entry), { skipSelf: true });
      }
      return null;
    },
    async load(id) {
      if (id.startsWith('\0cloudflare:')) return CLOUDFLARE;
      const rel = id.startsWith('\0') ? null : inRoot(id);
      if (rel === null || id.includes('?')) return null;
      const read = async () => String(await this.fs.readFile(id, { encoding: 'utf8' }));
      if (serverFunctions && rel.startsWith(`${serverFunctions}/`)) { seen.functions++; return stubServerFunctions(await read(), rel); }
      if (routes && rel.startsWith(`${routes}/`) && rel.endsWith('.ts')) { seen.routes++; return stubRoute(await read(), rel); }
      const mine = edits.filter((e) => e.file === rel);
      if (!mine.length) return null;
      mine.forEach((e) => seen.edited.add(e));
      return edit(await read(), mine, rel);
    },
    buildEnd(error) {
      if (error) return;
      if (serverFunctions && !seen.functions) throw new BoundaryError(`nothing was swapped: is "${serverFunctions}" the folder of server functions?`);
      if (seen.edited.size !== edits.length) throw new BoundaryError('a change is to a file the app never loads');
      this.info(`made-up server: ${seen.functions} files of server functions, ${seen.routes} request-only routes, ${edits.length} edits`);
    },
  };
}
