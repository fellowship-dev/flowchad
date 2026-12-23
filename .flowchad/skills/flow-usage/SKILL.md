---
name: flow-usage
description: Puts a flow file's state chart against what people did, from a recorded PostHog or Mixpanel export — conversion on each edge, the state where most people stop, and the moves people made that the chart does not have. Counts only, Flowchad's own walks left out, no call to the provider. Usage /flow-usage <flow> --export <file>
user_invocable: true
---

# Flow Usage

A flow file says how people should move through a flow. The app's analytics
say how they did. This skill puts the two side by side.

## Usage

```
/flow-usage join --export ~/exports/join-december.json
```

```bash
flowchad_skill() { for d in "${CLAUDE_SKILL_DIR}/.." .flowchad/skills .claude/skills .agents/skills "$HOME/.claude/skills" "$HOME/.agents/skills" $(ls -dt "$HOME"/.claude/plugins/cache/*/flowchad/*/.flowchad/skills 2>/dev/null); do for f in "$@"; do [ -f "$d/$f" ] && { echo "$(cd "$(dirname "$d/$f")" && pwd)/${f##*/}"; return 0; }; done; done; return 1; }
USAGE=$(flowchad_skill flow-usage/scripts/usage.mjs)
node "$USAGE" <flow> --export <file> [--provider posthog|mixpanel] [--flows <folder>] [--chart before|after|now] [--out .flowchad/usage] [--json]
```

| Exit | Means |
|------|-------|
| 0 | Snapshot written |
| 2 | Bad input: no provider, no flow file, an export it cannot read, or personal data that would have reached the snapshot |

`<flow>` is the flow file's name without `.md`, in `flow_files` from
`.flowchad/config.yml` or `--flows`. The provider is `analytics.provider` in
that config, or `--provider`. The chart is the proposal (After, or the only
one) unless `--chart` says otherwise.

## Steps

1. Check the flow file has matches: a `## Matches` table, or events the app
   sends as `<flow>.<state>.<verb>` (`flow-walk/references/flow-files.md`,
   "Matches"). Without either, nothing is counted.
2. Get an export. The user or the app's owner runs the query in
   `references/providers.md` with their own key, or hands you a file they
   already have. Never ask for the key, never put it in config or a command
   you show, and never create anything in the provider.
3. Keep the export out of the repository: it holds personal data.
4. Run the script. It writes `<out>/<date>-<flow>.json` and `.md`.
5. Report from the snapshot: the worst state and its stop rate, the edge with
   the lowest conversion, each undeclared move with its count, the states no
   event matched, and the window the export covers. Say how many walks were
   left out.

## What it counts

- A person is one id in the export. Their events, in time order, become the
  states they reached, repeats folded.
- **Conversion on an edge:** the people who moved from A to B, over the people
  who reached A. Ways in count from everyone in the flow.
- **Worst state:** the state where most people stopped, leaving out states the
  chart ends at and the value moment. Ties go to the higher stop rate.
- **Undeclared moves:** A then B for a pair the chart has no arrow for. Either
  the chart is wrong or the app lets people skip.
- **Frustration:** rage clicks, dead clicks and errors, counted against the
  state the person was in.
- A person with any event from a Flowchad walk is left out. Walks mark their
  user agent with `flowchad-walk` (`flow-walk/scripts/browser.mjs`).

## What the snapshot holds

Counts, rates, state ids, the export's first and last day and the chart again
with conversion on each edge. Never a person id, email, IP address, path or
property value. The script refuses to write when a person id from the export,
an email or an IP address is in either file, and exits 2.
