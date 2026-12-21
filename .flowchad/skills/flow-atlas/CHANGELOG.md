# Flow Atlas changes

## 2026-12-21 — One ref is its gallery, on every push to main

`compare-refs.sh` takes one ref: the atlas is that build's gallery, every state with its
ref and commit and no picker. The workflow `adopt.mjs` writes runs on every push to main
too: the action builds the commit pushed, keeps its gallery as the artifact
`flowchad-atlas`, and sets the status `flowchad/atlas` naming the commit (no comment). An
app that adopted before pins a new commit and adds `push: branches: [main]` to get it.

## 2026-12-20 — The workflow runs flowchad's PR check

The workflow `adopt.mjs` writes (`templates/compare-refs.yml`) now runs flowchad's action
(`action.yml`), which wraps `compare-refs.sh`: the same atlas, and also one comment on the
pull request with the states that changed and the commit status `flowchad/atlas`. It needs
`pull-requests: write` and `statuses: write`. `compare-refs.sh` takes `--build`, a build
other than `<mock>/build.mjs`. An app that adopted before pins a new commit to get it.
Of git refs, an open decision the plan maps no screens for is listed as a card of words,
"No screens yet", instead of stopping the atlas: it is older than the refs. An atlas of
builds still stops on it (exit 2), as since #61.

## 2026-12-17 — Any refs side by side, and the app keeps its own mockup

Every build of an atlas of mockups can be a git ref of the app: any branch, tag or
commit, two or more, built by flow-mock's new `refs.mjs` from worktrees of their own.
The page gets a picker of which two to show side by side; decision cards are as they
were. `screens.json` takes `"*"`, the way in every build the state does not name, and a
ref that does not reach a state by it is said not to have it rather than failing.
`compare-refs.sh` is the one command for a workflow, a hook or an agent; flow-mock's
`adopt.mjs` starts an app's own `.flowchad/mock/` from an example, with the workflow
(`templates/compare-refs.yml`) that builds a pull request's base beside its head. The
Prancing Pony's mockup moved from `examples/pony` into its own repository. Tested in
`tests/refs_test.mjs` and `tests/mockup_atlas_page_test.mjs`.

## 2026-12-16 — An atlas of mockups, with decision cards

`--mockups` makes the atlas of `/flow-mock` builds: flow files for the flows, the
app's own components for every screen, today beside the proposal on two phones
(390 × 844 and 360 × 640) in one self-contained file. Proposed screens are allowed
in an atlas when they are built from the product's components and labelled
proposed; drawings stay out. Open decisions of the flow files become cards: two
to four options, each a captured screen, and a one-line answer to copy back. New
scripts `photograph-mockups.mjs`, `mockup-atlas.mjs` and `check-atlas.mjs`, tested in
`tests/mockup_atlas_test.mjs` and `tests/mockup_atlas_page_test.mjs`. The flow file
reader keeps the words of a decision (context, options, basis) for the cards.

## 2026-11-16 — Visual flows first

The atlas's primary output is a visual map of an app or website organized by
user goals: entries, connected screenshots, meaningful states, transitions,
branches, loops and outcomes. This replaces the initial audit-first framing
that required every action to receive a verdict, led with blockers and required
code-health counts. Findings are optional annotations; systematic QA remains
with flow-walk/flow-gate and code-health checks with their selected review.

Named builds, optional change comparisons, private evidence, capture gaps and
live-safety rules are preserved. New example manifests include flow and
transition links. Existing manifests containing screen path/order fields and
action labels remain readable; their missing branches are not inferred as fact.
No executable scripts, rules, dependencies or gate behavior changed.
