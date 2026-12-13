// notices.mjs — a Vite plugin that writes NOTICES.txt: the licence of everything
// the built page holds, read from the packages that went into it. A package that
// declares no licence, or declares one and brings no text of it, stops the build;
// so does a font that the page uses, since a font's licence asks for its own text.
//
//   root       the app's folder; its LICENSE comes first
//   app        the app's name
//   texts      { 'package name': 'the text' } for a package that forgot its file,
//              looked up by a person at the place the package was made
//   files      { 'font.woff2': 'the text' } the same for a font
//
// Files that nothing in the page refers to are left out of the build: they would
// be given away for no use. Node built-ins only.

import fs from 'node:fs';
import path from 'node:path';

export class NoticeError extends Error {}
const TEXT = /^(licen[cs]e|copying|notice|ofl)([-._].*)?$/i;

// The folder of the package a module comes from, or null for the app's own code.
export function packageOf(id) {
  const file = id.replace(/^\0/, '').split('?')[0].split(path.sep).join('/');
  const m = file.match(/^(.*\/node_modules\/(?:@[^/]+\/)?[^/]+)\//);
  return m ? m[1] : null;
}

export function noticeOf(dir, texts = {}) {
  const { name, version, license, licenses, author } = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
  const kind = (typeof license === 'string' ? license : license?.type) || licenses?.map((l) => l.type || l).join(' or ') || null;
  const found = fs.readdirSync(dir).filter((f) => TEXT.test(f) && fs.statSync(path.join(dir, f)).isFile()).sort();
  const text = found.map((f) => fs.readFileSync(path.join(dir, f), 'utf8').trim()).join('\n\n') || texts[name] || null;
  return { name, version, kind, text, author: typeof author === 'string' ? author : author?.name };
}

// The packages a style sheet pulls in with @import or @plugin, and theirs: also by way
// of one file of a package, and of the files that one is made of.
const AT = /@(?:import|plugin)\s+["'](?:(\.[^"']*)|((?:@[^/"']+\/)?[^."'/@:][^/"':]*)(?:\/([^"':]*))?)["']/g;
export function styledBy(file, found = new Set(), read = new Set()) {
  if (read.has(file) || !fs.existsSync(file) || !fs.statSync(file).isFile()) return found; read.add(file);
  for (const [, near, name, part] of fs.readFileSync(file, 'utf8').matchAll(AT)) {
    if (near) { styledBy(path.resolve(path.dirname(file), near), found, read); continue; }
    let dir = path.dirname(file); while (dir !== path.dirname(dir) && !fs.existsSync(path.join(dir, 'node_modules', name))) dir = path.dirname(dir);
    if (!fs.existsSync(path.join(dir, 'node_modules', name))) throw new NoticeError(`${file} pulls in ${name}, which is not there`);
    const at = fs.realpathSync(path.join(dir, 'node_modules', name)); found.add(at);
    const { style, main, exports: e } = JSON.parse(fs.readFileSync(path.join(at, 'package.json'), 'utf8'));
    const way = part ? e?.[`./${part}`] ?? part : e?.['.'] ?? e; const css = typeof way === 'string' ? way : way?.style ?? way?.default;
    for (const f of part ? [css] : [style, css, main]) if (typeof f === 'string' && f.endsWith('.css')) styledBy(path.join(at, f), found, read);
  }
  return found;
}

export function notices({ root, app, texts = {}, files = {} }) {
  return {
    name: 'flow-mock-notices',
    enforce: 'post',
    generateBundle: {
      order: 'post',
      handler(_, bundle) {
        const all = Object.values(bundle); const dirs = new Set(); const strangers = new Set(); const inner = new Map();
        const own = path.join(root, 'node_modules');
        const code = all.filter((f) => f.type === 'chunk');
        for (const c of code) for (const [id, m] of Object.entries(c.modules)) {
          if (!m.renderedLength) continue;
          const tool = id.match(/^\0(vite|rolldown)\b/)?.[1]; const dir = packageOf(id);
          if (dir) {
            dirs.add(dir);
            // code of somebody else inside a package has its licence beside it
            for (let d = path.dirname(id.split('?')[0]); d.length > dir.length; d = path.dirname(d)) for (const f of fs.existsSync(d) ? fs.readdirSync(d) : []) if (TEXT.test(f) && fs.statSync(path.join(d, f)).isFile()) inner.set(path.join(d, f), `${path.basename(dir)}, ${path.relative(dir, d)}`);
          } else if (tool === 'vite' || tool === 'rolldown') dirs.add(fs.realpathSync(tool === 'vite' ? path.join(own, 'vite') : path.join(fs.realpathSync(path.join(own, 'vite')), '../rolldown')));
          else if (id.startsWith('\0')) strangers.add(id.slice(1)); // made by a tool, so somebody's: nobody can say whose
        }
        // styles that were pulled in by another style are no module of their own
        for (const id of this.getModuleIds()) if (/\.css(\?|$)/.test(id) && !id.startsWith('\0')) for (const d of styledBy(id.split('?')[0])) dirs.add(d);
        const gone = []; const fonts = [];
        for (const f of all.filter((x) => x.type === 'asset')) {
          const name = path.posix.basename(f.fileName);
          const used = all.some((x) => x !== f && String(x.type === 'chunk' ? x.code : x.source).includes(name));
          if (!used) { gone.push(f.fileName); delete bundle[f.fileName]; } else if (/\.(woff2?|ttf|otf)$/.test(name)) fonts.push(name);
        }
        const found = [...dirs].map((d) => noticeOf(d, texts)).sort((a, b) => (`${a.name} ${a.version}` < `${b.name} ${b.version}` ? -1 : 1));
        const bad = [...[...strangers].map((id) => `${id} was put in by a tool, and belongs to no package known here`), ...found.filter((n) => !n.kind).map((n) => `${n.name} ${n.version} declares no licence`), ...found.filter((n) => n.kind && !n.text).map((n) => `${n.name} ${n.version} (${n.kind}, ${n.author || 'no author'}) brings no text of its licence`), ...fonts.filter((f) => !Object.keys(files).some((k) => f.startsWith(k))).map((f) => `the font ${f} has no licence text`)];
        if (bad.length) throw new NoticeError(`cannot write the notices:\n  ${bad.join('\n  ')}`);
        const seen = new Set(); const out = [[app, fs.readFileSync(path.join(root, 'LICENSE'), 'utf8').trim()], ...found.map((n) => [`${n.name} ${n.version} (${n.kind})`, n.text]), ...[...inner].sort().map(([f, where]) => [where, fs.readFileSync(f, 'utf8').trim()]), ...fonts.map((f) => [f, files[Object.keys(files).find((k) => f.startsWith(k))]])].filter(([k]) => !seen.has(k) && seen.add(k));
        this.emitFile({ type: 'asset', fileName: 'NOTICES.txt', source: `This page is a mockup. It holds the code below, each part under its own licence.\n\n${out.map(([k, t]) => `${'='.repeat(72)}\n${k}\n${'='.repeat(72)}\n\n${t}\n`).join('\n')}` });
        this.info(`notices: ${out.length} licences; left out, as nothing refers to them: ${gone.join(', ') || 'nothing'}`);
      },
    },
  };
}
