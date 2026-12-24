// page.mjs — the scan as one page: nothing loaded from elsewhere, and every
// word that came from the repository written as text.
import { alike, doubtLines, place, readLines, short, usedAt } from './scan.mjs';
import { plain } from './source.mjs';

export const esc = (s) => plain(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const CSS = `
:root { --page: #f3f4f1; --card: #fff; --ink: #1c211d; --soft: #566058; --line: #d5dad3; --mark: #a34a08; --mark-soft: #fbe9d7; color-scheme: light dark; }
@media (prefers-color-scheme: dark) { :root { --page: #141815; --card: #1e2420; --ink: #e9ede8; --soft: #a0aba2; --line: #353e37; --mark: #f2a35c; --mark-soft: #3b2917; } }
* { box-sizing: border-box; }
body { margin: 0; background: var(--page); color: var(--ink); font: 16px/1.5 system-ui, sans-serif; }
main { max-width: 860px; margin: 0 auto; padding: 24px 16px 64px; }
h1 { margin: 0 0 4px; font-size: 26px; line-height: 1.2; overflow-wrap: anywhere; }
h2 { margin: 40px 0 12px; font-size: 19px; line-height: 1.3; }
.read, .soft { margin: 0; color: var(--soft); font-size: 14px; overflow-wrap: anywhere; }
.trouble { margin: 20px 0; padding: 14px 16px; border-radius: 10px; background: var(--mark-soft); color: var(--mark); font-weight: 600; }
ol, ul { margin: 0; padding: 0; list-style: none; }
.fault { margin: 0 0 14px; padding: 16px; border: 1px solid var(--line); border-radius: 12px; background: var(--card); }
.fault h3 { margin: 0 0 8px; font-size: 17px; line-height: 1.4; font-weight: 600; overflow-wrap: anywhere; }
.n { color: var(--mark); font-variant-numeric: tabular-nums; }
.where { margin: 0 0 8px; font: 13px/1.5 ui-monospace, monospace; overflow-wrap: anywhere; }
pre { margin: 0 0 10px; padding: 10px 12px; border-radius: 8px; background: var(--page); font: 13px/1.5 ui-monospace, monospace; overflow-x: auto; tab-size: 2; }
pre i { display: inline-block; min-width: 3.5em; color: var(--soft); font-style: normal; user-select: none; }
summary { min-height: 44px; padding: 10px 0; cursor: pointer; font-weight: 600; }
:focus-visible { outline: 3px solid var(--mark); outline-offset: 2px; }
li.row { padding: 10px 0; border-top: 1px solid var(--line); overflow-wrap: anywhere; }
`;

const fault = ({ first: f, more }, i) => `<li class="fault" id="f${i + 1}"><h3><span class="n">${i + 1}.</span> ${esc(f.says)}</h3>
<p class="where">${esc(f.file)}:${f.line}${f.component ? ` · ${esc(f.component)}` : ''}${usedAt(f) ? `<br>${esc(usedAt(f))}` : ''}</p>
<pre tabindex="0">${f.code.map((l) => `<i>${l.n}</i>${esc(l.s)}`).join('\n')}</pre>
<p class="soft">${esc(f.why)} Score ${f.score}. How sure: ${esc(f.sure)}. Rule ${f.rule}: ${esc(f.title.toLowerCase())}.${f.note ? ` ${esc(f.note[0].toUpperCase() + f.note.slice(1))}.` : ''}</p>
${f.screens.length ? `<p class="soft">Screens: ${f.screens.slice(0, 12).map(esc).join(', ')}${f.screens.length > 12 ? ` and ${f.screens.length - 12} more` : ''}</p>` : ''}${more.length ? `<details><summary>The same in ${more.length} more ${more.length === 1 ? 'place' : 'places'}</summary><ul>${more.map((x) => `<li class="row">${esc(short(x))}<p class="where">${esc(place(x))}</p></li>`).join('')}</ul></details>` : ''}</li>`;

export function page(r, doubts) {
  const n = r.findings.length;
  const faults = r.trouble ? `<p class="trouble">${esc(r.headline.text)}</p>` : `<h2>${esc(r.headline.text)}</h2>${n ? `<ol>${alike(r.findings).map(fault).join('\n')}</ol>` : ''}`;
  const aside = !r.trouble && r.aside.length ? `<h2>Apart</h2><details><summary>${r.aside.length} ${r.aside.length === 1 ? 'part' : 'parts'} of a screen quietly missing when a request fails</summary><p class="soft">Often meant: a banner or a hint that is better left out. Worth one look.</p><ul>${r.aside.map((f) => `<li class="row">${esc(f.says)}<p class="where">${esc(f.file)}:${f.line}</p></li>`).join('')}</ul></details>` : '';
  const [told, ...places] = doubtLines(r, doubts);
  const unsure = told ? `<h2>Could not tell</h2><p class="soft">${esc(told)}</p><ul>${places.map((l) => `<li class="row">${esc(l)}</li>`).join('')}</ul>` : '';
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
<title>${esc(r.repo)}: faults in how its screens handle state</title><style>${CSS}</style></head>
<body><main><h1>${esc(r.repo)}</h1>
${readLines(r).map((l) => `<p class="read">${esc(l)}</p>`).join('\n')}
${faults}
${aside}
${unsure}
</main></body></html>
`;
}
