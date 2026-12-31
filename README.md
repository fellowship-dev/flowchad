<p align="center">
  <img src="flowchad-v1-icon.png" alt="Flowchad" width="80" />
</p>

<h1 align="center">Flowchad</h1>

<p align="center">
  <strong>Your tests pass. Your users don't.</strong>
  <br />
  Walk your flows before they do.
</p>

<p align="center">Flowchad walks every change like a first-time user and shows the exact screen where people drop off.</p>

<p align="center">
  <img src="docs/images/pony-before-after.png" width="600" alt="The Prancing Pony's Connect your first agent screen on a phone, today beside a proposed change. Today the line under the heading reads: Give your agent an identity it can use in a Pony workspace. You review its access before approving. The proposal reads: Connect Codex so it can manage an agent on your account. Its Connect an agent button has a raised edge, and Sign out is bold instead of underlined." />
  <br />
  <sub>One screen of <a href="https://prancingpony.chat">the Prancing Pony</a>, today beside a pull request that proposes a change, built from its own components by <a href=".github/workflows/readme-picture.yml">CI</a>.</sub>
</p>

Try it on any React app, with nothing to install:

```bash
npx --allow-git=all github:Fellowship-dev/flowchad path/to/your/app
```

npm 12 blocks packages fetched from git by default; the flag allows this one. Tried on npm 10.9, 11.21 and 12.2.

It needs Node 18 or later, reads the source and runs nothing of yours. Measured, download included: 4 to 5 seconds on four apps (December 2026); on a slow machine with one processor, 51 seconds for an app with 284 `.tsx` files and 367 for one with 2,606. It stops after 10 minutes and says how far it got (`--minutes 2` for less). Exit codes: 0 scanned, with faults or none; 1 not an app it understands; 2 bad input; 3 the scan broke; 4 only a part was scanned. What you get looks like this, each with the lines of code:

```
1. Pressing “Delete order”: if the request fails, nothing on the screen says so.
   src/orders/Row.tsx:41  <OrderRow>
2. If “orders” cannot be loaded, the screen says “No orders yet”, as if that were the truth.
   src/orders/List.tsx:18  <OrderList>
```

Install it to walk flows in a browser, gate them and compare changes:

```bash
claude plugin install flowchad --marketplace Fellowship-dev/flowchad   # Claude Code: skills and subagent
npx skills add Fellowship-dev/flowchad --skill '*'                     # other agents: skills only
```

**First value, no browser:** `/flowchad:flow-scan` (`/flow-scan` after a `skills` CLI install) reads the repository, with no setup and no browser, and ranks the places where a screen leaves people stuck or misled: failed requests nobody is told about, empty states shown as the truth, stuck buttons.

Installed from inside a running session? Its skills load in the next session; the scan runs now:

```bash
node "$(ls -dt ~/.claude/plugins/cache/*/flowchad/*/.flowchad/skills | head -1)/flow-scan/scripts/scan.mjs" .
```

**Flow-Driven Development:** the flow is the spec, the walk is the test, and real usage is the judge.

<p align="center">
  <a href="#getting-started">Getting Started</a> &middot;
  <a href="#what-it-does">What It Does</a> &middot;
  <a href="#opinionated-rules-with-sources">Rules</a> &middot;
  <a href="#flow-definition-reference">Flow Reference</a> &middot;
  <a href="#safe-on-live-systems">Live Safety</a> &middot;
  <a href="#evidence-upload">Evidence Upload</a> &middot;
  <a href="#how-it-compares">Compare</a>
</p>

## Getting Started

Drop-in AI QA for any web project: walk user flows like a first-time user, judge them against opinionated rules with sources, measure the path to value, and gate them before a human tests. Install with one of the two lines above, then follow the [Quick Start](#quick-start); details on each install are under [Install](#install).

Three words used below: a **walk** is an agent going through a flow in a real browser, step by step; the **value moment** is the step where the person first has what they came for; a **gate** is the pass or fail before a human tests.

---

## What It Does

| Skill | What happens |
|-------|-------------|
| `/flowchad-setup` | Auto-discovers routes, tests, and analytics — scaffolds flow definitions |
| `/flow-scan` | Reads your source with no setup, browser or model call: a ranked list of failed requests nobody is told about, empty states shown as the truth, stuck screens, double sends, dead links and empty forms saved over real content |
| `/flow-walk sign-up` | Walks the flow step-by-step, captures screenshots + timing + video |
| `/flow-report sign-up` | Reports whether each flow reaches its goal, and ranks findings as launch blockers / should fix / later with the exact words people see |
| `/flow-suggest sign-up` | Prioritized improvements ranked by effort vs impact |
| `/flow-diff sign-up` | Compares runs to catch regressions; `--builds main my-feature` puts two branches side by side, state by state, changed states first |
| `/flow-diagram sign-up` | Mermaid flowchart from your YAML definition; `/flow-diagram --page` writes `.flowchad/FLOWS.md`: one page that lists the flows in `.flowchad/flows/` that have a chart and shows each chart, the value moment outlined in green (setup draws a map for each; step lists with no chart are one short list at the end), drawn by GitHub, with no browser and the app not running |
| `/flow-add <description>` | Creates a new flow from natural language, scanning your codebase for selectors |
| `/flow-update <name> <change>` | Updates an existing flow to reflect product changes |
| `/flow-pulse [init\|run]` | Seconds-long after-deploy check of each flow's key step, matched on content |
| `/flow-gate sign-up` | PASS / FAIL / INCOMPLETE before a human tests: blocker rules, measures against the last walk, known rough edges; `--changed` lists the flows a diff touches |
| `/flow-reproduce <issue-ref>` | Reproduces a customer-reported bug in-browser and attaches evidence to the issue |
| `/flow-atlas [--after <change>]` | Visual map of an app or website by user flow: screenshots, entry points, transitions, branches and outcomes; optional findings and build comparisons. `--mockups`: an atlas of flow-mock builds, today beside a proposal on two phones, with decision cards |
| `/flow-usage join` | A flow's state chart against a recorded PostHog or Mixpanel export: conversion on each edge, the state where most people stop, and the moves people made that the chart lacks. Counts only; walks left out |
| `/flow-mock <name>` | A mockup made of the app's own components around a made-up server, every state one tap away, its state chart checked by clicking; any git refs of it side by side, kept in the app with a pull request workflow (`adopt.mjs`) |

## Quick Start

<a id="install"></a>
**1. Install**

```bash
claude plugin install flowchad --marketplace Fellowship-dev/flowchad
```

This adds the FlowChad marketplace and installs the plugin: every skill and the `flowchad` subagent. It needs Claude Code v2.1.292 or later. Inside a Claude Code session (v2.1.337 or later) the same install is `/plugin install Fellowship-dev/flowchad`. Plugin skills are namespaced, so `/flow-walk` runs as `/flowchad:flow-walk` and the subagent is `flowchad:flowchad`. Update with `claude plugin update flowchad`.

Other agents (Codex, Cursor, Copilot, Windsurf, Gemini and [40+ more](https://skills.sh)) take the skills through the `skills` CLI:

```bash
npx skills add Fellowship-dev/flowchad --skill '*'
```

The subagent (`agents/flowchad.md`) is Claude Code only; the plugin is the way to get it.

**2. Setup** — let the AI auto-discover your project:

```
/flowchad:flowchad-setup   # Claude Code plugin
/flowchad-setup            # skills CLI install
```

This scans your codebase for routes, existing tests, analytics SDKs, and test credentials, then scaffolds flow definitions and config automatically.

Or configure manually — edit `.flowchad/config.yml`:

```yaml
name: my-app
url: https://staging.example.com
type: saas  # saas | website | mobile | internal

credentials:
  email: $TEST_EMAIL
  password: $TEST_PASSWORD
```

The `type` field tells the AI which evaluation criteria to apply during `/flow-report`:

| Type | Product category | Focus areas |
|------|-----------------|-------------|
| `saas` | Web app with accounts | Onboarding, conversion funnels, billing, collaboration |
| `website` | Marketing / docs / blog | SEO, accessibility, Core Web Vitals, CTAs |
| `mobile` | iOS / Android app | Touch targets, offline behavior, gestures, state preservation |
| `internal` | Admin / ops tool | Efficiency (clicks-to-task), power-user patterns, error recovery |

**3. Define a flow** — create `.flowchad/flows/new-user-signs-up-with-email-and-password.yml`:

```yaml
name: New user signs up with email and password and lands on the dashboard
goal: A new account exists and the dashboard shows the person's first useful result
value_moment: The dashboard shows the person's first useful result
covers: [app/signup/*, app/dashboard/*]   # source files this flow depends on
url: /signup
tags: [onboarding, critical]
priority: P0
context:
  user: new_account
  auth: logged_out

steps:
  - action: navigate
    url: /signup
    expect: >
      Registration form is visible with email and password fields.
      No error messages shown. Submit button is enabled.
    timing: 2s

  - action: fill
    selector: "#email"
    value: $TEST_EMAIL

  - action: fill
    selector: "#password"
    value: $TEST_PASSWORD

  - action: click
    selector: "button[type=submit]"
    effect: write        # never performed on read-only-live surfaces
    expect: >
      Redirect to /dashboard because sign-up succeeded.
      Welcome message confirms account was created.
    timing: 3s
    first_value: true    # the value moment: measures to value are counted to here
```

Or skip manual YAML and let AI create it:

```
/flow-add User signs up with email and password and sees the dashboard
```

**4. Walk it:**

The file's name is the flow's id:

```
/flow-walk new-user-signs-up-with-email-and-password
```

**5. Gate it, then get the report:**

```
/flow-gate new-user-signs-up-with-email-and-password --target https://staging.example.com
/flow-report new-user-signs-up-with-email-and-password
```

Installed as a plugin, the commands start with its name: `/flowchad:flow-walk`, `/flowchad:flow-gate`.

## Opinionated Rules With Sources

FlowChad has a point of view: the best flow is the shortest honest path to the
first thing a person came for. Every walk is judged against a small set of
rules in [`flow-walk/rules/`](.flowchad/skills/flow-walk/rules/): 46 today,
in eleven groups (path to value, the primary action and the fold, decisions,
noise, wording, navigation, waiting, errors, docs cold start, agent
experience, accessibility). Each rule is one sentence a reviewer can pass or fail on one
screen, says how to check it during a walk, has a severity, and names its
basis: a public source with a link, opened and checked on a stated date
(Nielsen Norman Group, GOV.UK, WCAG 2.2, Diátaxis, MeasuringU, Brysbaert,
Laws of UX, the llms.txt proposal, Biilmann, clig.dev, the MCP specification),
or failures seen in at least two independent flows. Each field note has an
id (`FN-0001`); the observation behind it is recorded privately by the
maintainer and is not published. Today 43 rules rest on a cited source (12 of
them also on field notes) and 3 on field notes alone (PATH-04, PATH-06,
NAV-04), labelled as such.

```markdown
### FOLD-01 · The first input is visible without scrolling

- **Rule:** The first input a step needs is fully visible without scrolling in a 375 × 812 px viewport and in a 1440 × 900 px viewport.
- **Check:** In each viewport, before scrolling, measure how far the bottom of the primary element sits below the viewport (`scroll_before_primary_vh`, which takes the first required input of the step and falls back to the primary action only when the step has no input). Fail if it is above 0 in either viewport, or the element is hidden.
- **Threshold:** `scroll_before_primary_vh = 0`
- **Severity:** blocker
- **Basis:** source — Nielsen Norman Group, "Scrolling and Attention" (2018), <https://www.nngroup.com/articles/scrolling-and-attention/> (checked 2026-11-15): "users spent about 57% of their page-viewing time above the fold".
- **Threshold source:** tool standard: zero scroll in these two viewports is FlowChad's own standard, not a number from the source; it is motivated by the attention shares above the fold reported in <https://www.nngroup.com/articles/scrolling-and-attention/> (checked 2026-11-15).
```

**Measures, not adjectives.** Every walk records, per step and per flow:
screens to the value moment, decisions asked, clicks and fields, words on
screen and reading time, viewport heights scrolled before the primary action
at 375 and 1440, non-task elements (badges, banners, widgets the step does
not need), waits and whether they showed status, dead ends and loops, and
time to value; docs walks add commands to a working install and questions a
fresh agent could not answer
([measures](.flowchad/skills/flow-walk/references/measures.md)). Reports show
each number against the previous walk. Thresholds exist only where a rule
with a cited source sets one.

**A gate before "test it".** `/flow-gate` says PASS, PASS-WITH-OVERRIDES,
FAIL or INCOMPLETE. The gate checks that a walk record is complete, judged
against every blocker rule and fresh for the stated target; it cannot prove
the walk took place. It takes nothing on the walk's word: the value moment
counts as reached only from recorded steps up to the step marked
`first_value`; every blocker needs a judgement or a measure recorded on every
step ("not applicable" needs a reason); a walk timestamp in the future, or an
override signed by nobody or dated in the future or before the walk, is
refused; the target address comes from
`--target` or `gate.target` in the config, and without one the gate says
INCOMPLETE; a walk of another host fails, and so does one older than the last
deploy (`--not-before`, required when the config tracks deploys). Rough edges
(should-fix and later rules) never fail it; they are listed first in the
hand-off, and so is every override. `--record` writes a walk record to
`.flowchad/walks/` for the project to commit, and `--changed` lists which
saved flows a branch touches since their last walk.

Walk records are redacted best-effort: URLs keep their host and lose user
info, query strings and token-like path segments; secret shapes, emails,
card-like, account-like and phone-like numbers are replaced. It cannot catch
everything, so **review a walk record before committing it**.

**A visual atlas of the product.** `/flow-atlas` maps an app or website by user
flows. Start from a flow index, follow connected screenshots, see the roles,
meaningful states, choices, branches and outcomes, and use screen links to
attach feedback. It is useful for understanding, discussion and redesign even
when no bug is found. Local copies use named builds and provider stand-ins
under the live-safety rules; capture gaps stay explicit. `--after` optionally
compares changed flows. Findings are annotations; systematic testing stays in
`/flow-walk` and `/flow-gate`, and code health is a separate review.

**A mockup from the app's own components.** `/flow-mock` puts a real page of your
app around a made-up server, with every state of its flow one tap away: the
failed load, the refused form, the empty list. A checker clicks through it and
holds it against the flow file's state chart. It says where the two disagree and
what it did not try, and it reports failures nobody is told about, dead ends and loops with the clicks
that lead there. Given a second build with a change in it, it shows both side by
side, live, and measures which states differ. `examples/openseo/` is one of an app
that is not ours, with a proposed fix beside it.

**Map first.** A flow can be saved as a plain Mermaid flow chart with its
value moment (`.flowchad/flows/<id>.map.md`) before anything is built, and
`/flow-walk <id> --map` judges the chart against the flow-shape rules
([flow maps](.flowchad/skills/flow-walk/references/flow-maps.md)). Shorten it
from the value moment backwards, then build.

A flow whose screens change because a server answers is better drawn as
states: one Markdown file with a before and an after state chart, tables of
states and transitions, and the decisions still open
([flow files](.flowchad/skills/flow-walk/references/flow-files.md)). FlowChad
counts the states to value, the waits and the dead ends in both charts, and
reports where a chart and its tables disagree. Once it is being built, the same
file says what is left: which states the code names, and which a walk has
been in.

### How this differs from a checklist

A generic checklist asks "is it usable?" and gets "mostly". These rules are
few, narrow and countable; each names what to look at on one screen; the
walk keeps the numbers, so the next walk shows whether the path got shorter;
blockers decide whether a human should be asked to test at all; and the set
changes only with evidence.

### Adding or changing a rule

New rules come from walks: a report lists problems no rule covers under "Not
covered by a rule". One becomes a rule when it can be worded without the
product's nouns and either a public source supports it or the same problem
appears in a second, independent flow. The
[admission test](.flowchad/skills/flow-walk/rules/README.md#admission-test)
lists the criteria; `bash .flowchad/skills/flow-walk/scripts/lint_rules.sh`
enforces the ones a script can check (format, unique ids, a basis with a
dated link or two field-note ids, no vendor or brand names in any text file of
the folder, both examples, a CHANGELOG line, numbers only with a cited
`Threshold source`, real check dates). Whether two flows were independent,
and whether a source says what the line claims, is the reviewer's check: the
lint cannot read the cited pages or the observations behind field notes, which
the maintainer records privately. To propose a rule from your own
observation, describe each flow where it happened in the pull request (kind of
product, step, what the person had to do or could not see, date); the
maintainer records it and assigns a field-note id. Rules are retired,
never deleted or reused, when better evidence contradicts them.

**Disagree with a rule?** For one flow, add a `rule_overrides` entry with
the reason; the gate lists it under known rough edges. Overriding a blocker
also needs who and when, and gives PASS-WITH-OVERRIDES (exit 3), never PASS;
the value-moment rule cannot be overridden. For everyone, open a
pull request that changes, replaces or retires the rule, with evidence: a
source, or walks of independent flows. Projects can keep their own rules in
`.flowchad/rules/`.

## Safe on Live Systems

Every walk starts by declaring each host it touches (`flow-walk/references/live-safety.md`). Any host not declared, including the production APIs, payment providers and analytics a local build calls, is `read-only-live`.

| Mode | The walker may |
|---|---|
| `read-only-live` (any host not declared) | look and click links; anything except GET, HEAD and OPTIONS, and WebSockets, is blocked in the browser and reported |
| `write-allowed-test` | create test accounts and data, submit forms, receive captured mail |
| `local-copy` | anything, on a build of a named commit with test keys; the report lists how it differs from production |

The block is mechanical: `flow-walk/scripts/guard.mjs` is installed on every walk and classifies each request by host, and contexts always block service workers. `tests/guard_test.mjs` checks it with a real browser against servers that count what arrives (fetch, XHR, beacons, workers, form posts in pages, iframes and popups, WebSockets); see flow-walk Step 0c for exactly what is and is not verified.

Steps that write carry `effect: write | send | pay` and are never performed on live systems. Secrets are never printed, evidence stays local unless you opt in, and bot checks are handled with test keys on a local copy or a human-assisted step instead of stopping the walk.

Walks on production are read-only by the same rules: they record what real settings show (bot checks, sign-in providers) up to the first write step, and the gate reports INCOMPLETE until the rest is walked on a test surface or a local copy of the same commit.

Walks also apply the checks in `flow-walk/references/walk-checks.md` by default: rendered content over status codes, a timestamp on every observation with environmental findings re-checked before the report, every width captured at the same moment without reloading, truth cross-checks of what screens claim, a dead-end pass, and console and network errors per step.

## Video Recording

Flow walks automatically record video. The recording is **smart-trimmed** — dead frames where nothing happens are cut out.

**Trim algorithm:**
1. Build an action log — a timestamp is recorded before each step executes.
2. For each logged action, compute a keep-window: 1 second before the action, 3 seconds after (for `fill` steps: typing duration + 3 seconds after).
3. Merge overlapping keep-windows.
4. If the merged windows cover less than 80% of the original duration (i.e., trimming saves >20%), produce the trimmed cut via ffmpeg. Otherwise keep the full recording only.

Output:
- `{flow-name}-full.webm` — raw Playwright recording
- `{flow-name}-trimmed.mp4` — action-only cut (created only if trim saves >20%)
- `{flow-name}.gif` — palette-optimized GIF for issues/PRs (from trimmed cut if available, else full)

Disable with `video: false` in your flow YAML or config.

## Evidence Upload

Evidence stays in `.flowchad/snapshots/` by default. Opt in to uploading screenshots and GIFs to a public S3 bucket for embedding in GitHub issues and PRs (`/flow-reproduce` uploads because attaching evidence is its job). Private repos don't render repo-relative or `raw.githubusercontent.com` images for most viewers; bucket URLs render everywhere and never expire.

```yaml
evidence:
  backend: s3        # none (default) | s3
```

**Upgrading from 0.3:** the default changed from `s3` to `none`. If you relied on automatic uploads, set `evidence.backend: s3` explicitly; walks then still check every file before uploading.

Provide the upload secret through the environment only: `EVIDENCE_AWS_ACCESS_KEY_ID`, `EVIDENCE_AWS_SECRET_ACCESS_KEY`, `EVIDENCE_BUCKET`, `EVIDENCE_REGION`, `EVIDENCE_PUBLIC_BASE_URL`. The `evidence-upload` skill ships `scripts/upload_evidence.sh` (curl ≥ 7.75, no other dependencies), which prints each public URL and a ready-to-paste Markdown line.

**Anything uploaded is publicly readable by URL and the uploader cannot delete it** — the walker looks at every file first and never uploads secrets, real account details, customer PII or production data; prefer staging or synthetic screenshots.

## Flow Definition Reference

### Naming Convention

Flow names are descriptive sentences — like RSpec `describe`/`it` blocks. Self-explanatory without project context.

```yaml
# Bad
name: sign-up

# Good
name: New user signs up with email and password and lands on the dashboard
```

Filenames mirror the scenario as a slug: `new-user-signs-up-with-email-and-password.yml`. The filename is the flow's id: reports, diffs and pulse checks compare walks by it, so keep it stable.

Every flow has a one-sentence `goal`; the report's first table says whether each flow reaches it today.

### Context Block

Document preconditions for the scenario — machine-readable and self-documenting:

```yaml
context:
  user: new_account
  auth: logged_out
  plan: free
```

### Actions

| Action | Fields | Description |
|--------|--------|-------------|
| `navigate` | `url` | Go to a URL |
| `fill` | `selector`, `value` | Type into an input |
| `click` | `selector` | Click an element |
| `select` | `selector`, `value` | Choose from dropdown |
| `scroll` | `selector` or `value` | Scroll to element or to a direction (`top`/`bottom`/`down`) |
| `wait` | `selector` or `ms` | Wait for element or duration |
| `hover` | `selector` | Hover over element |

### Step Options

```yaml
- action: click
  selector: "button.submit"
  expect: >
    Redirect to /dashboard because sign-up succeeded.
    Welcome message confirms account was created.
  timing: 3s                         # flag if slower than this
  optional: true                     # don't fail the flow if this breaks
  effect: write                      # write | send | pay — skipped on read-only-live surfaces
  first_value: true                  # shows the flow's value_moment
  primary: "#email"                  # the first input this screen needs (default: first fill step on it)
  bot_check: true                    # test keys on a local copy, or a human-assisted step
```

**Timing thresholds** — steps that exceed `timing` are reported as Friction findings. General guidance:

| Duration | Perception | Guidance |
|----------|------------|----------|
| < 300ms | Fast | Acceptable for most interactions |
| 300ms – 1s | Noticeable | Needs a loading indicator or skeleton screen |
| 1s – 3s | Slow | Requires a progress indicator; users may lose context |
| > 3s | Frustrating | Must show progress with time estimate |
| > 10s | Broken | Users assume failure; provide cancel and recovery |

### Flow-Level Options

```yaml
name: Mobile user checks out cart with Apple Pay on a small viewport
url: /cart
tags: [payment, critical]
priority: P0          # P0 (critical) to P3 (nice-to-have)
context:
  user: existing
  auth: logged_in
  cart_items: 1
  browser: mobile
video: true           # record video (default: true)
viewports: [1440, 375] # widths captured at every step, same session (default)
surface: write-allowed-test  # override the environment's mode for this flow
```

## Friction Reports

Reports open with a surface table and a per-flow "does it reach its goal today" table, then rank findings as **launch blockers / should fix / later**. Each finding names the screen, the exact words the person sees, why it hurts, the smallest fix, and whether the owner (booking, payment, DNS, copy) or code must act. Counts (typed fields, clicks, time to first value), what improved since the last walk, and where test surfaces differ from production follow.

Severity is classified into three levels:

- **Critical** — user cannot complete their task (blocked, data loss, crash)
- **Friction** — user can complete but it's unnecessarily hard (slow, confusing, extra steps)
- **Cosmetic** — works fine but looks rough (typos, alignment, placeholder text)


### Issue Priority (P0 / P1 / P2)

When `/flow-report` files GitHub issues for Critical findings, it first checks whether production is actually affected:

1. Resolves the production URL from (in order): `config.yml → environments.production.url`, then `BRIEF.md` in the project root, then `gh api` repo homepage field.
2. Curls the failed path on production.
3. Assigns priority based on the result:

| Result | Priority | Label |
|--------|----------|-------|
| Production also fails (non-2xx) | **P0** (error) or **P1** (fail) | `[P0]` or `[P1]` |
| Production returns 200, staging fails | **P2** — regression risk only | `[P2] … (staging only — prod healthy)` |
| Production URL could not be resolved | **P1 unverified** | `[P1] … (production status unverified)` |

If the flow was already run against the production URL, no curl is needed — P0/P1 is assigned directly.

## Locale Detection

`/flowchad-setup` auto-detects which locales your project supports. The detection runs in this priority order:

1. **Next.js config** — reads `i18n.locales` from `next.config.js` / `next.config.ts`
2. **Locale directories** — looks for `locales/` or `messages/` directories in the project root
3. **Strapi i18n plugin** — checks for Strapi i18n configuration (locales are stored in DB; detection falls through to step 4)
4. **hreflang tags** — fetches the production homepage URL (from `config.yml`) and parses `link[rel=alternate][hreflang]` tags to extract locale codes
5. **Default** — falls back to `[en]` (English only, no locale-prefixed paths)

The detected locales are written to `locales:` in `.flowchad/config.yml`. Re-run `/flowchad-setup` after i18n config changes.

When walking flows, `locales: [en]` means routes are walked as-is (no `/en/` prefix). `locales: [en, es]` walks each route twice — once at the base path and once at the `/es/`-prefixed path — and reports results per locale.

## Project Structure

After installation, your project has two FlowChad layers:

```
.agents/skills/        # Skill source files (installed by npx skills add)
.claude/skills/        # Symlinks to .agents/skills/ (Claude Code)
.flowchad/             # Project data — tracked in git (shared knowledge)
├── config.yml         # Project config (URL, timing, credentials)
├── flows/             # Your flow definitions (YAML) and flow maps (*.map.md)
├── walks/             # Walk records from /flow-gate --record (committed, redacted)
├── atlas/             # /flow-atlas pages and screenshots (ignored by git)
└── rules/             # Optional project rules, same format as flow-walk/rules
```

With the `skills` CLI the skills (tooling) live in `.agents/skills/` and are managed by `npx skills`; the Claude Code plugin keeps them in Claude Code's plugin directory instead.
The project data (config + flows) lives in `.flowchad/` and is committed to git.

## Requirements

- An AI coding agent — [Claude Code](https://claude.ai/claude-code), Cursor, GitHub Copilot, Windsurf, Gemini, OpenHands, or [any of 40+ supported agents](https://skills.sh)
- For walks, mockup pictures and atlases: the Chrome, Chromium or Edge you already have, and the Playwright driver. `/flowchad:flow-walk` runs its doctor first (from a plugin install, by hand: `node "$(ls -dt ~/.claude/plugins/cache/*/flowchad/*/.flowchad/skills | head -1)/flow-walk/scripts/doctor.mjs" --walk`), which checks both and prints the exact install line for anything missing; Flowchad never downloads a browser. Scan, gate, diff, report and pulse need neither.

Optional:
- [Navvi](https://github.com/Fellowship-dev/navvi) (headed automation; one option for steps behind bot checks)
- ffmpeg (for video recording + trimming)

## How It Compares

| | Flowchad | Cypress/Playwright e2e | Manual QA |
|---|---|---|---|
| Setup time | One install line | Hours of config | N/A |
| Maintenance | Zero (YAML + AI) | Constant (brittle selectors) | N/A |
| Reports | Auto-generated friction reports | Pass/fail only | Spreadsheets |
| Video | Smart-trimmed action replays | Raw recordings | Screen recordings |
| Cost | Free | Free | $$$/hour |
| Intelligence | AI judges each step against rules with cited sources, and counts the path to value | Assertions only | Human judgment |
| Agent support | 40+ agents | Framework-specific | N/A |

## How Right It Is

Flowchad publishes how often its findings are wrong, measured on a fixed replay set of cases with known answers: wrong calls and false blockers per 20 cases, recomputed by CI on every push. See [docs/evals.md](docs/evals.md).

## FAQ

### Why does `npx skills add` flag some skills as "High Risk" or "Med Risk"?

The security risk scores come from automated scanners (Gen, Socket, Snyk) that analyze the skill instructions for shell commands, file system access, and network calls. FlowChad is a QA tool that **by design** needs to:

- Run `grep` and `find` to scan your codebase for routes and selectors
- Launch a browser via Playwright to walk your flows
- Read and write files (screenshots, reports, flow definitions)
- Access `.env` files for test credentials

A tool that automates browsers and scans codebases *should* have file and network access — that's the whole point. The scanners flag these patterns because they'd be suspicious in a CSS formatting skill, but they're expected for a QA tool.

### Why does `npx skills update` say "up to date" when skills have changed?

This is a [known bug](https://github.com/vercel-labs/skills/issues/337) — `skills update` only tracks globally installed skills (installed with `-g`). Project-scoped installs don't get written to the global lock file, so updates are never detected.

**Workaround — remove by skill names, then re-add:**
```bash
npx skills remove flow-scan flow-walk flow-report flow-add flow-update flow-suggest flow-diff flow-diagram flow-reproduce flow-pulse flow-gate flow-atlas flow-mock flow-usage flowchad-setup evidence-upload -y
npx skills add Fellowship-dev/flowchad --skill '*'
```

**Or install globally so updates work:**
```bash
npx skills add Fellowship-dev/flowchad --skill '*' -g
```

## License

MIT

Third-party: flow-walk ships one unmodified file of axe-core, the accessibility checker it runs on every walked state, under the MPL-2.0. Its license, notice, version and sha256 are in `.flowchad/skills/flow-walk/vendor/axe-core/`.
