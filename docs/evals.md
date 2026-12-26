# How right flowchad is: the replay set

Flowchad's findings are only useful if they are right. This page publishes how often
they are not, measured on a fixed set of cases with known answers. CI recomputes the
score on every push and fails if this page no longer says it.

## Score

Measure: wrong calls and false blockers per 20 replayed cases. The aim is at most 4
wrong in 20 (1 in 5).

Blind 47 cases: 10 wrong calls and 0 false blockers, 4.3 and 0.0 per 20 cases; 7 of the wrong calls have no recorded rank.

All 70 cases: 10 wrong calls and 0 false blockers, 2.9 and 0.0 per 20 cases; 7 of the wrong calls have no recorded rank.

On blind cases flowchad misses the aim, narrowly. The 10 wrong calls: the 7 false
findings of December 13, and 3 live cases the current scan gets wrong: a toast from
an interceptor on the global axios, an error thrown from a state setter for an error
boundary, and an error kept in a hook's state that nothing draws, reported under rule 7 instead of rule 1. So the
unread-error rule of issue #58 has no passing case yet. No false blocker so far, but
the 7 December 13 calls were kept without their rank.

On December 26, 2026 the count went from 11 to 10 because one case's expected rule was
corrected (`twin-axios-instance-log`, 7 to 1), not because the scan got better.

Today the score can only move on the 13 live cases in `scan-lookalikes.json`. The
other 57 are recorded outputs: they change only when a new run is recorded.

- **Wrong call:** a finding where there is none (any finding on a lookalike), no
  finding where there is one, or, where a rule is expected, any other rule beside or
  instead of it. A scan that covered only part of a case is no result: the run fails.
- **False blocker:** a wrong finding that the tool ranked at the top: harm 5 of 5, or
  in an action that cannot be taken back (flow-scan's ranking).
- **Blind:** cases the tool was not tuned on. The rest (`seen: true`) were found on
  apps the tool was built or tuned against, so they show that it still finds them,
  not how it does on a new app.

## What is in it

| File | Cases | Where the output comes from |
|------|------:|-----------------------------|
| `scan-2026-12-13.json` | 34 | flow-scan on five apps it had never seen, rules frozen at `7d12e1f`, each finding read by hand (PR #55). 7 were wrong. Recorded. |
| `scan-lookalikes.json` | 13 | Small apps replayed live through the current scan. Each `alike-` case has the shape of one of those 7 false findings, or of a rare pattern in issue #58, and must not be reported; each `twin-` case differs in one place and must be. |
| `scan-tuned.json` | 7 | flow-scan's findings on Ready Set Mail and the Prancing Pony, the two apps it was tuned on. Recorded. |
| `mock.json` | 16 | flow-mock's findings on the OpenSEO and Ready Set Mail mockups, each beside a lookalike that must not be reported (the real page beside a planted fault, a proposed fix beside today). Recorded from their CI runs. |

Gaps, said plainly: the December 13 labels were kept as counts per app, not per
finding, so those cases carry no rank or rule. Only one of the Pony's five scan
findings was kept with its details; the other four are left out.

## A case

Each file in `tests/replay/cases/` holds a list of cases:

```json
{
  "id": "alike-request-tester",
  "skill": "flow-scan",
  "seen": false,
  "input": { "files": { "package.json": "…", "src/Tester.tsx": "…" } },
  "expected": { "verdict": "none" },
  "why": "A request tester shows whatever status the server answers with, on purpose."
}
```

`expected.verdict` is `finding` or `none`; a finding may also name its `rule`. A case
with `input.files` is replayed live. Any other case has its output in
`tests/replay/recorded.json`, kept from the run named in its `from`: a model's or a
browser's run is recorded once, never called again by the scorer.

## Running it

```bash
node tests/replay/run_scan.mjs --out /tmp/scan.json
node tests/replay/score.mjs --outputs tests/replay/recorded.json --outputs /tmp/scan.json --published docs/evals.md
```

`run_scan.mjs` reads each case's input only, never its expected verdict. `score.mjs`
prints each wrong call with why the answer is what it is, then the score. Node only,
nothing to install.

## Adding a case

A wrong call someone flags becomes a case: the smallest input that shows it, the
right verdict and why. Add a twin that differs in one place when the fault is real
somewhere close. Fix the tool in the smallest way, then run the scorer: the new case
must pass and no other may change. Update the score above with the lines it prints.

## On apps it has never seen

The replay set says whether an answer is still right. It cannot say what the scan
misses in code nobody here has read. `tests/apps/` measures that, on 39 public React
apps, each pinned to a commit in `apps.json`:

- **26 `open` apps**, to read, debug and improve the scan on.
- **13 `held` apps**, taken by a rule before any was opened. A run prints and keeps their
  counts, never their findings. They are for one blind reading; an app that has been read
  moves to `open`.

The first 13 held apps were read on December 24, 2026, with the scan of `36b8f73`:

| | 13 open apps, which the rules were written from | 13 held apps |
|---|---|---|
| Places that ask a server, followed | 80% (1136 of 1420) | 45% (480 of 1068) |
| Planted failures noticed | 57% (36 of 63) | 51% (35 of 68) |
| Silent about | 14% (9 of 63) | 35% (24 of 68) |

One held app, `opencode-manager`, is too large for the five minutes a scan gets here: what
the scan had reached is in the 1068, and its 8 planted failures were not tried.

Of 27 findings, at most three an app and picked by a hash, 19 were true, 5 overstated and
3 false. So trust the held column when you ask what the scan does on your app.

The second 13 come from GitHub's search: `topic:react` with one of self-hosted,
dashboard, crm, ecommerce, saas, admin, cms, chat, productivity, inventory, finance or
project-management; TypeScript, 100 to 8000 stars, pushed since September 2026, no fork,
not archived, under 200 MB, the 60 of each topic updated last, and none that was read before. In the order of the SHA-1 of their name,
the first with 20 `.tsx` files, 10 places that ask a server and a scan that ends in 3 minutes.

```bash
node tests/apps/run.mjs --set open --base <another checkout>   # what is followed, and what differs, finding by finding
node tests/apps/plant.mjs --set open                           # how many planted faults it notices
```

`plant.mjs` blanks one line that tells a person of a failure, in memory, and scans the
app again: the scan should now say something it did not say before. It counts `found`,
`doubt` (it says that it could not tell), `known` (it already had something to say in
that function) and `silent`. It takes only lines after which nothing else there reaches
the person, as far as the code of that function shows; read a `silent` one before you
call it a miss. Every build gets the same faults, so two runs can be compared.

The `apps` workflow runs both on every pull request that touches the scan, and writes one
table to the run's summary. `run.mjs` sets the build beside the one it would replace;
`plant.mjs` runs the new build alone. The workflow never blocks a merge: read what is new before you trust it, since more findings are not better ones.
Nothing of an app is installed or run.
