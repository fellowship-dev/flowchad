// plan.mjs — what the checker tries on OpenSEO's Projects page, and what it
// leaves out. Every limit is said in `bounds`, which the report repeats.

export const title = "OpenSEO's Projects page";
export const intro = "Made from OpenSEO's own components. Tap anything, or pick a state.";
export const source = "This is a mockup made from OpenSEO's MIT-licensed components. It is not OpenSEO's own site.";
export const search = "A working mockup of OpenSEO's Projects page, made from its own components around a made-up server. Pick any of its 24 states from the list, such as a failed load, an archived project being restored or a refused name, or tap through the page itself. States where the page has a problem say what is wrong. It is not OpenSEO's own site.";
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
const NEW = 'button:New project'; const RESTORE = 'button:Restore';
const LOADED = [{ do: 'answer', call: 'getProjects' }, { do: 'answer', call: 'getArchivedProjects' }];
const PICKERS = ['combobox:Country', 'combobox:Language', 'button:'];
export const explorations = [
  { name: 'both lists and Restore, from the first moment', scenario: 'usual', skip: [...PICKERS, NEW] },
  { name: 'the same with nothing archived', scenario: 'nothing-archived', skip: [...PICKERS, NEW] },
  { name: 'the dialog, filled in and sent, over a loaded page', scenario: 'usual', start: LOADED, skip: [...PICKERS, RESTORE] },
  { name: 'the dialog, opened and left empty while the lists load', scenario: 'usual', skip: [...PICKERS, RESTORE], fills: [] },
  { name: 'the country and language lists, in an empty dialog', scenario: 'nothing-archived', start: LOADED, fills: [] },
  { name: 'no projects at all, which the real server never sends', scenario: 'no-projects', skip: PICKERS, fills: [], whatIf: true },
];

// what the check found, in words for whoever looks at the state
export const problems = {
  'archived.failed silent failure': 'The archived projects did not load, and nothing on the page says so.',
  'archived.failed no way on': 'There is no Try again: the list comes back only by leaving the page, reloading it, or going to another tab and back.',
  'archived.outdated silent failure': 'The archived list did not load again, and nothing says that these rows are old.',
  'create.name_refused lost press': 'Press Cancel or Create project in the middle and nothing happens: the message goes, the button moves up, and it takes a second press.',
};

export const bounds = [
  'One window, 1200 by 900. The sidebar and the top bar belong to the whole app and were not used; they hold a second New project.',
  'One row stands for every row of its list: the first project, the first archived project, the first country that is not chosen yet.',
  'Three ways to fill in the form, each a name and a website at once, not every text a person could type.',
  'A failing call fails on every one of its retries, with the waits between them skipped. A call that fails once and then works was not tried.',
  'The parts of the page were searched one or two at a time, not all together: restoring a project and creating one at the same time was not tried, and the form was filled in only over a page that had finished loading.',
  'The country and language lists were opened only in an empty dialog over a loaded page.',
  'Several messages that say the same count as one, and a few seconds passing removes all of them.',
  'Buttons that only a screen reader finds were not used.',
  'A press lands on the middle of a control, once the page is at rest, and animations are off. No double clicks, and no press while something still moves.',
  'A call fails in one way only, as an internal error. The messages for other failures, such as being signed out or out of credits, were not seen.',
  'Nothing was typed into the search in the country list, and a name once typed was never taken out again.',
  'Going to another tab and coming back was tried at every moment, on a page open for less than five minutes. After five, OpenSEO loads the lists again on coming back even when all is well.',
  'When the page asks for a list again before the last answer came, the answer to the first request is left out: React Query ignores it.',
  'Not tried: the keyboard other than Escape, a lost connection, two people at once.',
];
