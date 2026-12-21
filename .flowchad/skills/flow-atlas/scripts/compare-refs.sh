#!/usr/bin/env bash
# compare-refs.sh — an atlas of an app's mockup at any git refs, side by side, in one file:
# each ref built by the app's own mockup build, every state of its flow files taken on two
# phones, the page written and read at 375 and 1440 pixels. The one command for a pull
# request's workflow, a hook, or an agent asked for "main beside my branch". Given one ref,
# it is that ref's gallery: every state of one build, as a push to main publishes it.
#
#   PLAYWRIGHT_DIR=<dir> bash compare-refs.sh --app <git checkout> --mock <folder> [--build <file>] --out <folder> <ref>...
#
# <folder> of --mock is the app's own (flow-mock/references/setup.md, "In the app's
# repository"): build.mjs, flows/, and atlas/ with plan.mjs and screens.json. A ref is
# [<name>=]<branch, tag or commit>; give one, or two or more to compare. The flow files are
# held to the last.
# --build is the build each ref is made with (default <mock>/build.mjs), run as
# `node <build> --app <worktree of the ref> --out <folder>`.
# Writes <out>/built/refs.json, <out>/shots, <out>/atlas.html and <out>/check.
# Exit: 0 all done and true; 1 the page was written with something missing or wrong (it
# says what); 2 bad input or no page.
set -u

here="$(cd "$(dirname "$0")" && pwd)"
skills="$(cd "$here/../.." && pwd)"
app="" mock="" out="" build=""
refs=()
while [ $# -gt 0 ]; do
  case "$1" in
    --app) app="${2:-}"; shift 2 ;;
    --mock) mock="${2:-}"; shift 2 ;;
    --out) out="${2:-}"; shift 2 ;;
    --build) build="${2:-}"; shift 2 ;;
    --*) echo "compare-refs: unknown option $1" >&2; exit 2 ;;
    *) refs+=("--ref" "$1"); shift ;;
  esac
done
if [ -z "$app" ] || [ -z "$mock" ] || [ -z "$out" ] || [ "${#refs[@]}" -lt 2 ]; then
  echo "usage: compare-refs.sh --app <git checkout> --mock <folder> --out <folder> <ref>..." >&2
  exit 2
fi
build="${build:-$mock/build.mjs}"
for need in "$build" "$mock/flows" "$mock/atlas/plan.mjs" "$mock/atlas/screens.json"; do
  [ -e "$need" ] || { echo "compare-refs: $need is not there (flow-mock/references/setup.md)" >&2; exit 2; }
done

status=0
node "$skills/flow-walk/scripts/flowfile.mjs" "$mock/flows" --check || exit 2
node "$skills/flow-mock/scripts/refs.mjs" --app "$app" --build "$build" --out "$out/built" "${refs[@]}"
case $? in 0) ;; 1) status=1 ;; *) exit 2 ;; esac
node "$skills/flow-atlas/scripts/photograph-mockups.mjs" --refs "$out/built/refs.json" --screens "$mock/atlas/screens.json" --out "$out/shots"
case $? in 0) ;; 1) status=1 ;; *) exit 2 ;; esac
node "$skills/flow-atlas/scripts/mockup-atlas.mjs" --flows "$mock/flows" --plan "$mock/atlas/plan.mjs" --shots "$out/shots" --out "$out/atlas.html"
case $? in 0) ;; 1) status=1 ;; *) exit 2 ;; esac
node "$skills/flow-atlas/scripts/check-atlas.mjs" --file "$out/atlas.html" --out "$out/check" || status=1
echo "compare-refs: $out/atlas.html"
exit "$status"
