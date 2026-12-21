# The Prancing Pony's mockup has moved

It lives with the page it is made of, in
[fellowship-dev/prancing-pony](https://github.com/fellowship-dev/prancing-pony):
`.flowchad/mock/` (the build, the made-up inn, the flow files and the atlas) and
`.github/workflows/flowchad.yml`, which puts any refs of the page side by side.
Its history up to the move is in this repository's log.

Its gallery on every push to main is published by that repository, not this one. Its
mockup is pinned to a flowchad commit from before the mount contract (`mock.gallery` in
`entry.js`), which today's action cannot photograph. To publish it, that repository
pins a flowchad commit with the gallery on push, calls `mock.gallery` in `entry.js`, and
runs the action from `flowchad.yml` with `push: branches: [main]` and `statuses: write`
(`docs/pr-check.md`).

`readme-picture.mjs` is the one thing kept here: `.github/workflows/readme-picture.yml`
builds the Pony's mockup at two commits, with the flowchad commit the Pony pins, and
this puts one state of both side by side for the README's first screen
(`docs/images/pony-before-after.png`, a copy of the run's `readme-picture` artifact).
