# Workflows

## Editing Skill Specs

Skill specs (`.flowchad/skills/*/SKILL.md`) are the core product. They have subtle inter-skill dependencies — read carefully before editing.

### Rules

1. **Algorithm changes** — update both the SKILL.md narrative and any code snippets together. The AI reads both; contradictions cause broken behavior.

2. **New output fields** — if you add fields to `results.json` in `flow-walk/SKILL.md`, also update all downstream skills that read results: `flow-report`, `flow-diff`, `flow-suggest`.

3. **Config additions** — add new fields to `.flowchad/config.yml` as commented-out examples with inline documentation. Never use real values.

4. **Knowledge changes** — if the friction taxonomy or flow schema changes, update the relevant knowledge file *and* check that the affected skill specs reference the correct file path.

## Editing Rules

Rules live in `.flowchad/skills/flow-walk/rules/` and follow the format and admission test in its README. A change adds or edits the rule, adds a CHANGELOG line naming its id, and passes `bash .flowchad/skills/flow-walk/scripts/lint_rules.sh`. Reversing or narrowing a rule replaces it (`Replaces:`) and retires the old one; ids are never reused. Keep client and product names out of the public repo: run the lint with `FLOWCHAD_FORBIDDEN_TERMS=<private list>` before pushing.

New results.json fields used by the gate (`steps[].measures`, `rule_results`, `rule_overrides`, `value_moment`, `kind`) must stay optional for older snapshots: the gate reports their blockers as not judged rather than passing them.

## Editing Shell Scripts

Scripts in `scripts/` are called by skill specs. Requirements:

- **Portable bash only** — no bash 4+ features (no associative arrays, no `${arr[-1]}`), no `greadlink`
- **Test on both macOS and Linux** before merging: `bash tests/pulse_test.sh` covers `pulse.sh`; `bash tests/upload_gate_test.sh` covers the evidence publishing gate; `bash tests/rules_lint_test.sh` covers the rule admission lint; `bash tests/changed_test.sh` covers `flow-gate/scripts/changed.sh` in a scratch git repo; `node tests/gate_test.mjs` and `node tests/flowmap_test.mjs` (Node built-ins only) cover the gate and the flow-map measures; `node tests/flowfile_test.mjs` covers state-chart flow files; `node tests/flows_page_test.mjs` covers the one page of every flow (`flow-diagram/scripts/flows-page.mjs`) and its `--check`; `node tests/coverage_test.mjs` covers which of their states are built and walked; `node tests/compare_test.mjs` covers the side-by-side page of `flow-diff --builds`; `node tests/mock_test.mjs` covers the server boundary and the search of `flow-mock`; `node tests/sides_test.mjs` covers its page of two builds; `node tests/one_file_test.mjs` covers packing that page into one file; `node tests/scan_test.mjs` covers the scan of a repository's source; `node tests/pr_check_test.mjs` covers the pull request check of `action.yml` (its comment, status and edit in place); `node tests/doctor_test.mjs` covers `flow-walk/scripts/doctor.mjs` and `browser.mjs` on faked machines (browser paths per OS, the Playwright driver, extension signals, the `extensions:` answers), and that every other shipped script gets its browser from `browser.mjs`; `node tests/skill_paths_test.mjs` keeps the one `flowchad_skill` lookup identical in every skill and resolves it for plugin, project and home installs, keeps `$N` (which Claude Code replaces with skill arguments) out of every SKILL.md, and runs flow-reproduce's base URL block; `node tests/guard_test.mjs`, `node tests/measure_test.mjs`, `node tests/state_test.mjs`, `node tests/compare_page_test.mjs`, `node tests/clock_test.mjs`, `node tests/sides_page_test.mjs` and `node tests/one_file_page_test.mjs` (need Playwright and Chromium) cover the flow-walk write guard against servers that count what arrives, the in-page measures, the check that a step landed in the state it names, the clock that holds a mockup's time for `sides.mjs`, the side-by-side page in use, and the one file: that nothing of one build reaches the other. CI runs these on Linux for every commit, and on macOS for a pull request that changes a `.sh` file, a `SKILL.md`, `action.yml` or the tests workflow, nightly, and on demand with `gh workflow run tests --ref <branch>`.

Scripts that ship with a skill (`.flowchad/skills/*/scripts/`) follow the same rules; they are what `npx skills add` installs, while root `scripts/` only reaches users through `update.sh`.

## Contributing

- **Open an issue before a large refactor** — skill specs have subtle cross-skill dependencies. Getting alignment first prevents wasted work.
- **Update `QUALITY_SCORE.md`** when closing skill-related issues — it tracks per-skill health and open issue tracking.
- **Reference accepted specs** — the `specs/` directory contains accepted feature specs; reference them in PRs that implement them.

## Releasing / Distributing

There is no build step. Users install the latest version directly from GitHub. Claude Code (skills and subagent):

```bash
claude plugin install flowchad --marketplace Fellowship-dev/flowchad
```

Other agents (skills only):

```bash
npx skills add Fellowship-dev/flowchad --skill '*'
```

`.claude-plugin/plugin.json` carries no `version` on purpose: Claude Code then tracks the latest commit, so `claude plugin update flowchad` picks up every merge. A new skill folder under `.flowchad/skills/` ships with no manifest change; a new agent file must be added to `agents` in `plugin.json`.

To update an existing `skills` CLI install:

```bash
npx skills remove flow-scan flow-walk flow-report flow-add flow-update flow-suggest flow-diff flow-diagram flow-reproduce flow-pulse flow-gate flow-atlas flow-mock flowchad-setup evidence-upload -y
npx skills add Fellowship-dev/flowchad --skill '*'
```

Note: `npx skills update` has a [known bug](https://github.com/vercel-labs/skills/issues/337) where project-scoped installs are not tracked in the global lock file, so updates are not detected.
