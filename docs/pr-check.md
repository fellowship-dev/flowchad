# The pull request check

`action.yml` at the root of this repository is a GitHub Action, and the one way flowchad checks a pull request. The workflow that flow-mock's `adopt.mjs` writes (`.github/workflows/flowchad.yml`, from `flow-atlas/templates/compare-refs.yml`) runs it. On a pull request it:

1. builds the app's mockup at the pull request's base and at its head, each from a worktree of its own, takes every state of the flow files in each and writes one atlas of both (flow-atlas's `compare-refs.sh`);
2. brings the base and the head to every state by the ways of `atlas/screens.json` and says what differs (flow-mock's `sides.mjs`);
3. keeps the atlas, every picture, its check and what differs with the run, as the artifact `flowchad-<name>`;
4. sets the commit status `flowchad/<name>` on the head that was built;
5. writes one comment on the pull request that lists only the states that are not the same, with a colored diagram of each flow chart that changed, and edits that same comment on every later push. Only a comment written by the token's own login (`author`) is edited: anyone can paste the marker into a comment of theirs, and that one is left alone.

When a flow file changed between the first and the last ref, the same comment shows each flow that changed as one Mermaid state diagram, which GitHub draws: added states green and marked **+**, changed or renamed ones amber and **~**, removed ones red, dashed and **−**. A state diagram cannot color its transitions, so each transition that changed carries the mark in its label, and a list under the diagram says every change in words. Above it is the shortest path to the value moment, in states, before and after. The flow files are read from git at each ref (`<mock>/flows/`), the chart of each is its proposal (After, or the only one), and a state is its `<flow>.<state>` id: a new Mermaid alias is no change, and a new id with the same words as exactly one removed state is a rename (words two states share stay removed plus added). A flow change never fails the check, and a gallery (one ref) has no flow section. A chart of more than 40 states keeps its list and loses its diagram; past 30,000 characters the section leaves out diagrams, then flows, and says so. `flow-diff/scripts/chart-diff.mjs` makes it, and prints it on its own with `--before <flows> --after <flows>`.

Run by hand (`workflow_dispatch`) with `refs`, it puts any two or more refs in the atlas and compares the first with the last; there is no pull request, so the comment is in the run's summary only.

## The gallery on every push

On a push to main the same action builds that one commit: every state of its flow files, with no picker and nothing compared. It keeps the gallery as the artifact `flowchad-<name>` of that run, sets the status `flowchad/<name>` on the commit ("Gallery of main at 1a2b3c4."), and writes the full commit id in the run's summary. Given one ref by hand, it does the same for that ref. The status fails when the commit was not built, its charts and tables disagree, or the atlas could not be written or misses a screen.

The push has no paths, so the gallery is of the latest commit of main: a push cancels the build still running for an older commit, and that commit gets no gallery. How far the newest gallery lags main is the commits between the two:

```sh
built=$(gh run list --workflow flowchad.yml --branch main --event push --status success --limit 1 --json headSha -q '.[0].headSha')
git fetch -q origin main && git rev-list --count "$built..origin/main"
```

`0` means main's head has its gallery. A run still going, or a run that failed, leaves the last good gallery in place and the count grows. The status on main's head says the same thing for one commit: `gh api repos/<owner>/<repo>/commits/main/status -q '.statuses[] | select(.context == "flowchad/atlas") | .description'`. To open the gallery: `gh run download <run> -n flowchad-atlas`, then `atlas.html`.

The status fails when a ref was not built, when the head's charts and tables disagree (`flowfile.mjs --check`), when the atlas could not be written or misses a screen (`check-atlas.mjs`), or when a state could not be compared. A state that differs never fails it: showing the difference is the point. The same reasons fail the step, so the job is red too.

A state whose way in `atlas/screens.json` is not one way for every build, under `"*"`, is **not comparable**: a way under a build's own name, or a `nearest`, means the builds get there differently, so one way cannot bring both sides to it. The comment lists it as "Not comparable" and the status does not fail on it. The atlas still shows it in each build.

Two refs whose builds come from flowchad releases on either side of the mount contract (flow-mock's `references/setup.md`) are **not comparable** at all: a pull request that moves flowchad's pin builds its base with the older runtime, which has no `window.mount`. The comment and the status say so, with that reason, and the check does not fail; the atlas still shows the head, and marks each screen of the base "Not comparable". Only the base can be not comparable: a head that does not mount (its entry throws, or never calls `mock.gallery`) fails the check as "the proposal does not mount", with what it threw, and the atlas lists each of its screens as missed.

An open decision in the flow files (a **D-n** under Decisions) that `atlas/plan.mjs` maps no screens for does not fail the check either: it was there before the pull request. The atlas lists it under Decisions as a card of words, its ID and question, marked "No screens yet", with nothing to choose. Map each option to `{ build, state }` in the plan's `cards` to give it screens; a card that is mapped must have a screen for every option, or the atlas is not written and the check fails. An atlas of builds rather than refs (flow-atlas `--mockups` with a plan's `builds`) still refuses an open decision without screens.

## What it needs

The mockup in `.flowchad/mock/`, as `adopt.mjs` writes it and `flow-mock/references/setup.md` says how to adapt it:

- `build.mjs`, run as `node build.mjs --app <worktree of the ref> --out <folder>`. Each ref is built by the head's `build.mjs`.
- `flows/`, the flow files.
- `atlas/plan.mjs`, the atlas's words.
- `atlas/screens.json`, the way to each state, under `"*"` for every build.

And flowchad at the same commit in `.flowchad/flowchad`, because the mockup imports its runtime from there. Node 20 or later.

## Add it to an app

Run `adopt.mjs` (`flow-mock/references/setup.md`): it writes `.github/workflows/flowchad.yml` with flowchad pinned to one commit. Adapt its lines marked ADAPT. It is this, with that commit in place of `<sha>`:

```yaml
name: flowchad

on:
  # Every push to main, with no paths: the gallery is of the latest commit of main; a push
  # cancels the build still running for an older commit. How far it lags is the commits
  # between them (flowchad's docs/pr-check.md).
  push:
    branches: [main] # ADAPT: the default branch
  pull_request:
    paths:
      # ADAPT: the files the screens are made of, and the mockup itself.
      - src/**
      - .flowchad/mock/**
      - .github/workflows/flowchad.yml
  workflow_dispatch:
    inputs:
      refs:
        description: One branch, tag or commit for its gallery, or two or more by spaces to compare (main HEAD); the flow files are held to the last
        required: true

permissions:
  contents: read
  pull-requests: write
  statuses: write

concurrency:
  group: flowchad-${{ github.event_name == 'workflow_dispatch' && github.run_id || github.ref }}
  cancel-in-progress: true

jobs:
  atlas:
    runs-on: ubuntu-latest
    timeout-minutes: 30
    env:
      FLOWCHAD: <sha>
      PLAYWRIGHT_DIR: ${{ github.workspace }}/../tools
      ESBUILD_DIR: ${{ github.workspace }}/../tools
    steps:
      - uses: actions/checkout@v4
        with:
          ref: ${{ github.event.pull_request.head.sha }}
          fetch-depth: 0
          persist-credentials: false
      - uses: actions/setup-node@v4
        with:
          node-version: 22
      - name: Get flowchad at the commit this app pins
        run: |
          git init -q .flowchad/flowchad
          git -C .flowchad/flowchad fetch -q --depth 1 https://github.com/fellowship-dev/flowchad "$FLOWCHAD"
          git -C .flowchad/flowchad checkout -q FETCH_HEAD
      # ADAPT: what the mockup's build.mjs needs, and a browser. Installed outside the checkout.
      - name: Get the build tool and a browser
        run: |
          mkdir -p "$PLAYWRIGHT_DIR" && cd "$PLAYWRIGHT_DIR"
          npm init -y >/dev/null && npm install --no-audit --no-fund playwright@1
          npx playwright install --with-deps --only-shell chromium
      - uses: fellowship-dev/flowchad@<sha>
        with:
          mock: .flowchad/mock
          refs: ${{ inputs.refs }}
          playwright-dir: ${{ env.PLAYWRIGHT_DIR }}
```

Inputs, all optional:

| Input | Default | |
|---|---|---|
| `mock` | `.flowchad/mock` | the mockup's folder: `build.mjs`, `flows/`, `atlas/plan.mjs`, `atlas/screens.json` |
| `build` | `build.mjs` in `mock` | the build of each ref |
| `app` | `.` | the checkout whose refs are built |
| `refs` | the pull request's base and head commits; on a push, the commit pushed | `[name=]<branch, tag or commit>` by spaces: one is its gallery; of two or more the first is compared with the last |
| `name` | `atlas` | names the comment, the status and the artifact: one per mockup |
| `workers` | `6` | pages open at once while comparing |
| `playwright-dir` | empty | a folder with playwright installed; empty installs `playwright@1` and Chromium |
| `comment` | `true` | `false` leaves the comment and status out; the run's summary has the comment. On a push there is no comment, only the status |
| `token` | `github.token` | writes the comment and the status |
| `author` | `github-actions[bot]` | the token's login: only a comment by it is edited. With an app's token, `<app>[bot]` |

Outputs: `state` (`success` or `failure`), `comment-url` (empty on a push), `gallery-url`.

Two mockups in one app are two steps with different `mock` and `name`: each has its own comment, status and artifact.

## Forks and `pull_request_target`

Use `pull_request`. On a pull request from a fork GitHub gives that event a token that can only read and no secrets, so the head's code, which the check runs, can reach nothing. The action sees the fork and leaves the comment in the run's summary instead of on the pull request.

Do not switch to `pull_request_target` to get the comment on forks. That event runs with a token that can write and with the repository's secrets, and this check builds and runs the head's code: a fork could change `build.mjs` and take both. The action itself needs no secret, and it refuses to run on `pull_request_target`: it stops at its first step with an error, before it checks out or builds anything.

Dependabot's pull requests get a token that can only read, as forks do, and GitHub answers 403 to a comment or a status. The action skips both on a run by `dependabot[bot]`; the run's summary has the comment.

The permissions above are all it needs: `contents: read` to check out, `pull-requests: write` for the comment, `statuses: write` for the status. A push needs no more: it writes the status only.

## In this repository

`.github/workflows/pr-check.yml` runs the action (`uses: ./`) on pull requests that touch it, `flow-mock`, `flow-atlas` or `examples/ready-set-mail`, and on every push to main. Here the mockup changes and the app stays at one commit, so each ref is built by `examples/build-ref.mjs`: that ref's mockup of one example (`EXAMPLE`) around its app at the pinned commit (`EXAMPLE_APP`). On a push it publishes the galleries of Ready Set Mail and OpenSEO (`flowchad-ready-set-mail`, `flowchad-openseo`, and their statuses on the commit); their atlas files are `examples/<example>/atlas/`. The Prancing Pony's mockup lives in its own repository, which publishes its own gallery (`examples/pony/README.md`). `tests/pr_check_test.mjs` covers the comment, the status and the edit in place against a local stand-in for GitHub; `tests/chart_diff_test.mjs` the flow section, and `tests/chart_diff_page_test.mjs` its diagram as Mermaid 11 draws it.

## What it is not

It compares two builds of a mockup, not the app's real server: see what `sides.mjs` leaves out in `flow-mock/SKILL.md`. It does not run `flow-gate`, which judges a walk against the rules and needs a walker's judgements. The gallery is an artifact of the run, not a site: download it (`gh run download <run> -n flowchad-atlas`) and open `atlas.html`. Artifacts expire with the repository's retention (90 days by default).

Not done yet (issue #27): a pass or fail for each flow, pictures of the differences in the comment, runs against the app's dev server, blocking a merge on a difference when a repository asks for it, and building only when the changed files touch the screens.
