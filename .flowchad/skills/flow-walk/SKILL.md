---
name: flow-walk
description: Walk a user flow using Playwright CDP — execute steps, capture screenshots, measure timing, store results. Usage /flow-walk <flow-name>
user_invocable: true
---

# Flow Walk

Execute a flow definition step-by-step using Playwright CDP, capturing screenshots and timing at each step.

## Usage

```
/flow-walk sign-up
/flow-walk login
/flow-walk checkout
/flow-walk sign-up --target production   # read-only walk of the live product
/flow-walk sign-up --map                 # judge the saved flow map, nothing built yet
```

The argument is the flow name (matches `flows/{name}.yml`; with `--map`, `flows/{name}.map.md` or `{flow_files}/{name}.md`, the folder named in `config.yml`).

## Prerequisites

- A Chrome, Chromium or Edge already on the machine (or a browser Playwright downloaded, or your agent's browser at `FLOWCHAD_CDP_URL`), and the Playwright driver. `node scripts/doctor.mjs --walk` checks both and prints the exact fix line for anything missing, for example `npm install --prefix ~/.flowchad/playwright playwright-core@1`. Flowchad never downloads either itself.
- Flow definition in `.flowchad/flows/{name}.yml`
- Read `references/live-safety.md`, `references/walk-checks.md`, `references/measures.md` and `rules/README.md` once per session, and the rule files the flow's kind needs. They are the default contract for every walk; a brief only needs to state what differs.

Every walk is judged against the rules in `rules/`, and records the measures in `references/measures.md`. The walk ends with `/flow-gate`, which decides from those whether the flow may be handed to a human tester.

The flow's filename (without `.yml`) is its **id**. Reports and diffs match walks by id, so it stays the same between walks.

## Execution

### Map mode (`--map`)

When the flow is only a map (`.flowchad/flows/{name}.map.md`) or the brief asks to judge the design before building, do not open a browser. Follow `references/flow-maps.md`: run `scripts/flowmap.mjs` on the map, judge the rules that apply to `map`, write `rule_results` into its result, and run `/flow-gate`. When the flow is a state chart with tables (`flow_files` in `config.yml`), follow `references/flow-files.md` and run `scripts/flowfile.mjs` instead. Skip the rest of this skill.

### Docs and agent walks (`kind: docs` or `agent`)

A flow with `kind: docs` (or `agent`) is walked by a fresh agent session with no project context, in an empty folder, given only the public docs address and the flow's goal (`rules/docs-cold-start.md`). Answer none of its questions. Record `commands_to_install`, `unanswered_questions` with the `questions` list, and `wrong_turns` in the result's `measures`, judge the `docs` and `agent` rules, and run `/flow-gate`. The same live-safety rules apply to anything the agent opens or runs against a live system.

### Target

Walk the target the tester will open. `--target production` (or a brief naming the live address) uses `config.yml` → `environments.production.url`, which is `read-only-live`: the write guard is installed as always, the walk stops before any `effect: write | send | pay` step, and the gate reports INCOMPLETE until the remaining steps are walked on a test surface or a local copy of the same commit. Production walks are how the gate knows the real settings (bot checks, sign-in providers, payment mode) were what the person sees; local walks with test keys find problems sooner but cannot pass a production hand-off.

### Step 0: Declare Surfaces

Before opening a browser, decide the mode of every host this walk touches (see `references/live-safety.md`):

- From the brief first, then `config.yml` → `environments.<env>.surface` (keyed by that environment's host). A localhost URL from config with no `surface` is `local-copy`. Every other host, including APIs, payment providers and analytics the product calls, is `read-only-live` unless declared.
- For a `local-copy`, note the commit it was built from and every way it differs from production.

Print the table before starting, e.g.:

```
Surfaces
- https://www.example.com      read-only-live
- http://localhost:3000        local-copy @ 4f2a9c1 (test keys, captured mail, domain ownership simulated)
```

### Step 0a: Load Flow & Connect Browser

First run the doctor. When it exits 1, stop and show its `missing` lines with their fixes; do not try the walk and do not install anything yourself unless the person says to run that exact line.

```bash
# One lookup for every Flowchad script: this skill's own install first (Claude Code fills in
# CLAUDE_SKILL_DIR, plugin installs included), then project and home installs, then the newest
# plugin copy, for a plugin installed during this session whose skills have not loaded yet.
flowchad_skill() { for d in "${CLAUDE_SKILL_DIR}/.." .flowchad/skills .claude/skills .agents/skills "$HOME/.claude/skills" "$HOME/.agents/skills" $(ls -dt "$HOME"/.claude/plugins/cache/*/flowchad/*/.flowchad/skills 2>/dev/null); do for f in "$@"; do [ -f "$d/$f" ] && { echo "$(cd "$(dirname "$d/$f")" && pwd)/${f##*/}"; return 0; }; done; done; return 1; }
DOCTOR=$(flowchad_skill flow-walk/scripts/doctor.mjs)
node "$DOCTOR" --walk   # exit 1 = a fix line to show
```

Launch a fresh browser. That is the mode the write guard was verified in, and it never inherits someone's signed-in tabs or cookies. `scripts/browser.mjs` finds it in this order: `FLOWCHAD_BROWSER`, the Chrome, Chromium or Edge installed on the machine (launched by its path), a browser Playwright already downloaded, then the agent's browser at `FLOWCHAD_CDP_URL`. Attach to a running browser over CDP only when the brief asks for it (for example a human-assisted step in their own window) or when the agent's browser is the only one; then pass `{ attachedOverCDP: true }` to `installGuard` so every step's `unguarded` notes carry it into the report's residual risk.

```javascript
import { startBrowser, walkUserAgent } from './scripts/browser.mjs'; // throws WalkSetupError with .fixes, never a download

// Attaches only when the brief asks (attachTo) or the agent's browser is the only one; see residual risk.
const { browser, attachedOverCDP } = await startBrowser({
  headless: !flow.headed,
  attachTo: brief.attachOverCDP ? brief.cdpUrl : null,
});
```

Load the flow YAML from `.flowchad/flows/{name}.yml`. Parse steps. Resolve `$ENV_VAR` references from environment.

**i18n locale check:** read the `locales` field from the flow YAML (falls back to `config.yml` then defaults to `[en]`).

- `locales: [en]` — walk routes as-is. Never prefix with `/en/` or any other locale.
- `locales: [en, es]` — for each step with a relative `url`, walk the base path (en) then the `/es/` prefixed path (es). Report results per locale.
- Only generate locale-prefixed paths for locales **explicitly listed** in `locales`. Do not infer locale support from URL patterns alone.

```bash
# Read locales for this flow
FLOW_LOCALES=$(grep '^locales:' ".flowchad/flows/${FLOW_NAME}.yml" 2>/dev/null \
  || grep '^locales:' ".flowchad/config.yml" 2>/dev/null \
  || echo "locales: [en]")
# e.g. "locales: [en, es]" → parse to array ["en", "es"]
```

### Step 0b: Start Video Recording

Always walk in a fresh context (never reuse an existing browser's tabs or cookies). If the flow has `video: false`, create the context without `recordVideo`. Otherwise, start recording.

Before writing anything, make sure walk output cannot be committed: `.flowchad/` is meant to be committed, but snapshots and reports can contain signed-in screens.

```bash
touch .flowchad/.gitignore
for p in snapshots/ reports/; do
  grep -qxF "$p" .flowchad/.gitignore || echo "$p" >> .flowchad/.gitignore
done
```

```javascript
// Create snapshot directory
const snapshotDir = `.flowchad/snapshots/${date}-${flowName}`;
await fs.mkdir(snapshotDir, { recursive: true });

// Start Playwright video recording
const viewports = flow.viewports
  || (flow.viewport && [flow.viewport.width]) // legacy single viewport
  || config.viewports || [1440, 375];
const heightFor = (w) => (flow.viewport && w === flow.viewport.width && flow.viewport.height) || (w < 768 ? 812 : 900);
const context = await browser.newContext({
  viewport: { width: viewports[0], height: heightFor(viewports[0]) },
  serviceWorkers: 'block', // always: service-worker requests do not pass through the write guard
  userAgent: await walkUserAgent(browser), // scripts/browser.mjs: marks the walk, so /flow-usage leaves it out of the app's analytics
  recordVideo: {
    dir: snapshotDir,
    size: { width: 1280, height: 720 }
  }
});
const page = await context.newPage();
```

### Step 0c: Guard Writes and Watch the Network

Install the guard shipped with this skill, `scripts/guard.mjs`, before the first navigation. Always install it, whatever the surfaces are: it classifies **every request by its host** against the surface table from Step 0, and treats any host not in the table as `read-only-live`. On those hosts it aborts anything except GET, HEAD and OPTIONS before it leaves the browser, and refuses WebSocket connections (Playwright 1.48 or later). So a local-copy walk still cannot write to a production API, a payment provider or analytics that the local build calls. It also collects console errors, uncaught exceptions and failed requests from every page in the context, popups included, with query strings and token-like path segments redacted.

```javascript
import { installGuard } from './scripts/guard.mjs'; // resolve relative to this skill's folder

// host (with port) -> mode; only list hosts the brief or config makes writable
const surfaces = {
  'localhost:3000': 'local-copy',
  // 'staging.example.com': 'write-allowed-test',
};
const guard = await installGuard(context, surfaces, { attachedOverCDP });
// throws before any navigation if a mode is not read-only-live, write-allowed-test or local-copy
// after each step:
Object.assign(stepResult, guard.take()); // console_errors, failed_requests, blocked_writes, unguarded
```

What has been verified at runtime (`tests/guard_test.mjs`, Playwright 1.65.1 with Chromium headless shell on Linux, servers counting what actually arrived): on an undeclared host, no write reached the server from `fetch` POST and PUT, XHR POST, `navigator.sendBeacon`, a dedicated worker's `fetch`, a form POST navigation, a form POST inside an iframe, a `fetch` from a popup, or a WebSocket; a POST to an external undeclared host was aborted. On a declared `local-copy` host the same writes and the WebSocket went through. Without `serviceWorkers: 'block'` a service worker's write reached the server despite the route; with it, none did (`register()` still resolves, so do not read success there as a running worker). The same results held on the runner's installed Google Chrome launched by its path through `scripts/browser.mjs`, and for a new context on a Chromium attached with `connectOverCDP`; the guard still notes CDP as unverified because a brief's attached browser may differ (its existing default context and tabs were not tested). A malformed surface table throws before any navigation, and an error inside the guard aborts the request. The modes that are not verified are listed in `references/live-safety.md` §2; anything in `unguarded` goes into the report's residual risk. Never log headers, cookies or request bodies.

Initialize an action log to track timestamps for smart trimming:

```javascript
const actionLog = [];  // { ts: number, action: string, detail: string, durationMs?: number }
const recordingStartTime = Date.now();
```

Log every action performed during the walk:

```javascript
function logAction(action, detail, durationMs) {
  actionLog.push({ ts: Date.now(), action, detail, durationMs });
}
```

### Step 1: Execute Each Step

For each step in the flow:

0. **Gate writes** — if the step has `effect: write`, `send` or `pay` and the surface is `read-only-live`, do not perform it. Record the step as `skipped` with reason `stopped before a write step (surface is read-only-live)`, mark the flow's `stopped_at`, and end this flow. The remaining steps belong on a test instance or local copy.

1. **Perform the action** — when the step names a `state`, first set `stepResult.state = { expected: step.state, seen: null }`, so that a step that breaks still says what it was to show:
   - `navigate` → `page.goto(url)`
   - `click` → `page.click(selector)`
   - `fill` → `page.fill(selector, value)`
   - `select` → `page.selectOption(selector, value)`
   - `scroll` → `page.evaluate(() => window.scrollTo(...))`  or scroll to selector
   - `wait` → `page.waitForSelector(selector)` or `page.waitForTimeout(ms)`
   - `hover` → `page.hover(selector)`

2. **Measure timing** — record `Date.now()` before and after action. Log the action:
   ```javascript
   logAction(step.action, step.selector || step.url, step.action === 'fill' ? typingDurationMs : undefined);
   ```

   Record `observed_at` (ISO 8601 with offset) and count the step toward the flow's effort: each `fill` is a typed field, each `click` a click. Record a navigate step's `target` as host and path only, with query strings and token-like path segments removed (`redactUrl` in `scripts/guard.mjs`).

2b. **Check the state** (only when the step names one) — `state: book.times` says the page must now be in that state of the flow file. Ask the page before the screenshots and again after the last width:

   ```javascript
   import { landIn, stillIn, shotName } from './scripts/state.mjs'; // relative to this skill's folder

   const marker = config.state_marker; // undefined: data-flow-state
   if (step.state) stepResult.state = await landIn(page, step.state, { marker });
   // ... the screenshots of 3 ...
   if (step.state) stepResult.state = await stillIn(page, stepResult.state, { marker });
   ```

   `visit` counts the steps so far that named this state, this one included. When `seen` is another state, the step's status is `fail`, and its finding names both. When `seen` is `null` the page names no state at all: judge the step by `expect`, and say the state was not checked. A step that lands in the state it started from looks the same when its action did nothing, so judge that one by `expect` too. Never write `seen` by hand from what the screen looks like. A waiting state is gone before it is photographed unless the server's answer is held back, so name one only in a walk that does that.

3. **Wait for rendered content, then screenshot every width** — after the action, wait for what the person came for (the `expect` text, a non-empty list, the form), not just the load event; status codes do not count as success. Then capture each width in `viewports` (default `[1440, 375]`) without navigating, so toasts and inline errors are caught at every width:

   ```javascript
   import { measureStep, mergeWidths } from './scripts/measure.mjs'; // relative to this skill's folder
   import { auditPage, mergeAudits } from './scripts/a11y.mjs';

   // the first input this screen needs, not the submit button (rules/primary-action.md);
   // with no selector, measure.mjs takes the first required input, and falls back
   // to the primary action only when the step has no input
   const primary = step.primary || firstInputStepOnThisScreen?.selector;
   const perWidth = {};
   const perAudit = {};
   for (const width of viewports) {
     await page.setViewportSize({ width, height: heightFor(width) });
     // a picture of somewhere else does not get the state's name
     const shot = step.state && stepResult.state.seen === step.state ? shotName(step.state, { width, visit }) : `step-${nn}-${step.action}@${width}.png`;
     await page.screenshot({ path: `${snapshotDir}/${shot}` });
     perWidth[width] = await measureStep(page, { primary }); // words, scroll before primary, overflow
     perAudit[width] = await auditPage(page, { exclude: config.accessibility?.exclude }); // accessibility violations of this state at this width
   }
   await page.setViewportSize({ width: viewports[0], height: heightFor(viewports[0]) });
   const audit = mergeAudits(perAudit);
   stepResult.measures = { ...mergeWidths(perWidth), ...audit.measures }; // access_critical, access_serious
   stepResult.accessibility = audit.accessibility;
   ```

   **Accessibility is checked on every walked state, with nothing to install.** `scripts/a11y.mjs` injects the one pinned copy of axe-core in `vendor/axe-core/` (version and sha256 in its `PIN`; it refuses a file that does not match) and runs the WCAG level A and AA rules. It records, per rule: id, impact, element count per width, up to ten target selectors (redacted like URLs; never page text or HTML) and the help link. Gate treatment is conservative: only `critical` violations in the page's own document fail the gate (`ACC-01`, a blocker), `serious` ones are known rough edges (`ACC-02`), and `moderate` and `minor` ones are reported with the step and compared with the previous walk. Violations inside child frames (payment fields, captchas, chat widgets) carry a `frame` and are reported, never counted. Selectors in `accessibility.exclude` in `.flowchad/config.yml` are left out of the check. If the checker cannot run on the page, the step gets `accessibility.errors` and no counts; the gate then lists ACC-01 and ACC-02 as not evaluated (residual risk), not as a gap and never as clean. A child frame it cannot check is listed in `frames_not_checked`; put it in the report's residual risk.

3b. **Count and judge the step measures** (`references/measures.md`): add `decisions`, `fields`, `clicks`, `non_task_elements` with the `non_task` list, `wait_ms` with `wait_feedback` and `wait_progress`, `dead_end` and `revisit` to `stepResult.measures`, and the step's `screen` (path, or a short screen name). Record each on every step, `false` and `0` included: the gate counts a missing value as not measured, never as zero. Counting rules decide; when unsure, count it and say why in the list.

4. **Evaluate expect** — this is the key AI step:
   - Read the `expect` string from the YAML (natural language)
   - Look at the screenshots, the current URL and the visible text (including iframes for third-party embeds)
   - Determine if the expectation is met; an empty state or "nothing available" where the goal needs content is a `fail`
   - Copy the exact words the person sees for anything that matters (headings, errors, empty states, buttons) into `words`
   - Record as `pass`, `fail`, or `error`

4b. **Cross-check claims** — if the screen states a fact (a record is valid, a value to copy, "checked", "sent", a total), verify it independently and record it under `truth_checks` (see `references/walk-checks.md`).

4c. **Mark first value** — if the step has `first_value: true` and passes, record the elapsed time since the flow's first navigation as `time_to_first_value_ms`.

5. **Check timing threshold** — if `timing` is specified and actual > threshold, flag as `slow`

6. **Judge the rules** — for every rule in `rules/` (and `.flowchad/rules/`) whose `Applies to` includes `step`, look at this step at each width and record a result when it fails, and for every blocker also when it passes: `{ "id": "FOLD-01", "result": "fail", "step": 3, "width": 375, "observed": "the status report pushes the only input 1.4 screens down" }`. Quote the exact words where they matter; never put account details, tokens or real addresses in `observed`. Rules with a `Threshold` are also applied by the gate from the measures; still judge them (a measure can miss a hidden element).

### Step 2: Handle Errors

**A broken step is a finding, not a failure.** If a step throws:
- Catch the error
- Take a screenshot of the current state
- Log the error message
- Record status as `error`
- **Continue to the next step** (unless it's a navigation failure that blocks everything)

If a step has `optional: true` and fails, record it with `"optional": true` but don't flag as critical.

If a step has `bot_check: true` (or the legacy `captcha: true`), or the walk meets a bot check it did not expect, do not stop and do not try to defeat it. Follow `references/live-safety.md` §5: switch to a local copy or test instance with the provider's test keys, or, on a test or local surface only, re-run the flow headed (`headed: true`; a headless browser cannot become headed mid-walk) and ask the person to do that one step in that window, continuing in the same session (`human_assisted: true`). Record which route was taken.

After the last step, record whether the flow reached its `goal` (`goal_reached`) and, if not, `stopped_at`: the step, the screen and the exact words where it stopped. Copy the flow's `value_moment`, its `rule_overrides` and its `friction` reasons into the result.

Then judge the rules whose `Applies to` includes `flow` (and `docs` or `agent` for those walks) over the whole walk, the same way. Every blocker that applies must end with a result (pass, fail, or n/a with the reason in `reason` or `observed`); the gate treats a missing one, or an n/a without a reason, as not judged. The gate takes the value moment as reached only from the evidence: the step marked `first_value: true`, with every step up to it recorded (index, status, measures). A `value_reached` flag in the result is not evidence. Anything that hurt the person but no rule covers goes in `not_covered`, worded without the product's nouns where possible: that is where new rules come from (`rules/README.md` § Growing without overfitting).

### Step 2a: Dead-End Pass

After the happy path, spend a short pass on the dead ends in `references/walk-checks.md` (used and expired links, repeated wrong password, limits, someone else's item, an empty account, back/refresh/double submit). On a `read-only-live` surface only try those that need no writes. Record each under `dead_ends` with the words shown and whether the person can recover.

### Step 2b: Stop Recording & Smart Trim

Close the page and context to finalize the video:

```javascript
await page.close();  // triggers video save
const videoPath = await page.video().path();
```

**Smart trim** — cut dead frames using the action log. This removes periods where nothing happens, producing a fluid replay of just the interactions.

```bash
# Extract video duration
DURATION=$(ffprobe -v error -show_entries format=duration -of csv=p=0 "$VIDEO")
FPS=$(ffprobe -v error -select_streams v -show_entries stream=r_frame_rate -of csv=p=0 "$VIDEO" | bc)
```

**Trim algorithm:**
1. For each logged action, calculate a keep-window:
   - **Before**: 1 second before the action
   - **After**: 3 seconds after the action (for `fill` actions: typing duration + 3s)
2. Merge overlapping windows
3. If trimmed version is <80% of original length, produce the trimmed cut
4. Use ffmpeg `select` filter to keep only the action windows:

```bash
# Build ffmpeg select filter from action windows
# Example: select='between(t,2.1,6.1)+between(t,8.5,12.5)'
ffmpeg -y -i "$VIDEO" \
  -vf "select='$SELECT_EXPR',setpts=N/FRAME_RATE/TB" \
  -af "aselect='$SELECT_EXPR',asetpts=N/SR/TB" \
  "${SNAPSHOT_DIR}/${FLOW_NAME}-trimmed.mp4" 2>/dev/null
```

**GIF conversion** (for embedding in issues/PRs):

```bash
# Two-pass palette-optimized GIF
ffmpeg -y -i "${TRIMMED_OR_FULL}" -vf "fps=8,scale=800:-1:flags=lanczos,palettegen" /tmp/palette.png
ffmpeg -y -i "${TRIMMED_OR_FULL}" -i /tmp/palette.png \
  -lavfi "fps=8,scale=800:-1:flags=lanczos[x];[x][1:v]paletteuse" \
  "${SNAPSHOT_DIR}/${FLOW_NAME}.gif"
```

**Output files:**
- `{flow-name}-full.webm` — raw Playwright recording
- `{flow-name}-trimmed.mp4` — action-only cut (if trim saves >20%)
- `{flow-name}.gif` — palette-optimized GIF (from trimmed if available, else full)

### Step 3: Store Results

Create a dated snapshot directory:

```
.flowchad/snapshots/
└── {YYYY-MM-DD}-{flow-name}/
    ├── step-01-navigate@1440.png
    ├── step-01-navigate@375.png
    ├── step-02-fill@1440.png
    ├── ...
    ├── {flow-name}-full.webm
    ├── {flow-name}-trimmed.mp4
    ├── {flow-name}.gif
    └── results.json
```

### results.json Schema

```json
{
  "flow": "sign-up",
  "name": "New user signs up with email and password and lands on the dashboard",
  "goal": "Account exists and the dashboard shows the person's first result",
  "timestamp": "2026-03-20T15:30:00-03:00",
  "finished_at": "2026-03-20T15:31:12-03:00",
  "duration_ms": 8500,
  "config": {
    "url": "https://staging.example.com",
    "headless": true,
    "viewports": [1440, 375]
  },
  "surface": {
    "mode": "write-allowed-test",
    "commit": null,
    "differences_from_production": []
  },
  "goal_reached": false,
  "stopped_at": { "step": 4, "screen": "/signup", "words": "Something went wrong. Please try again." },
  "counts": { "typed_fields": 2, "clicks": 1, "time_to_first_value_ms": null },
  "kind": "screens",
  "value_moment": "The dashboard shows the person's first result",
  "rules_version": "0.5.0",
  "rule_results": [
    { "id": "FOLD-01", "result": "pass", "step": 1 },
    { "id": "DEC-02", "result": "fail", "step": 4, "observed": "the password chosen at step 2 is asked for again" },
    { "id": "DOCS-01", "result": "n/a", "observed": "not a docs walk" }
  ],
  "rule_overrides": [],
  "not_covered": [],
  "steps": [
    {
      "index": 1,
      "action": "navigate",
      "target": "/signup",
      "status": "pass",
      "observed_at": "2026-03-20T15:30:02-03:00",
      "timing_ms": 1200,
      "threshold_ms": 2000,
      "slow": false,
      "screenshots": { "1440": "step-01-navigate@1440.png", "375": "step-01-navigate@375.png" },
      "expect": "registration form visible",
      "expect_met": true,
      "screen": "/signup",
      "measures": {
        "words": 41, "reading_time_s": 10, "controls": 6,
        "scroll_before_primary_vh": { "1440": 0, "375": 0 },
        "horizontal_overflow_px": { "1440": 0, "375": 0 },
        "decisions": 1, "fields": 0, "clicks": 0,
        "non_task_elements": 1, "non_task": ["newsletter banner"],
        "wait_ms": 1200, "wait_feedback": true, "dead_end": false, "revisit": false,
        "access_critical": { "1440": 0, "375": 0 }, "access_serious": { "1440": 2, "375": 2 }
      },
      "words": ["Create your account", "Sign up"],
      "accessibility": {
        "checker": "axe-core 4.14.1",
        "ruleset": ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"],
        "violations": [
          { "id": "color-contrast", "impact": "serious", "count": { "1440": 2, "375": 2 }, "targets": [".hint"], "help": "Elements must meet minimum color contrast ratio thresholds", "help_url": "https://dequeuniversity.com/rules/axe/4.14/color-contrast" }
        ],
        "frames_not_checked": [],
        "rules_by_impact": { "critical": 0, "serious": 1, "moderate": 0, "minor": 0 }
      },
      "console_errors": [],
      "failed_requests": [],
      "blocked_writes": [],
      "truth_checks": []
    },
    {
      "index": 2,
      "action": "fill",
      "target": "#email",
      "status": "pass",
      "observed_at": "2026-03-20T15:30:04-03:00",
      "timing_ms": 150,
      "screenshots": { "1440": "step-02-fill@1440.png", "375": "step-02-fill@375.png" }
    }
  ],
  "dead_ends": [
    { "case": "used verification link", "words": "This link has expired", "recoverable": true, "observed_at": "2026-03-20T15:31:05-03:00" }
  ],
  "environment_checks": [
    { "what": "app host resolves and serves TLS", "result": "ok", "checked_at": "2026-03-20T15:29:58-03:00" }
  ],
  "residual_risk": [],
  "video": {
    "full": "sign-up-full.webm",
    "trimmed": "sign-up-trimmed.mp4",
    "gif": "sign-up.gif",
    "full_duration_s": 32.1,
    "trimmed_duration_s": 8.4
  },
  "action_log": [
    { "ts": 1711270365123, "action": "navigate", "detail": "/signup" },
    { "ts": 1711270366500, "action": "fill", "detail": "#email", "durationMs": 800 }
  ],
  "summary": {
    "total": 4,
    "passed": 3,
    "failed": 1,
    "errors": 0,
    "skipped": 0,
    "slow": 1,
    "pass_rate": 0.75
  }
}
```

`kind` is `screens` (default), `docs`, `agent` or `map`; docs and agent walks record flow-level `measures` (`commands_to_install`, `unanswered_questions`, `wrong_turns`) directly. `steps[].measures` and `rule_results` are new in 0.5.0; older snapshots without them load, but the gate reports their blockers as not judged.

`steps[].state` is there when the flow's step names a state: `{ "expected": "book.times", "seen": "book.times" }`. The gate fails a walk whose page was in another state, whatever the step's status says, and reports INCOMPLETE when the page names none or the step's status is `error`.

`steps[].accessibility` and the `access_critical` and `access_serious` measures are new in rules 0.6.0; a walk without them (older walks, or the agent's direct-Playwright fallback) gets ACC-01 and ACC-02 as not evaluated: the gate does not hold the walk for them and the report names them as residual risk.

`steps[].screenshots` maps width to file. Snapshots written before this schema have a single `screenshot` string instead; downstream skills accept both.

### Step 4: Upload Evidence (only when asked)

Evidence stays local by default. The upload script enforces this itself: it uploads only when `config.yml` has an uncommented `evidence.backend: s3`, or when the brief asks for published evidence and you set `FLOWCHAD_UPLOAD_CONFIRMED=1` for that run; otherwise it exits 3 with "evidence stays local". Before uploading, look at every file: nothing may show real account details, tokens or customer data (`references/live-safety.md` §4). Uploads go to the public evidence bucket through the `evidence-upload` skill and cannot be deleted by the walker.

```bash
# One lookup for every Flowchad script: this skill's own install first (Claude Code fills in
# CLAUDE_SKILL_DIR, plugin installs included), then project and home installs, then the newest
# plugin copy, for a plugin installed during this session whose skills have not loaded yet.
flowchad_skill() { for d in "${CLAUDE_SKILL_DIR}/.." .flowchad/skills .claude/skills .agents/skills "$HOME/.claude/skills" "$HOME/.agents/skills" $(ls -dt "$HOME"/.claude/plugins/cache/*/flowchad/*/.flowchad/skills 2>/dev/null); do for f in "$@"; do [ -f "$d/$f" ] && { echo "$(cd "$(dirname "$d/$f")" && pwd)/${f##*/}"; return 0; }; done; done; return 1; }
UPLOAD=$(flowchad_skill evidence-upload/scripts/upload_evidence.sh)

if [ -z "$UPLOAD" ] || ! bash "$UPLOAD" --gate; then
  echo "evidence stays local"   # report local paths; skip the rest of this step
else
  # Upload each screenshot (owner/repo is detected from git remote origin)
  for screenshot in "${SNAPSHOT_DIR}"/step-*.png; do
    URL=$(bash "$UPLOAD" --url-only --prefix "${FLOW_NAME}/${DATE}" "$screenshot")
    # Store URL in results
  done
  # Upload GIF if it exists
  if [ -f "${SNAPSHOT_DIR}/${FLOW_NAME}.gif" ]; then
    GIF_URL=$(bash "$UPLOAD" --url-only --prefix "${FLOW_NAME}/${DATE}" "${SNAPSHOT_DIR}/${FLOW_NAME}.gif")
  fi
fi
```

Add evidence URLs to `results.json`:

```json
{
  "evidence": {
    "backend": "s3",
    "screenshots": {
      "step-01-navigate": "https://<bucket>.s3.<region>.amazonaws.com/owner/repo/flow/date/3f9c0a1b2c3d4e5f-step-01-navigate.png"
    },
    "gif": "https://<bucket>.s3.<region>.amazonaws.com/owner/repo/flow/date/9a8b7c6d5e4f3a2b-flow.gif"
  }
}
```

If evidence upload fails (secret not configured, network error), log a warning and continue — evidence is best-effort, never blocks the walk.

### Step 5: Clean Up

Close the page, context and browser. Stop any local server or container the walk started and any machine created for it. Print what was left running, if anything, and why.

## Output

After the walk completes, print a summary:

```
## Flow Walk: sign-up

Surface: staging.example.com (write-allowed-test)
✓ step 1: navigate /signup (1.2s)  15:30:02
✓ step 2: fill #email (0.15s)       15:30:04
✗ step 3: fill #password — element not found
✓ step 4: click submit (2.8s) ⚠️ slow (threshold: 2s)

Goal reached: no — stopped at step 3 (/signup)
Results: 3/4 passed, 1 slow · typed 1 · clicks 1 · first value: not reached
Rules: 2 failed (FOLD-01 blocker, NOISE-01) · screens 3 · decisions 2 · scroll before primary 375: 1.4
Accessibility: critical 0 · serious 2 (color-contrast, step 1) · moderate 0 · minor 0
Console errors: 2 (step 4) · failed requests: 1 (POST /api/signup 500)
Snapshot: .flowchad/snapshots/2026-03-20-sign-up/
```

### Show the GIF

If a GIF was generated, **always show it to the user immediately**. Use the Read tool to display the GIF file — it renders inline in VS Code and most terminals:

```
Read the GIF file: .flowchad/snapshots/{date}-{flow-name}/{flow-name}.gif
```

This is the "magic moment" — the user sees their flow animated right in the chat.

### Suggest next steps with context-aware viewing tips

```
📎 **Walk recording saved!**

**View the GIF:**
- It's displayed above ↑ (if you're in VS Code / Claude Code)
- Open it in Finder: `open .flowchad/snapshots/2026-03-20-sign-up/sign-up.gif`
- Drag it into a GitHub PR or issue for inline preview

**Video:** .flowchad/snapshots/2026-03-20-sign-up/sign-up-trimmed.mp4

**Next:**
- `/flow-gate sign-up` — may this be handed to a human tester? (blockers, measures, rough edges)
- `/flow-report sign-up` — generate a friction report from these results
- `/flow-suggest sign-up` — get prioritized improvement suggestions
```
