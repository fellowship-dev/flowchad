# Flow Atlas changes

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
