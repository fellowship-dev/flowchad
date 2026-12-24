---
name: flow-mock
description: Make a mockup of a page out of the app's own components, with every state of its flow one tap away, and check by clicking that the flow's state chart is true. Usage /flow-mock <flow-name>
user_invocable: true
---

# Flow Mock

A page of the real app around a made-up server: the app's own components,
styles and client code, with only the calls to the server replaced. A list
beside it names every state of the flow and goes to any of them. The paths are
not written by hand: a checker clicks through the page until nothing new turns
up, and whatever the flow file and the page disagree about is reported.

Use it to see and discuss a flow before or after it is built, to look at states
that are hard to reach (a failure, a slow answer), and to find out whether the
state chart is right. It is not a test of the server.

## What you need

- A flow file for each part of the page that changes on its own
  ([flow-files.md](../flow-walk/references/flow-files.md)). A list, a section
  below it and a dialog are three: a state chart has one state at a time.
- A place that may install the app's packages. Never a person's own computer
  without asking; CI is the default.
- [references/setup.md](references/setup.md), the files to write for an app. Its
  build is a Playwright gallery: `window.mount({ story, props })` opens a state,
  and the app's `entry.js` says how to show it with `mock.gallery()`.
  `examples/openseo/` in flowchad's repository is a whole one, and
  `examples/ready-set-mail/` a small one with a proposed change.

## Process

1. **Draw first.** Read the page's code and write the flow files, with what
   each state shows and who causes each arrow. Run
   `node flow-walk/scripts/flowfile.mjs <flows> --check`.
2. **Find the server boundary:** the few files through which the page reaches the
   server. `scripts/boundary.mjs` replaces them by name. An export it cannot
   classify stops the build; do not guess around it.
3. **Make up the server.** Follow the real server's rules and say where you did
   not. An answer the real one never gives is a "what if" and is marked so.
4. **Build, and look** at the pictures at 390 and 1200 pixels before going on. A
   page that looks broken is a broken mockup, whatever the check says.
5. **Check** with `scripts/explore.mjs`. Read every disagreement: fix the
   drawing when the page is right, fix `states.js` when it reads the page wrong,
   and report it when the app is wrong. Never loosen a rule to get to green.
6. **Make the page** with `scripts/page.mjs`, then run `scripts/photograph.mjs`:
   it picks every state at both sizes, as a reader would, then does the last
   step to each one by hand inside a frame that may only run scripts, and fails
   when the app does not land in it.
7. **Prove the check** once for each app: plant a fault of each kind in a build
   of its own and see that it is caught (`examples/openseo/planted.mjs`).

## Today beside a proposal

Two builds of the mockup in one page: the app as it is and with a change, the same
list of states for both, either side to be clicked in. On a phone they take turns
under a Today / Proposed switch, and both keep their state.

1. Build the app twice, as it is and with the change. Each side is a git ref of the
   app, any branch, tag or commit: `scripts/refs.mjs --app <checkout> --build build.mjs
   --out built --ref main --ref my-branch` builds one folder per ref from a worktree of
   its own, with the same `build.mjs`, and lists them in `built/refs.json`. A source
   patch applied before a second build still works. `states.js` is shared: it has to
   read both.
2. `scripts/sides.mjs --before <dir> --after <dir>` brings both to every state at 390
   and 1200 pixels and says what differs: everything that is rendered, with its
   attributes and values (`scripts/read.mjs` lists the few that are left out), where the
   keyboard is, the picture from top to bottom, and, where a field has the keyboard on
   either side, what comes of a press on each thing there is to press (lost, nothing, a
   script error, a question of the browser's own, or where), with a finger at 390 × 620
   and a mouse at 1200 × 800, scrolled just far enough. Whether a press is lost hangs on the window's size and the
   scrolling, so the sentence names the window: never put it down to finger or mouse. The
   list is measured, never written. What is not the same on two visits to one side varies
   by itself, and is "Not compared"; the time of day is the same on every visit.
   Every visit and every press has a fresh browser context, and time in the page stands
   still until the check lets it go on (`scripts/clock.mjs`), so the answer does not hang
   on how many pages are open at once. Each step and press has a second and a half of that
   time to come to something, and then the page is read. If something is still due that
   changes the page (a timer, an animation, a worker, work that never pauses), the state is
   neither "Same" nor "Differs" but "Still changing", and says what was due: "Same when
   read, but this page was still changing: look at both, and press on each", or "Different when read, while
   still changing". Do: there a message that goes after some seconds waits for a press. What a timer or a loop does is seen by letting it come
   once the page was read: one that changes nothing, such as a poll without an answer, does
   not count.
   A state that one side cannot be brought to, or where something could not be looked at, is
   "Not compared", never "Same": the page says what, and the command fails.
   Pictures less than 0.05% apart are taken again, up to four times, since a browser does
   not draw a round edge the same way each time. They count as alike only when one of each
   side is the same to the byte, and the state says that it took more than one. In pages
   that are equal in all else, colours and sizes too, pixels off by one step of 255 are no
   difference: the state says how many there are. Anything else that differs, in the
   picture or after a press, is done once more on both sides, and is only said when each
   side does the same twice.
3. `scripts/page.mjs --before <dir> --after <dir> --sides <sides.json> --out <dir>`
   writes `index.html`, `before/` and `after/`. It refuses
   findings of other builds, of other flow files and of another report.
4. `scripts/photograph-sides.mjs` picks every state as a reader would, in a closed
   frame under a strict policy. Look at the pictures.

"Same" holds for the states as they look when read and for those presses. What else a
press leads to is not followed, and where no field has the keyboard nothing is
pressed: one that is dead on one side does not show. Not seen either, as the page says:

- keys, and what only shows while a mouse points at it
- a part that listens for a press around other buttons
- what is hidden, names only the code uses, a style that changes nothing in the picture
- motion. Animations of style sheets are switched off, so a message or carousel that waits
  for one stands still, and is not "still changing"; others are seen at one moment
- what came and went before the page was read
- a timer or loop that changes nothing in the ten seconds after the reading, and then does
- what comes while the page is scrolled and is over before its end, but in the pictures
- how often a page tried what fails in real time, such as a WebSocket: one that counts its
  tries can read "Differs" against itself
- work of the browser's own that takes longer than a quarter of a second and is not waited
  for, such as a large picture made from a canvas
- movement in an animated WebP or PNG, a GIF in the background, or a drawing that starts
  with a click

The ways
come from the check of today's page, so a state that only the proposal has is not
in the list, and the proposal is not searched for faults of its own: run
`explore.mjs` on it for that.

### On every pull request

`action.yml` at the root of flowchad's repository runs flow-atlas's `compare-refs.sh` for
a pull request's base and head, then `sides.mjs` by the `"*"` ways of `atlas/screens.json`;
it keeps the atlas with the run, writes one comment listing only the states that are not
the same, edits it on each push, and sets a commit status ([docs/pr-check.md](https://github.com/Fellowship-dev/flowchad/blob/main/docs/pr-check.md)). On every
push to main it builds that one commit instead: its gallery is the run's artifact, and
the status names the commit it was built from. The workflow `adopt.mjs` writes runs it. `scripts/pr-check.mjs` writes the comment and the status.

### As one file without frames

For a host that shows one file and allows no frames:

```bash
node scripts/one-file.mjs --page <dir> --out <file.html>
PLAYWRIGHT_DIR=<dir> node scripts/photograph-one-file.mjs --file <file.html> --page <dir> --out <dir>
```

The scripts that open a browser use Playwright's own build when it is there, else the Chrome, Chromium or Edge you have. They need the Playwright driver; `PLAYWRIGHT_DIR` is a folder that has it, 1.48 or later. When something is missing they say what to install and exit 2.

It shows one build at a time, as the page itself, over a bar with the states and a switch
Today / The fix. The first command refuses what it cannot pack (a module script, several
scripts, an address from outside in the page or its style sheets) and a page that does not
say which builds its findings are of. It warns by name of what
the two builds would share, such as custom elements; the page lists those warnings too.
Always run the second: it opens the file in a closed frame and holds every state of both
builds against the build in a frame of its own. `apart.mjs` keeps the builds apart. Limits:

- A switch starts the other build afresh in the picked state. What was done before is gone.
- The bar takes 52 pixels of the height, and more while it has something to say. `vh` and
  the window's height are the app's own part; a media query on the height counts the bar.
- The warnings go by a list of names in `one-file.mjs`. What is not on it is not warned of,
  such as entries in the browser's history. A promise of the browser's own that the last
  build still waits for, such as a picture being decoded, can come to the next one.
- `parent`, `top` and `location` are turned where the script says them after `window`, `self`,
  `globalThis` or `document`, or bare. By another name (`const w = window; w.parent`) they are
  the host's. A build whose state never arrives says so in the bar.
- An app that opens a dialog with `showModal` covers the bar: the switch cannot be pressed
  until the dialog is closed, and the check fails from that state on.
- An app that holds the page still with `position: fixed` on `<body>` can come back scrolled
  to another place after a press.
- Where `<body>` has a margin of its own, the first thing on the page can stand some pixels
  lower than in a frame. The check says so.
- On a screen with one point to a pixel, letters on a page that scrolls can have grey edges
  where in a frame they are coloured. The check leaves that out.
- The check compares states as they open: places and words of the whole page, and the picture
  of what is in the window. What presses lead to from there is not tried.

## What the check reports

| It says | Means |
|---|---|
| never reached, arrow never taken | Drawn, and the search never found it |
| not drawn, arrow not drawn | Found on the page, and the flow file does not have it |
| two states at once | Two rules of `states.js` claim the same moment |
| wrong cause | The table names the wrong one of person and server |
| cause never seen | The arrow was taken only by going to another tab and back, and the drawing names something else, such as a button |
| silent failure | A call failed and no word that such a failure ever brings is on screen |
| lost press | A press goes down on a control, the page moves it away, and no click comes of it. One finding for each state, with every control it happens to |
| dead end | Nothing the page offers, the server or time changes anything |
| closed loop | Several moments that lead only to each other |
| no way on | One part of the page stays as it is until the person leaves, reloads or comes back from another tab, and the chart does not say it may (`a --> [*]`) |

The first five fail the command. So does a check that did not finish: one cut short
by time, a step that went wrong, a step that led to two places, or a sample that
behaved otherwise. The report then opens with NOT FINISHED or lists it, and proves
nothing. The others are faults of the app: they are
reported with the clicks that lead there, and shown beside the state.

## Say what was not tried

The report says whether the search was exhausted and within what bounds. Repeat
both whenever you quote it. "Exhausted" means that every step the plan allows was
tried from every configuration found, not that the page has no other fault.
A configuration is what is on screen plus what is known to lie behind it. When two
moments share one and go on differently, something is missing from `hidden`
([setup.md](references/setup.md)): find it, and never call the difference noise.

The output holds the app's own code and its packages'. `scripts/notices.mjs` puts
every licence into `NOTICES.txt`, which the page links to, and stops the build when
one is missing. Check the app's own licence before sharing, say in `source` whose
parts these are, and use made-up data only.
