# Setting up a mockup

Six small files for an app, in a folder of their own. The app's checkout is not
changed. `examples/openseo/` in flowchad's repository has all of them.

| File | Holds |
|---|---|
| `flows/*.md` | One flow file for each part of the page |
| `server.js` | The made-up server |
| `states.js` | How to tell from the page which state each part is in |
| `mock.js`, `entry.js` | The app's own router and providers, opened on the page |
| `build.mjs` | The app's own build tools, with the boundary replaced |
| `plan.mjs` | What the check tries, and what it leaves out |

## server.js

```js
import { fault } from '<flow-mock>/runtime/mock.js';
export const server = {
  data: () => store,                       // tells two moments apart
  scenarios: { usual: () => { … } },       // sets the store up; the first is the default
  reads: { getProjects: () => store.active },
  writes: { createProject: (data) => { if (taken) throw fault('CONFLICT'); … } },
  always: { getStatus: () => ({ … }) },    // answered at once, not explored
  requests: { '/api/session': null },      // the app's own fetches
};
```

A call nobody answers is shown on the page and fails the check. Split reads from
writes: a read that fails also fails its retries.

An app that asks its server with plain `fetch()` keeps its own code for that, and
its words for an error with it. Say which call each request is, and refuse as the
real server does:

```js
import { askedWith, refuse } from '<flow-mock>/runtime/http.js';
network: askedWith({ 'GET /api/teams/:id': 'getTeam', 'DELETE /api/teams/:id': 'deleteTeam' }),
writes: { deleteTeam: ({ params, body }) => { if (busy) throw refuse(409, { error: '…' }); … } },
```

A call gets `{ params, query, body }`, each only when there is one; a form comes as its
fields. One that fails is an empty 500. A request to another host needs that host in its
route. `examples/ready-set-mail/` is such an app.

## states.js

```js
export const regions = { list: { 'list.shown': (see) => see.on() && see.sees('main li a') } };
```

Each rule stands alone: exactly one of a region must be true at any moment, and
the check says so when none or two are. Prefer what is on screen. `see` has
`on()`, `sees(selector, text)`, `all(selector)`, `notices()` and, for what the
screen does not say, `outcome(call)`, `waiting(call)`, `tried(form)` and `lastWrite()`. A state
that needs one of those is worth a look: a person cannot tell it either.

## entry.js

Import the file that calls `installMock` first, so that storage, time and the
network are in place before the app's code runs. Set the app up in memory (no
address bar), but do not show it: hand `mock.gallery()` how to.

```js
let root;
mock.gallery({
  render: () => { root = createRoot(document.getElementById('root')); root.render(createElement(App)); },
  unmount: () => root?.unmount(),
});
```

The build is then a gallery as Playwright's component testing has it (1.62 on):
`window.mount({ story, props })` sets the store up with the scenario `story`, calls
`render`, walks `props.steps` and resolves at the state. `props` may also have `still`
(time stands still, for a check or a picture) and `auto: false` (the server waits
to be told). It rejects on an unknown story, a `render` that throws, a step that
went wrong, and a second mount in one visit: go to the page again for another
state, so Playwright's `update()` is refused. Do in `render` what depends on the
scenario, such as the address to open. An app that renders the whole document has
no `#root`; the document's own element gets the id.

Every script opens a state this way, through `scripts/gallery.mjs`:
`await mountStory(page, 'file:///…/app.html', { story, props })` resolves with `''`
or why not. A host page cannot call into its sandboxed frame: it puts the same
`{ story, props }` in the frame's name, and the build mounts that itself. A test of
the app may use the build with Playwright's own fixture, with `baseURL` at its
`app.html`: `await mount('usual', { steps, still: true })`. `tests/gallery.spec.mjs`
in flowchad's repository does that for every state in a report.

A build made by a flowchad from before this contract has no `window.mount`, so no
state can be asked of it: a pull request's base, say, when the pull request moves
flowchad's pin. `sides.mjs` and the atlas then say the two are **not comparable**,
with that reason, and do not fail; build both refs with one flowchad to compare them.
Only the base may be not comparable. The proposal (the head, or any `--build`) is
built by this flowchad and must mount: one that does not, because its entry throws
or never calls `mock.gallery`, fails as **the proposal does not mount**, with what
it threw.

When the app retries failed calls with a wait, skip the wait while `mock.hurry()`
is true; keep the number of tries.

### Upgrading an older mockup

A mockup written before `mock.gallery` opened itself while the page loaded and ended with
`mock.start()`. The made-up server's store is now empty until a story is mounted, so code
that reads it at load throws and the page stays blank. Code that read the store or opened
the app as it was imported, also in the file that calls `installMock`, has to become a
function called from `render`; `mock.start()` goes.

```js
// before
import { mock } from './mock.js'; // calls installMock, then fills the storage from the store
import './app.js';                // opens the app
mock.start();

// after
import { mock } from './mock.js'; // calls installMock, and nothing else
import { fillStorage } from './storage.js';
import { openApp, closeApp } from './app.js';
mock.gallery({
  render: () => { fillStorage(); openApp(); }, // the story has set the store up by now
  unmount: closeApp,
});
```

The scenario no longer goes in the page's address (`app.html?{…}`): call
`window.mount({ story: 'usual' })`, or use the scripts. Change the entry in the same
commit that moves flowchad's pin: each form works only with its own flowchad.

### What no screen shows

Two moments can look the same and go on differently: a write still waits for a list
to load again in one, and not in the other. Give `installMock` a `hidden: () => …`
that says what the app has going on, or the check takes the two for one. For an app
on React Query, `runtime/react-query.js` does it:

```js
const read = unseen(queryClient, mock); // and hidden: () => read()
```

It tells what is asked, waiting and failed, not the data an app keeps and does not
show. Where that matters, add it to `hidden` yourself.

## build.mjs

`boundary({ root, entry, serverFunctions, routes, edits })` is a Vite plugin.
`serverFunctions` and `routes` are for TanStack Start; leave them out elsewhere.
`edits` are single replacements in the app's own files: use as few as possible. A
`location.reload()` needs one, or the visit starts over: let `entry.js` start the app
again instead. `buildMock` in `scripts/build.mjs` runs the app's own Vite with all this.
Build one classic script with relative addresses, so that the page works from a
folder and in a sandboxed frame that has no origin: such a frame may not load a font
from a file either, so put fonts into the style sheet (`assetsInlineLimit`).
`notices({ root, app, texts })` from `scripts/notices.mjs` goes last: it writes
`NOTICES.txt` and stops the build when a package brings no licence text. Copy a
missing text from the place the package is made and pass it in `texts`.

### An app with its place in the address bar

`runtime/address.js` keeps the address in memory, for a hash router: a page in a
sandboxed frame has no address the browser would change. The app's files stay as they are. The build's
`define` puts it in place of `window.location`, and a `location.reload()` then needs no edit.
Code that says plain `location` or `history` needs those two names there as well.
Its header has the lines, and `examples/ready-set-mail/` uses it.

## plan.mjs

| Name | Holds |
|---|---|
| `title`, `intro`, `left` | The page's heading, one line under it, and what it says when the app went elsewhere |
| `source` | One line: whose parts these are, and that this is not their site |
| `search` | What the page is and what one does in it, under 600 characters, for whoever searches for it |
| `calls` | What each call asks for, in words |
| `order` | The flow files' names, in the order of the list |
| `fills` | Texts to try: `{ name, values: { 'textbox:Name': 'x' } }` |
| `explorations` | `{ name, scenario, start, skip, whatIf, comeBack }` each; `skip` leaves controls out, `comeBack: false` leaves out going to another tab and back, `whatIf` marks answers the real server never gives |
| `bounds` | Every limit, in words; the report repeats them |
| `problems` | Optional words for a fault beside its state: `{ 'list.failed no way on': '…' }` |

Two parts that change on their own multiply: ten moments of a dialog over twenty
of the page are two hundred to try. Put a detail, such as a long picker, in an
exploration of its own that starts from a quiet page, and say so in `bounds`.

Besides the controls, the server and time, the check goes to another tab and back at
every moment: many apps load again then, and a person does it without thinking. Where
that moves the flow on, the arrow says `back from another tab`, after a comma when a
button does the same: `Try again, back from another tab`. A cause that is a control's
name, `Escape`, `outside` or `back from another tab` is held to its own step: a dead
button is told even when something else has the same effect. Other words are for
people, and the report lists them: name the control where there is one.

The report adds the bounds that hold for every app. `bounds` is for this one's.

## In the app's repository

The mockup belongs to the app, so it changes with the app's screens and cannot drift
from them. Its folder is `.flowchad/mock/`:

| Path | Holds |
|---|---|
| `build.mjs`, `entry.js`, `mock.js`, `server.js`, `states.js`, `plan.mjs` | As above |
| `flows/*.md` | The flow files: the chart of each flow, its states and open decisions |
| `atlas/plan.mjs`, `atlas/screens.json` | The atlas's words and cards, and the way to each state (flow-atlas, `--mockups`) |

flowchad itself is not copied in. The app pins one commit of it, and CI fetches that
commit into `.flowchad/flowchad/` (git-ignored); the mockup's files import from
`../flowchad/.flowchad/skills/`. Moving to a newer flowchad is a one-line change of
that commit.

Start from a mockup that works, not from nothing:

```bash
node <flowchad>/.flowchad/skills/flow-mock/scripts/adopt.mjs --from <flowchad>/examples/openseo --app <the app's checkout>
```

`--from` is the example nearest the app (`examples/openseo` for a Vite app with a
server of its own, `examples/ready-set-mail` for one that calls `fetch()`), or another
app's `.flowchad/mock/`; The Prancing Pony's, in `fellowship-dev/prancing-pony`, is a
plain page with an import map built by esbuild. It copies the files in with their imports
pointed at the pinned copy, adds `atlas/plan.mjs` and `atlas/screens.json`, writes
`.github/workflows/flowchad.yml` pinned to the commit it ran from, and keeps any file
the app already has. It then lists what to adapt, in order: `build.mjs` to the app's
build, `server.js` and `states.js` to its calls and screens, the flow files, the ways to
each state, and the workflow's `ADAPT` lines (the paths of the screens, and what
`build.mjs` needs installed).

The workflow builds the atlas of a pull request's base beside its head, and of any refs
given when it is run by hand (`gh workflow run flowchad.yml -f refs="main develop
my-branch"`), and keeps the one file with the run (`gh run download <run> -n
flowchad-atlas`). Each side is built by the head's `build.mjs`, so a base from before
the mockup existed is built too. A hook, or an agent asked for a side by side, runs the
same script where builds may run, with flowchad at the pinned commit:

```bash
bash .flowchad/flowchad/.flowchad/skills/flow-atlas/scripts/compare-refs.sh --app . --mock .flowchad/mock --out out main HEAD
```

## Running it

```bash
node build.mjs --app <checkout> --out out/mockup
PLAYWRIGHT_DIR=<dir> node <flow-mock>/scripts/explore.mjs --page out/mockup --plan plan.mjs --flows flows --out out/check --minutes 90
node <flow-mock>/scripts/page.mjs --page out/mockup --flows flows --plan plan.mjs --report out/check/report.json
PLAYWRIGHT_DIR=<dir> node <flow-mock>/scripts/photograph.mjs --page out/mockup --out out/pictures
```

The scripts that open a browser take the one `FLOWCHAD_BROWSER` names, else Playwright's own build when it is there, else the Chrome, Chromium or Edge you have. They need the Playwright driver; `PLAYWRIGHT_DIR` is a folder that has it, 1.48 or later. When something is missing they say what to install and exit 2.

Today's page beside a proposed one, with the same files and a second build:

```bash
P="--flows flows --plan plan.mjs --report out/check/report.json"
PLAYWRIGHT_DIR=<dir> node <flow-mock>/scripts/sides.mjs --before out/today --after out/proposed $P --out out/found
node <flow-mock>/scripts/page.mjs --before out/today --after out/proposed --sides out/found/sides.json $P --out out/page
PLAYWRIGHT_DIR=<dir> node <flow-mock>/scripts/photograph-sides.mjs --page out/page --out out/pictures
```

The plan may be one of its own that takes over the first and gives another `title`
and `search`. `wide` is the width in pixels at which the app shows its desktop
layout, 800 when left out; a narrower half of the screen shows that layout made
smaller. From the report only `paths` is read: `{ '<state>': { scenario, steps } }`.

The time is the search's own: give it enough to finish, or it proves nothing.
OpenSEO's one page takes about 45 minutes with eight pages at once.

`out/mockup/index.html` opens from disk, and `index.html#archived-failed` on the state
`archived.failed`: dots and underscores become hyphens. `out/mockup/app.html` alone
shows nothing until `window.mount({ story: 'usual' })` is called, in the console too. `out/pictures` is a side for
`/flow-diff --builds`.
