---
name: flow-diagram
description: Generate mermaid flowcharts from YAML flow definitions — visualize happy path, error paths, and decision points. Usage /flow-diagram <flow-name>
user_invocable: true
---

# Flow Diagram

Generate a mermaid flowchart from a flow definition YAML.

## Usage

```
/flow-diagram sign-up
/flow-diagram all          # diagram all flows
/flow-diagram --page       # every flow on one page: .flowchad/FLOWS.md
```

## Process

### 1. Load Flow

Read `.flowchad/flows/{name}.yml`. Parse steps.

### 2. Build Mermaid Graph

Map each step to a node. Connect sequentially. Add error/alternate paths based on `expect` and `optional` fields.

**Node shapes by action:**
- `navigate` → stadium `([Navigate to /signup])`
- `fill` / `select` → parallelogram `[/Fill #email/]`
- `click` → rectangle `[Click submit]`
- `wait` → circle `((Wait 2s))`
- `hover` / `scroll` → rectangle `[Hover .menu]`

**Edge labels:**
- Steps with `expect` get a success/failure branch
- Steps with `optional: true` get a skip path
- Steps with `bot_check: true` (or legacy `captcha: true`) get a "→ test keys / human step" edge
- Steps with `effect: write`, `send` or `pay` are labelled with the effect, so the read-only-live stopping point is visible
- The step with `first_value: true` is highlighted as the flow's first value

### 3. Generate Output

```mermaid
graph TD
    A([Navigate to /signup]) --> B[/Fill #email/]
    B --> C[/Fill #password/]
    C --> D[Click submit]
    D -->|Success| E([Dashboard])
    D -->|Error| F[Error message]
    F --> C
```

### 4. Add Timing Annotations

If the flow has been walked (snapshot exists), annotate nodes with actual timing:

```mermaid
graph TD
    A([Navigate /signup<br/>1.2s]) --> B[/Fill #email<br/>0.15s/]
    B --> C[/Fill #password<br/>0.12s/]
    C --> D[Click submit<br/>2.8s ⚠️]
    D -->|pass| E([Dashboard])
    D -->|fail| F[Error]
```

### 5. Color Coding (from walk results)

If walk results exist, color nodes by status:
- Pass → default (no style)
- Fail → `style N fill:#f96,stroke:#c33`
- Slow → `style N fill:#ff9,stroke:#cc6`
- Skipped → `style N fill:#ddd,stroke:#999`

### 6. Present Output

Print the mermaid source in a fenced code block. The user can:
- Paste into any mermaid renderer (GitHub, Obsidian, mermaid.live)
- Use `mmdc` CLI to render to PNG/SVG if installed

If multiple flows requested (`all`), generate one diagram per flow with a heading.

## Every Flow on One Page

`/flow-diagram --page` writes `.flowchad/FLOWS.md`: an index of the flows in `.flowchad/flows/` that have a chart (kind, value moment, path to value), then each of them with its chart, copied from its file, then one short list of the step lists that have none. GitHub draws the charts, so the page is the link to share. It is a script: no browser, no model call, and the app does not need to run.

```bash
flowchad_skill() { for d in "${CLAUDE_SKILL_DIR}/.." .flowchad/skills .claude/skills .agents/skills "$HOME/.claude/skills" "$HOME/.agents/skills" $(ls -dt "$HOME"/.claude/plugins/cache/*/flowchad/*/.flowchad/skills 2>/dev/null); do for f in "$@"; do [ -f "$d/$f" ] && { echo "$(cd "$(dirname "$d/$f")" && pwd)/${f##*/}"; return 0; }; done; done; return 1; }
PAGE=$(flowchad_skill flow-diagram/scripts/flows-page.mjs)
[ -n "$PAGE" ] || { echo "flows-page.mjs not found: install the flow-diagram and flow-walk skills"; exit 1; }
node "$PAGE"            # [<flows folder>] [--out <page.md>] [--force]
node "$PAGE" --check    # writes nothing; exit 1 when the page is missing or out of date
```

- It reads state-chart flow files (`*.md`), flow maps (`*.map.md`) and YAML step flows (`*.yml`). A YAML flow has no chart: it is one line in the list at the end of the page (its name, linked to its file), under the `--save-map` command below that draws one. A check that is not a user flow can stay there. Once `{id}.map.md` or `{id}.md` is drawn, `{id}.yml` is the same flow and is not listed again.
- In a flow map that marks its value moment (`:::value`), the page adds one `classDef value` line to the chart it prints, so that step has a thick green border; a map that styles the class itself is left alone, and the flow file is never changed. State charts are printed as they are.
- A map has one value moment. When more than one node is marked, the index row and the flow's line say how many and which one the path was measured to.
- It reads one folder, `.flowchad/flows` unless another is given, and the page says which. It does not read `flow_files` from `config.yml`: when the flow files live there, give that folder.
- It will not write over a file it did not make (its pages start with a marker line) unless `--force`.
- A file it cannot read is on the page with the reason, and the exit is 1: fix the file, do not delete the row.
- Run it again after any change to a flow file, and commit the page with the flow. `node "$PAGE" --check` in the app's CI fails a pull request that forgot.

## Save as a Flow Map

`/flow-diagram <name> --save-map` writes the diagram to `.flowchad/flows/{name}.map.md` in the flow-map conventions (`flow-walk/references/flow-maps.md`): screens as `[ ]`, the person's questions as `{ }`, waits as `(( ))`, entry and exit as `([ ])`, the `first_value` step marked `:::value`, and the flow's `value_moment` on the `**Value moment:**` line. Use it to redraw a built flow before shortening it, then judge the new map with `/flow-walk {name} --map`.

## Multi-Flow Overview

When `all` is specified, also generate an overview diagram showing how flows connect:

```mermaid
graph LR
    SignUp --> Login
    Login --> Dashboard
    Dashboard --> Settings
    Dashboard --> Checkout
    Checkout --> Confirmation
```

Derive connections from shared URLs/pages across flows (e.g., sign-up ends at /dashboard, login ends at /dashboard → they converge).
