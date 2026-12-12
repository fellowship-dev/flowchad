// licences.mjs — licence texts for the packages that declare a licence and leave its
// text out of the package. Each was copied from the repository the package is made in:
// vercel/ai (its notice, and the Apache licence it names), remeda/remeda and
// FormidableLabs/victory. The build stops when another package needs one.
import fs from 'node:fs';

const text = (name) => fs.readFileSync(new URL(`licences/${name}.txt`, import.meta.url), 'utf8').trim();
export const texts = { '@ai-sdk/provider-utils': text('ai-sdk'), remeda: text('remeda'), 'victory-vendor': text('victory') };
