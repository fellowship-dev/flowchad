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
# One lookup for every Flowchad script: this skill's own install first (Claude Code fills in
# CLAUDE_SKILL_DIR, plugin installs included), then project and home installs, then the newest
# plugin copy, for a plugin installed during this session whose skills have not loaded yet.
flowchad_skill() { for d in "${CLAUDE_SKILL_DIR}/.." .flowchad/skills .claude/skills .agents/skills "$HOME/.claude/skills" "$HOME/.agents/skills" $(ls -dt "$HOME"/.claude/plugins/cache/*/flowchad/*/.flowchad/skills 2>/dev/null); do for f in "$@"; do [ -f "$d/$f" ] && { echo "$(cd "$(dirname "$d/$f")" && pwd)/${f##*/}"; return 0; }; done; done; return 1; }
SCAN=$(flowchad_skill flow-scan/scripts/scan.mjs)
node "$SCAN" <repo> [--json] [--html <out.html>] [--top <n>] [--minutes <n>] [--doubts]
```

Node 18 or later. It stops after 10 minutes unless `--minutes` says otherwise, and then says how many components it got to; the most used come first. Nothing is installed, nothing of the repository is run, nothing leaves the machine.
| Exit | Headline |
|------|----------|
| 0 | Scanned. The faults found, or how many places were looked at and that none of the eight faults was found there |
| 4 | The same, but only a part was scanned: time ran out, or a file could not be read (a page template whose script calls nothing is named, and does not count) |
| 1 | Not an app it understands; it says why |
| 2 | Bad input |
| 3 | The scan itself broke and judged nothing |

The terminal and the page tell one fault in many places once, with the place of each; `--top` counts those groups, and `--json` lists every fault. "Used at" (`usedAt`) is the feature's own code, where the fix usually belongs, when the request or the button stands in a file that many screens share.

The terminal, the page and the JSON (`headline`) say the same sentence. **No finding is not a pass.** The scan reads source only and misses some silent failures: walk the flow to be sure. Never report "no faults".

## How it knows

It does not search for patterns. It parses the code and works through every component, effect and handler with unknown values, then asks one thing at a time: this request fails; the server answers with an error; it never answers; it answers with nothing. It compares what is drawn and what is said in each case. A wrapper hook, a shared error component or one `onError` for the whole app is followed like any other code, so a failure told three files away counts as told. Telling only of some failures does not count. The failure it asks about is a lost connection or a server that breaks (500), so a check for 401 is worked out and is silent here; so is a message only for people who are offline, or only in development. Comparing a status, or asking what kind of error it is, it understands; whatever else is done with the failure (`isAuthError(error)`, `SIGNED_OUT.has(error.status)`, `parseInt`, a word in the message) is a doubt at the place that asks, neither told nor silent.

| Rule | What a person meets |
|------|---------------------|
| 1 | A request fails and nothing on the screen says so, or a whole list is gone as if it were empty. Also a PUT, PATCH or DELETE the screen sends without a button (autosave), and an error kept in state that nothing reads. When the server's errors are told and only a lost connection is not, it says just that. A server action that returns its failure (`{ error }`, `{ success: false }`) counts as the server's error: a `catch` around the call never sees it |
| 2 | "Nothing here yet", "Not connected", "0" shown while loading or after a failure, as if it were the truth |
| 3 | A button switched off or a spinner left on for good, because the request failed, even when the failure is told. A flag set with `setBusy(!busy)` counts from the value it starts with |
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

1. Run it. If it exits 1, tell the user what it could not read, and stop: an app it does not understand has not passed. If it finds nothing, say what it looked at in the headline's own words, name what it did not follow, and open the five doubts it shows.
2. Open the source of each finding you are about to report, at least the first ten. On five apps, 7 of the 34 findings in their top tens were wrong: first measured when the scan had never seen them, and the same after later fixes, when it had. So say which you confirmed.
3. Report: what was read and what was not, then the confirmed faults worst first, each with what a person would see, `file:line` and the smallest fix. Put what was not followed and "could not tell" last, with their counts.
4. Offer the next step: fix the first one, or `/flow-add` a flow for the screen with the worst fault so `/flow-walk` can prove it in a browser.

## What it says when it is not sure

- **Could not tell**: a place where the scan met something it could not work out: a failure told only on a condition it does not understand, a failure that leaves the screen as an answer other than the expected one does when that screen has no word of failure or of success, a failure handed to a package or to a function the parent handed down, a failure a Redux slice keeps in the store (which screen reads it is not followed), a write no part of the app ever tells of, a form or a button that may stop a second press itself (one from a package, or one that says `aria-busy` and handles the press), a thunk `condition` that may stop one, a component, a handler or a part of a file too large to work through (a render with a condition whose two sides come to more than some 300,000 characters is one), a request it did not follow from a screen to its failure. The report shows how many, and the five most worth a look: what was tried and could not be settled before what was never tried, what changes something before what only reads. `--doubts` lists all of them, by reason; so does `--json` (`look`, `unsure`). Most are nothing. Never report one as a fault.
- **Counted only**: requests in code for a server and in scripts (a file that starts with `#!` or says `"use server"`, imports `node:` or a server framework, or lies in `scripts` or `bin` at the top of a project, and a package that depends on a server framework and has no page), where no screen led. Any other file counts as the browser's.
- **Left out**: files not opened are counted by reason and named: tests, stories, type declarations, configuration, generated and minified code (a generated client that the app imports is read, to follow what goes through it, and a fault there is said of the code that calls it), files over 1.5 MB, code nested more than 1,000 deep, folders that start with a dot; `dist`, `build`, `out`, `target`, `coverage`, `vendor` and `vendors` only at the top of a project or under `public`, `static` or `assets`, because elsewhere they are part of the app. Links to files elsewhere are not followed, and are named. Only `node_modules` and `.git` go without a word.
- **Apart**: small parts quietly missing when a request fails, a copy button that stays quiet, and failures the code says are meant. A part missing beside something that cannot be undone is ranked, not apart. Often right, so not ranked; the terminal tells them one by one when there are five or fewer, `--json` and `--html` always.

## What it does not see

- React and Preact only (TanStack Query, SWR, Apollo, axios, Zustand, Jotai, Redux Toolkit thunks, signals, formik, the chat hook of the AI SDK (its failure, not the answer that comes in pieces), better-auth, next-auth, Connect and nice-grpc clients, plain `fetch`), and scripts in HTML pages. A thunk's `condition` counts as a guard against a second send only when it reads the loading state through `getState()`; any other is a doubt. Vue, Svelte, Angular, and screens drawn by a server are counted, not read.
- Requests through a package or client it does not know (an SDK's `api.user.remove(id)`) are not followed, unless they go through a query or mutation hook, name an address, or are waited for in a `try` that catches and have a name that sounds like a request (`create…`, `delete…`, `send…`, `get…`). A failure of a function that a package's hook gives back (`useSendTransaction().sendTransactionAsync`) is a doubt, since that hook may show it. A client handed to a component (a prop, or a hook's result, whose name says so: `client`, `api`, `service`) is followed too, and a failure not told on the spot is a doubt, since whoever made that client may tell of it. Packages known to work on this device (Dexie, AsyncStorage, i18next and the like) are not requests. The report counts the ones it can tell apart, by name (`create…`, `remove…`, `fetch…`) and by being waited for, and names five.
- A POST a screen sends by itself is not judged: too many only ask. Nor is a write that waits behind a condition on state (`if (!dirty) return`), nor one whose success the screen shows (“Not saved yet” simply stays).
- An error kept in state counts as told unless the source shows plainly that nothing reads it: the name is never used, or every caller of the hook drops it. A value the failure leaves in a state tells nobody when a request that worked leaves the same value whichever way it goes. When a request that worked leaves it only on some of its paths (an answer that is not the expected one ends where a lost connection does), the scan draws the screen: told if that screen differs from the one before the press and from the other outcomes' and adds a line with a word of failure it knows (could not, failed, error, try again and the like) and none with a word of success, or if it holds an element with `role="alert"` whose words are all looked up (a key, a helper, a variable) under no name that says it worked, while none of the other screens may hold a filled alert (words written in the alert itself are read like any others); otherwise a doubt if the lines it adds have neither kind of word, or both; not told otherwise. That doubt gives way to a fault the same press shows plainly, such as “Sent” said in a toast whether or not it worked. A success claim that is drawn from state instead, on a press that also leaves such an outcome, is a doubt and not a fault. A screen for the outcome of the expected answer that happens to hold a word of failure and none of success is taken as telling: the scan cannot tell the two outcomes apart. A failure a Redux slice stores is a doubt instead, since the scan does not follow the store to the screen; it still counts as followed. A matcher the scan cannot settle is taken to store only the failures of thunks its slice is about: made in its file, or reduced there by type.
- Functions that call each other in a circle (`check` calls `refused`, which calls `check`) are followed for two rounds. Where the second round is cut off there, what comes after counts as what the first round says; a second round that ends by itself is judged by itself.
- A link is checked only in an app with three pages or more, and not when something else may answer it (`/docs`, `/api`, a file). In an app that puts the language into its addresses (next-intl and its like, a `middleware` or `proxy` file), a link fits a page under `[locale]` without it, so a dead link of one word may pass for a page `[locale]/[slug]`.
- A read in an effect that waits for a state (`if (open) load()`) is judged after the first press of that screen that sets it. One press is tried, never one after another; where none does, it is a doubt.
- That press is a click, a choice or the like on a control that is not disabled, and none that also leaves the page, writes a store or says that something is wrong. A panel that a package opens (`onOpenChange={setOpen}`) stays a doubt.
- A component is drawn without the providers around it. Of a context that one single place in the source provides, only the mutations are known, and only those that are used in no file but to send them or to see that they are under way (`mutate`, `mutateAsync`, `reset`, `isPending`, `isLoading`); anything else it gives is unknown.
- The effects that a failed mutation or chat starts (`useEffect(…, [error])`) are run, and judged as its `onError` would be: a toast, an alert, another page, or a state that says something new tells the person. A state put back to its first value, one that a success leaves too, or one that nothing reads, tells nobody.
- A failure of the AI SDK's chat is a doubt where it may be told out of sight: options that cannot be read or that hold a function of their own (`fetch`, `onResponse`, a transport made with one), an `onError` that is handed in, a chat made elsewhere (`chat`), an `id` that another place may use for the same chat, and a text that hangs on its messages once it no longer waits (“No answer came”).
- A request in a shared function counts as followed once one screen led there and it was settled; a second button that uses it and that the scan could not press is not named.
- A request handed as a value to a home-made hook (`useApi(fn)`) is followed only as far as that hook can be read.
- A request sent by a method of an object that a factory returns (`createSender().submit(data)`) is followed, with its sender given as a default parameter, when the object is made once for the file or kept in a ref filled where it is first used (`ref.current ??= createSender()`, or `if (!ref.current) ref.current = createSender()`). A sender passed in from where the scan cannot see is not guessed to be the default: that request is not followed. A ref filled in any other way may still hold an element as far as the scan knows, and an object made in `useMemo` is made again at each redraw, so a lock inside it is not seen to stop a second send.
- Every component is worked through on its own, with props nobody knows, so a form is judged also when no page names it and it is picked from a list of parts by a key that comes from content (`parts[block.kind]`). Which screens show it may then not be known.
- A small app takes seconds, a large one minutes, more on a slow machine; with no terminal, a line on stderr every 15 seconds or so says how far it is. The scan works through every screen several times, on purpose. One clock holds for every step; what it gave up is named. Stopped by it, two runs may reach different screens; a finished run always gives the same list.
- Rule 8 needs to see that the read and the write share an address, or names when there is no address; a form that also sends what it could not read to another place is left out.
- Buttons in the cells of a table (a column's `render` or `cell`, given to a package's table or to TanStack Table 8 and 9) and the entries of a menu given as data (`items: [{ label, onClick }]`) are pressed like any other. With TanStack Table every cell of the table's columns is drawn wherever one is asked for, since which column it is cannot be known. Columns a home-made hook works out from data are not seen.
- Translated texts are read from the app's own JSON files (`locales/en.json`, `messages/en/common.json`), in English when there is one, else in the first language found. A name is looked up in the part it names (`useTranslation('admin')`), else in the default one; when two texts could be meant, neither is used. Texts kept in code, in another format or behind a name that is worked out stay unknown, and a finding then names the component.
- What only shows at run time: wrong answers from the server, races between two requests, layout, focus, offline caches. A walk finds those.
- Whether a silence is meant. Only a person can say so.

## Files

`scripts/scan.mjs` (command, ranking), `source.mjs` (files, imports), `machine.mjs` (works through the code), `library.mjs` (what it knows of React and the request libraries), `routes.mjs` (screens, links), `rules.mjs` (the questions), `page.mjs` (the HTML). The parser in `scripts/vendor/` is third-party and unchanged; its README says which version and how to check it.

A new rule needs a case that fires and a near miss that does not in `tests/scan_test.mjs`, and a hand-read of what it finds on real apps before it ships: a rule that is wrong as often as right is worse than none.
