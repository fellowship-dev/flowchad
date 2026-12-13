---
name: flow-scan
description: Reads a web app's source and prints a ranked list of faults in how its screens handle state — failed requests nobody is told about, empty states shown as the truth, screens left busy, double sends, dead links, empty forms saved over the real thing. No flows, no browser, no model call, nothing to install. Usage /flow-scan [repo] [--html <out.html>]
user_invocable: true
---

# Flow Scan

One command on a repository with no setup: what would leave a person stuck, misled or untold?

## Usage

```
/flow-scan                      # this repository
/flow-scan ../shop --html scan.html
```

```bash
node .flowchad/skills/flow-scan/scripts/scan.mjs <repo> [--json] [--html <out.html>] [--top <n>] [--minutes <n>]
```

Node 18 or later. It stops after 10 minutes unless `--minutes` says otherwise, and then says how many components it got to; the most used come first. Nothing is installed, nothing of the repository is run, nothing leaves the machine.
| Exit | Headline |
|------|----------|
| 0 | Scanned. Faults are listed, or "No fault found": nothing that could hold a request was left unread, untried or in doubt |
| 4 | Scanned, and no fault in what it could judge, but that was not everything. The headline says how many places it could not judge and how many files it did not read. Not a pass |
| 1 | Not an app it understands; it says why |
| 2 | Bad input |
| 3 | The scan itself broke and judged nothing |

The terminal, the page and the JSON (`headline`) say the same sentence. A real app of any size mostly ends in 0 with faults or in 4.

## How it knows

It does not search for patterns. It parses the code and works through every component, effect and handler with unknown values, then asks one thing at a time: this request fails; the server answers with an error; it never answers; it answers with nothing. It compares what is drawn and what is said in each case. A wrapper hook, a shared error component or one `onError` for the whole app is followed like any other code, so a failure told three files away counts as told. Telling only of some failures does not count. The failure it asks about is a lost connection or a server that breaks (500), so a check for 401 is worked out and is silent here. A condition it cannot work out (`isAuthError(error)` from a package, a word in the message) is a doubt at the place that asks, neither told nor silent.

| Rule | What a person meets |
|------|---------------------|
| 1 | A request fails and nothing on the screen says so, or a whole list is gone as if it were empty |
| 2 | "Nothing here yet", "Not connected", "0" shown while loading or after a failure, as if it were the truth |
| 3 | A button switched off or a spinner left on for good, because the request threw |
| 4 | A form or button that makes something, live while the first press is under way |
| 5 | A part of a screen that waits for a value nothing sets |
| 6 | A link to a page the app does not have |
| 7 | A failure caught and dropped after a person acted, or "Saved" shown although it failed |
| 8 | A form that opens empty because its content could not be loaded, and whose "Save" writes that emptiness over the real thing |

## How it ranks

`score = harm × 3 if it cannot be undone × min(2, 1 + log2(screens that reach it) / 4)`, then harm, then how sure.

- **What the person is about to do counts most.** The three applies when the fault is in an action that cannot be taken back (delete, pay, buy, send, publish, transfer), when such an action can still be pressed beside what is missing, and when something saved is written over. A missing piece beside "Delete my account" on one screen scores 9; the same piece missing on every screen scores 6 at most.
- **Screens** add a quarter of the harm for each doubling, up to twice the harm at 16. A piece shown in place of the page (a sign-in wall) counts as one screen; code no named screen reaches counts as one.
- A write that mostly follows another one (registering for notifications after signing in) is harm 2, not 4: it is not what the person asked for.

| Harm | When |
|------|------|
| 5 | Stuck until a reload, told something false about what they did, or their earlier work is written over |
| 4 | Something they did was lost, or the screen states something untrue |
| 3 | Something they need is missing, or done twice; "Copied" although the copy failed (pasting shows it at once) |
| 2 | A smaller thing (a read after a press) fails without a word |

## Process

1. Run it. If it exits 1, tell the user what it could not read, and stop: an app it does not understand has not passed. If it exits 4, say so in those words, and open the first places it could not judge.
2. Open the source of each finding you are about to report, at least the first ten. On five apps, 7 of the 34 findings in their top tens were wrong: first measured when the scan had never seen them, and the same after later fixes, when it had. So say which you confirmed.
3. Report: what was read and what was not, then the confirmed faults worst first, each with what a person would see, `file:line` and the smallest fix. Put "could not tell" last, with its counts.
4. Offer the next step: fix the first one, or `/flow-add` a flow for the screen with the worst fault so `/flow-walk` can prove it in a browser.

## What it says when it is not sure

- **Could not tell**: every place listed as `file:line` with the reason, those that change or remove something first (a component too large, a failure handed to a package, a form from a package that may stop a second press itself, an answer the screen takes for granted, a request no screen led to or that it has no way to make fail, such as an `XMLHttpRequest`, a failure told only on a condition it cannot work out, a call into a file it did not find, work given to a function the parent handed down, a central place for failures the scan did not find, a link it could not check).
  So are the requests it sets aside: those that by their whole name only measure or keep alive (`track`, `trackEvent`, `/api/ping`; not `addTrack`), unless they change or remove a thing, and those sent on the way out.
  Weak evidence belongs here, not in the ranked list. Never reported as a fault, never as a pass.
- **Left out**: whatever is not opened is counted by reason and named. Tests, stories, type declarations, configuration, generated and minified code, files over 1.5 MB, code nested more than 1,000 deep, folders that start with a dot; `dist`, `build`, `out`, `target`, `coverage`, `vendor` and `vendors` only at the top of a project or under `public`, `static` or `assets`, because elsewhere they are part of the app. Tests, declarations, configuration, built folders, other people's code and dot folders are not the app, so they do not change the headline. Every other file it does not work through (generated, too large, MDX, Vue) is still read as plain text, and each place in it that asks a server is a doubt. Links to files elsewhere are not followed, and are named. Only `node_modules` and `.git` go without a word.
- **Apart**: small parts quietly missing when a request fails, a copy button that stays quiet, and failures the code says are meant. A part missing beside something that cannot be undone is ranked, not apart. Often right; listed in `--json` and `--html`, not ranked.

## What it does not see

- React and Preact only (TanStack Query, SWR, Apollo, axios, Zustand, Jotai, signals, plain `fetch`), and scripts in HTML pages. Vue, Svelte, Angular, and screens drawn by a server are counted, not read.
- Requests through a package it does not know (an SDK's `api.user.remove(id)`, gRPC, GraphQL codegen) are missed unless they go through a query or mutation hook or name an address. A press that does nothing else the scan can see is a doubt; where it does anything more, the request goes without a word and does not change the headline.
- A request in a shared function counts as tried once one screen led there; a second button that uses it and that the scan could not press is not named.
- A request handed as a value to a home-made hook (`useApi(fn)`) is followed only as far as that hook can be read.
- A very large app takes minutes: the scan works through every screen several times, on purpose. One clock holds for every step; what it gave up is named. Stopped by it, two runs may reach different screens; a finished run always gives the same list.
- Rule 8 needs to see that the read and the write share an address, or names when there is no address; a form that also sends what it could not read to another place is left out.
- What only shows at run time: wrong answers from the server, races between two requests, layout, focus, offline caches. A walk finds those.
- Whether a silence is meant. Only a person can say so.

## Files

`scripts/scan.mjs` (command, ranking), `source.mjs` (files, imports), `machine.mjs` (works through the code), `library.mjs` (what it knows of React and the request libraries), `routes.mjs` (screens, links), `rules.mjs` (the questions), `page.mjs` (the HTML). The parser in `scripts/vendor/` is third-party and unchanged; its README says which version and how to check it.

A new rule needs a case that fires and a near miss that does not in `tests/scan_test.mjs`, and a hand-read of what it finds on real apps before it ships: a rule that is wrong as often as right is worse than none.
