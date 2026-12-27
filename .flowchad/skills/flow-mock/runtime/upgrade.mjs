// upgrade.mjs — what an app whose mockup was written before `mock.gallery` is told: by mock.js in
// the page, and by scripts/gallery.mjs in Node (which warns when it imports a .js module from here).
export const UPGRADE = 'A mockup written before `mock.gallery` has to move its opening code into `mock.gallery({ render })`: see flow-mock/references/setup.md, "Upgrading an older mockup".';
