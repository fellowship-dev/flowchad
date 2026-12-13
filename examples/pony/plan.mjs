// plan.mjs — the words of the page. No search is made here: the paths in found.json
// were written by hand and are walked in both builds each time.
export const title = 'The Prancing Pony: the room note and earlier lines, today and proposed';
export const intro = '';
export const source = "Made from The Prancing Pony's own page and components (AGPL-3.0), around a made-up inn with made-up people. Source: github.com/fellowship-dev/prancing-pony and examples/pony in github.com/fellowship-dev/flowchad.";
export const search = "The Prancing Pony's chat page twice, side by side: as it works today and with a proposed fix, both made from its own components around a made-up inn. Pick any state of the room note or of Load earlier lines and both sides go to it; click in either. Today, a moderator whose note did not load gets an empty field, and Save clears the note for everyone. On a phone, switch between Today and Proposed.";
export const left = 'The page went elsewhere.';
export const order = ['change', 'note', 'earlier'];
export const calls = { getNote: "load the room's note", saveNote: 'save the note', getEarlier: 'load the earlier lines' };
