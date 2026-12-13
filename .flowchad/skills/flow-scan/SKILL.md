---
name: flow-scan
description: Reads a web app's source and prints a ranked list of faults in how its screens handle state — failed requests nobody is told about, empty states shown as the truth, screens left busy, double sends, dead links. No flows, no browser, no model call, nothing to install. Usage /flow-scan [repo] [--html <out.html>]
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
node .flowchad/skills/flow-scan/scripts/scan.mjs <repo> [--json] [--html <out.html>] [--top <n>]
```

Node 18 or later. Nothing is installed, nothing of the repository is run, nothing leaves the machine. Exit: 0 scanned, 1 not an app it understands (it says why), 2 bad input.

## How it knows

It does not search for patterns. It parses the code and works through every component, effect and handler with unknown values, then asks one thing at a time: this request fails; the server answers with an error; it never answers; it answers with nothing. It compares what is drawn and what is said in each case. A wrapper hook, a shared error component or one `onError` for the whole app is followed like any other code, so a failure told three files away counts as told.

| Rule | What a person meets |
|------|---------------------|
| 1 | A request fails and nothing on the screen says so, or a whole list is gone as if it were empty |
| 2 | "Nothing here yet", "Not connected", "0" shown while loading or after a failure, as if it were the truth |
| 3 | A button switched off or a spinner left on for good, because the request threw |
| 4 | A form or button that makes something, live while the first press is under way |
| 5 | A part of a screen that waits for a value nothing sets |
| 6 | A link to a page the app does not have |
| 7 | A failure caught and dropped after a person acted, or "Saved" shown although it failed |

## How it ranks

`score = harm × (1 + log2(screens that reach it))`. Each doubling of the screens adds the harm once more. A piece shown in place of the page (a sign-in wall) counts as one screen; code no named screen reaches counts as one.

| Harm | When |
|------|------|
| 5 | Stuck until a reload, or told something false about what they did |
| 4 | Something they did was lost, or the screen states something untrue |
| 3 | Something they need is missing, or done twice |
| 2 | A smaller thing (a read, a copy) fails without a word |

## Process

1. Run it. If it exits 1, tell the user what it could not read, and stop: an app it does not understand has not passed.
2. Open the source of each finding you are about to report, at least the first ten. The scan is right more often than not, not always: say which you confirmed.
3. Report: what was read and what was not, then the confirmed faults worst first, each with what a person would see, `file:line` and the smallest fix. Put "could not tell" last, with its counts.
4. Offer the next step: fix the first one, or `/flow-add` a flow for the screen with the worst fault so `/flow-walk` can prove it in a browser.

## What it says when it is not sure

- **Could not tell**: counted with the reason (a component too large, a failure handed to a package, a form from a package that may stop a second press itself, an answer the screen takes for granted, a request no screen led to). Never reported as a fault, never as a pass.
- **Apart**: small parts quietly missing when a request fails, and failures the code says are meant. Often right; listed in `--json` and `--html`, not ranked.

## What it does not see

- React and Preact only (TanStack Query, SWR, Apollo, axios, Zustand, Jotai, signals, plain `fetch`), and scripts in HTML pages. Vue, Svelte, Angular, and screens drawn by a server are counted, not read.
- Requests through a generated client it does not know (gRPC, GraphQL codegen) are missed unless they go through a query or mutation hook.
- A request handed as a value to a home-made hook (`useApi(fn)`) is followed only as far as that hook can be read.
- A very large app takes minutes: the scan works through every screen several times, on purpose.
- What only shows at run time: wrong answers from the server, races between two requests, layout, focus, offline caches. A walk finds those.
- Whether a silence is meant. Only a person can say so.

## Files

`scripts/scan.mjs` (command, ranking), `source.mjs` (files, imports), `machine.mjs` (works through the code), `library.mjs` (what it knows of React and the request libraries), `routes.mjs` (screens, links), `rules.mjs` (the questions), `page.mjs` (the HTML). The parser in `scripts/vendor/` is third-party and unchanged; its README says which version and how to check it.

A new rule needs a case that fires and a near miss that does not in `tests/scan_test.mjs`, and a hand-read of what it finds on real apps before it ships: a rule that is wrong as often as right is worse than none.
