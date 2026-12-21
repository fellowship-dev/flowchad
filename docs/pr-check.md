# The pull request check

`action.yml` at the root of this repository is a GitHub Action. On a pull request it:

1. builds the app's mockup twice, at the pull request's base and at its head (`flow-mock/scripts/refs.mjs`, each from a worktree of its own);
2. brings both to every state of the flow files and says what differs (`sides.mjs`), and writes the page of the two side by side (`page.mjs`);
3. keeps that page, every picture and `refs.json` with the run, as the artifact `flowchad-<name>`;
4. sets the commit status `flowchad/<name>` on the head that was built;
5. writes one comment on the pull request that lists only the states that are not the same, and edits that same comment on every later push. Only a comment written by the token's own login (`author`) is edited: anyone can paste the marker into a comment of theirs, and that one is left alone.

The status fails when a side was not built, when the head's charts and tables disagree (`flowfile.mjs --check`), or when a state could not be compared. A state that differs never fails it: showing the difference is the point. The same reasons fail the step, so the job is red too.

It needs the app's mockup as `flow-mock/references/setup.md` describes it: `build.mjs`, `flows/`, `plan.mjs` and `found.json` (the way to each state) in `.flowchad/mock/`. Each side is built by the head's `build.mjs`, run as `node build.mjs --app <worktree of the ref> --out <folder>`.

## Add it to an app

`.github/workflows/flowchad.yml`, with the commit of flowchad to pin in place of `<sha>`:

```yaml
name: flowchad

on:
  pull_request:
    paths:
      - src/**              # the files the screens are made of
      - .flowchad/mock/**

permissions:
  contents: read
  pull-requests: write
  statuses: write

concurrency:
  group: flowchad-${{ github.event.pull_request.number }}
  cancel-in-progress: true

jobs:
  mockup:
    runs-on: ubuntu-latest
    timeout-minutes: 40
    steps:
      - uses: actions/checkout@v7
        with:
          ref: ${{ github.event.pull_request.head.sha }}
          fetch-depth: 0             # both refs are built from this checkout
          persist-credentials: false
      - uses: actions/setup-node@v7
        with:
          node-version: 22
      # the mockup's files import flowchad from here (setup.md): the same commit as below
      - run: |
          git init -q .flowchad/flowchad
          git -C .flowchad/flowchad fetch -q --depth 1 https://github.com/fellowship-dev/flowchad <sha>
          git -C .flowchad/flowchad checkout -q FETCH_HEAD
      # whatever build.mjs needs installed, outside the worktrees it is given
      - uses: fellowship-dev/flowchad@<sha>
```

Inputs, all optional:

| Input | Default | |
|---|---|---|
| `mock` | `.flowchad/mock` | the mockup's folder |
| `build`, `flows`, `plan`, `report` | `build.mjs`, `flows`, `plan.mjs`, `found.json` in `mock` | each on its own |
| `app` | `.` | the checkout whose refs are built |
| `base`, `head` | the pull request's base and head commits | any branch, tag or commit |
| `name` | the folder's name | names the comment, the status and the artifact: one per mockup |
| `workers` | `6` | pages open at once |
| `playwright-dir` | empty | a folder with playwright installed; empty installs `playwright@1` and Chromium |
| `comment` | `true` | `false` leaves the comment and status out; the run's summary has the comment |
| `token` | `github.token` | writes the comment and the status |
| `author` | `github-actions[bot]` | the token's login: only a comment by it is edited. With an app's token, `<app>[bot]` |

Outputs: `state` (`success` or `failure`), `comment-url`, `gallery-url`.

Two mockups in one app are two steps with different `mock` and `name`: each has its own comment and status.

## Forks and `pull_request_target`

Use `pull_request`. On a pull request from a fork GitHub gives that event a token that can only read and no secrets, so the head's code, which the check runs, can reach nothing. The action sees the fork and leaves the comment in the run's summary instead of on the pull request.

Do not switch to `pull_request_target` to get the comment on forks. That event runs with a token that can write and with the repository's secrets, and this check builds and runs the head's code: a fork could change `build.mjs` and take both. The action itself needs no secret.

Dependabot's pull requests get a token that can only read, as forks do, and GitHub answers 403 to a comment or a status. The action skips both on a run by `dependabot[bot]`; the run's summary has the comment.

The permissions above are all it needs: `contents: read` to check out, `pull-requests: write` for the comment, `statuses: write` for the status.

## In this repository

`.github/workflows/pr-check.yml` runs the action (`uses: ./`) on pull requests that touch it, `flow-mock` or `examples/ready-set-mail`. Here the mockup changes and the app stays at one commit, so each side is built by `examples/ready-set-mail/build-ref.mjs`: that ref's mockup around Ready Set Mail at the pinned commit. `tests/pr_check_test.mjs` covers the comment, the status and the edit in place against a local stand-in for GitHub.

## What it is not

It compares two builds of a mockup, not the app's real server: see what `sides.mjs` leaves out in `flow-mock/SKILL.md`. It does not run `flow-gate`, which judges a walk against the rules and needs a walker's judgements. The gallery is an artifact of the run: download it and open `page/index.html`.

Not done yet (issue #27): a pass or fail for each flow, pictures of the differences in the comment, runs against the app's dev server, blocking a merge on a difference when a repository asks for it, and building only when the changed files touch the screens.
