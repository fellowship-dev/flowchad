// plan.mjs — what the checker tries on OpenSEO's Projects page, and what it
// leaves out. Every limit is said in `bounds`, which the report repeats.

export const title = "OpenSEO's Projects page";
export const intro = "Made from OpenSEO's own components. Tap anything, or pick a state.";
export const left = 'OpenSEO went on to another page. This mockup covers the Projects page only.';
export const order = ['list', 'archived', 'create'];
export const viewport = { width: 1200, height: 900 };

// what the app asks the server for, in words
export const calls = {
  getProjects: 'load the projects',
  getArchivedProjects: 'load the archived projects',
  createProject: 'create the project',
  restoreProject: 'restore the project',
};

const NAME = 'textbox:Name'; const WEBSITE = 'textbox:Domain (optional)';
export const fills = [
  { name: 'a name and a website', values: { [NAME]: 'Lantern Books', [WEBSITE]: 'lanternbooks.example' } },
  { name: 'a website that is not one', values: { [NAME]: 'Lantern Books', [WEBSITE]: 'lantern books' } },
  { name: 'the name Default, no website', values: { [NAME]: 'Default', [WEBSITE]: '' } },
];

// the arrow at the end of the country field has no name of its own
const PICKERS = ['combobox:Country', 'combobox:Language', 'button:'];
export const explorations = [
  { name: 'three projects, two archived', scenario: 'usual', skip: PICKERS },
  { name: 'nothing archived', scenario: 'nothing-archived', skip: PICKERS },
  { name: 'the dialog with its country and language lists, over a loaded page', scenario: 'nothing-archived', start: [{ do: 'answer', call: 'getProjects' }, { do: 'answer', call: 'getArchivedProjects' }] },
  { name: 'no projects at all, which the real server never sends', scenario: 'no-projects', skip: PICKERS, whatIf: true },
];

export const bounds = [
  'One window, 1200 by 900. The sidebar and the top bar belong to the whole app and were not used; they hold a second New project.',
  'One row stands for every row of its list: the first project, the first archived project, the first country that is not chosen yet.',
  'Three ways to fill in the form, each a name and a website at once, not every text a person could type.',
  'A failing call fails on every one of its retries, with the waits between them skipped. A call that fails once and then works was not tried.',
  'The country and language lists were opened only over a page that had finished loading.',
  'Several messages that say the same count as one, and a few seconds passing removes all of them.',
  'Not tried: the keyboard other than Escape, a lost connection, coming back to a tab after five minutes, two people at once.',
];
