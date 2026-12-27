// runtime_text.mjs — runtime/mock.js as the text of a page's own script, for tests that make a
// page by hand. An app's build follows its imports; here each imported file is put in its place.
import fs from 'node:fs';

const mock = new URL('../.flowchad/skills/flow-mock/runtime/mock.js', import.meta.url);
export const runtime = fs.readFileSync(mock, 'utf8')
  .replace(/^import .* from '(.*)';$/gm, (_, file) => fs.readFileSync(new URL(file, mock), 'utf8'))
  .replace(/^export /gm, '');
