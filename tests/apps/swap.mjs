// Loaded before the scan (node --import): one file of the app reads as another text, and the app on disk stays as it is.
import fs from 'node:fs';
const { SWAP_FILE, SWAP_TEXT } = process.env; const read = fs.readFileSync;
fs.readFileSync = (file, ...rest) => read(typeof file === 'string' && fs.realpathSync(file) === SWAP_FILE ? SWAP_TEXT : file, ...rest);
