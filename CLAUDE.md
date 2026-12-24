# Flowchad — Developer Guide

Flowchad is a **skills package** — AI-readable slash commands for automated UX QA. No build step. The few shipped scripts have tests in `tests/` (`bash tests/pulse_test.sh`; `bash tests/upload_gate_test.sh`; `bash tests/rules_lint_test.sh`; `bash tests/changed_test.sh`; `node tests/gate_test.mjs`; `node tests/flowmap_test.mjs`; `node tests/flowfile_test.mjs`; `node tests/flows_page_test.mjs`; `node tests/usage_test.mjs`; `node tests/coverage_test.mjs`; `node tests/linked_test.mjs`; `node tests/compare_test.mjs`; `node tests/mock_test.mjs`; `node tests/sides_test.mjs`; `node tests/one_file_test.mjs`; `node tests/mockup_atlas_test.mjs`; `node tests/refs_test.mjs`; `node tests/scan_test.mjs`; `node tests/apps_test.mjs`; `node tests/manifest_test.mjs`; `node tests/readme_test.mjs`; `node tests/axe_vendor_test.mjs`; `node tests/replay_test.mjs`; `node tests/pr_check_test.mjs`; `node tests/chart_diff_test.mjs`; `node tests/doctor_test.mjs`; `node tests/skill_paths_test.mjs`; the replay set in `tests/replay/` (scored by `score.mjs`, published in `docs/evals.md`); `PLAYWRIGHT_DIR=<dir with playwright> node tests/guard_test.mjs`, `tests/measure_test.mjs`, `tests/state_test.mjs`, `tests/compare_page_test.mjs`, `tests/clock_test.mjs`, `tests/sides_page_test.mjs`, `tests/one_file_page_test.mjs`, `tests/mockup_atlas_page_test.mjs`, `tests/a11y_test.mjs`, `tests/gallery_test.mjs`, which also needs `@playwright/test` there, and `tests/chart_diff_page_test.mjs`, which also needs `mermaid@11` there), run by `.github/workflows/tests.yml`: the script tests on macOS and Linux, the browser tests on Linux. `examples/openseo/` is a mockup of a real app, built and checked by `.github/workflows/mockup.yml`; `examples/ready-set-mail/` is another, beside a proposed change, built by `mockup-ready-set-mail.yml`. The Prancing Pony keeps its own mockup in its repository (`fellowship-dev/prancing-pony`, `.flowchad/mock/`), pinned to a flowchad commit, with a workflow that puts any refs side by side; `examples/pony/README.md` points there; `examples/pony/readme-picture.mjs`, run by `.github/workflows/readme-picture.yml`, builds that mockup at two commits and makes the README's picture (`docs/images/pony-before-after.png`), whose first screen `tests/readme_test.mjs` holds to the decided wording and install line. `action.yml` is the pull request check as a GitHub Action (`docs/pr-check.md`); `.github/workflows/pr-check.yml` runs it on this repository's own pull requests, and on every push to main publishes the galleries of Ready Set Mail and OpenSEO through `examples/build-ref.mjs`.

## Install / Distribute

```bash
claude plugin install flowchad --marketplace Fellowship-dev/flowchad   # Claude Code: skills + subagent
npx skills add Fellowship-dev/flowchad --skill '*'                     # other agents: skills only
```

Both read `.claude-plugin/plugin.json` (`skills`, `agents`); `marketplace.json` beside it makes the repo its own marketplace. No `SKILL.md` at the repo root: the `skills` CLI would install only that file.

## Repository Structure

```
.flowchad/skills/*/SKILL.md   # Skill implementations (the core product)
.flowchad/skills/flow-walk/rules/  # The rule set walks are judged against (admission test in its README)
.flowchad/skills/flow-walk/vendor/axe-core/  # The one vendored file: pinned axe-core (MPL-2.0), version and sha256 in PIN
.flowchad/knowledge/          # Reference docs loaded by skills during execution
.flowchad/config.yml          # Config template — ships to user projects on install
.flowchad/templates/          # Example flow YAMLs users copy and customize
scripts/                      # Portable bash utilities called by skill specs
agents/flowchad.md            # Claude Code subagent definition (ships in the plugin)
.claude-plugin/                # plugin.json + marketplace.json: what the one install line ships
examples/                     # A whole mockup of a real app (flow-mock), built in CI only
docs/                         # Agent reference documentation
specs/                        # Accepted feature specs
QUALITY_SCORE.md              # Per-skill quality grades and open issues
```

## The Sixteen Skills

| Command | What it does |
|---------|-------------|
| `/flowchad-setup` | Auto-discovers routes, tests, analytics — scaffolds config + flow definitions |
| `/flow-scan [repo]` | Reads the source, no browser and no setup: a ranked list of faults in how screens handle failure, waiting and emptiness |
| `/flow-walk <name>` | Executes flow steps via Playwright CDP, captures screenshots + timing + video |
| `/flow-report <name>` | Reach-goal table, findings ranked launch blocker / should fix / later, files GitHub issues |
| `/flow-add <description>` | Creates a new flow YAML from natural language |
| `/flow-update <name> <change>` | Updates an existing flow to reflect product changes |
| `/flow-suggest <name>` | Prioritized improvement plan ranked by effort vs impact |
| `/flow-diff <name>` | Compares walk snapshots across time, or two builds side by side state by state (`--builds`); its `chart-diff.mjs` colors what a change did to the flow charts, for the PR check |
| `/flow-diagram <name>` | Generates Mermaid flowchart from a flow definition; `--page` runs `flows-page.mjs`: the flows of a folder on one Markdown page (`.flowchad/FLOWS.md`): each flow that has a chart with its chart, step lists with none in one list at the end, no browser |
| `/flow-reproduce <issue-ref>` | Reproduces a customer-reported bug in-browser, attaches evidence to the GitHub issue |
| `/flow-pulse [init\|run]` | Content-matched HTTP check of each flow's key step after a deploy |
| `/flow-gate <name\|all>` | PASS/FAIL/INCOMPLETE before human testing; `--changed` lists flows a diff touches |
| `/flow-atlas [--after <change>]` | Visual map by user flow: connected screenshots, entries, branches and outcomes; optional findings. Or an atlas of flow-mock builds, today beside a proposal on two phones, with decision cards (`--mockups`) |
| `/flow-mock <name>` | A mockup made of the app's own components around a made-up server, every state one tap away, its state chart checked by clicking; or two builds of it side by side (`--before`, `--after`), also as one file without frames |
| `/flow-usage <name>` | A flow file against a recorded analytics export: conversion on each edge, the state where most people stop, moves the chart lacks; counts only |
| `/evidence-upload` | Uploads reviewed screenshots/GIFs to the public evidence S3 bucket (opt-in) |

## Key Rules

1. **Skill specs are the core product** — edit with care; they have subtle inter-skill dependencies.
2. **Never commit credentials** to `config.yml`; use `$ENV_VAR` references only.
3. **Scripts must be portable bash** — no bash 4+ features, no `greadlink`. Test on macOS + Linux. CI runs Linux on every commit; macOS runs nightly, on a pull request that changes a `.sh` file, a `SKILL.md`, `action.yml` or the tests workflow, and on demand (`gh workflow run tests --ref <branch>`).
4. **Open an issue before a large refactor** — skill specs have cross-skill dependencies.
5. **Update QUALITY_SCORE.md** when closing skill-related issues.
6. **Live safety is a default, not a brief item** — new walking behaviour must respect `flow-walk/references/live-safety.md` (surface modes, write guard, no secrets in output, private evidence).
7. **Keep `agents/flowchad.md` in step with the skills** — it is the short behavioural version of flow-walk + flow-report + flow-gate.
8. **Rules change only through the admission test** (`flow-walk/rules/README.md`): a source or two independent flows, product-neutral wording, a CHANGELOG line, and `bash .flowchad/skills/flow-walk/scripts/lint_rules.sh` passing. No client or product names, ever: pass private terms with `FLOWCHAD_FORBIDDEN_TERMS`.

## Reference

- [Architecture](docs/architecture.md) — repo concepts: skill specs vs knowledge docs, config template, evidence hosting
- [Workflows](docs/workflows.md) — how to edit skill specs, shell scripts, contributing rules
- [Evals](docs/evals.md) — the replay set and its published score; add a case for each wrong call
- [PR check](docs/pr-check.md) — the GitHub Action: a pull request's mockup at base and head, one comment, a status
