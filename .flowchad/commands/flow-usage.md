---
description: Put a flow file's state chart against a recorded analytics export, edge by edge
disable-model-invocation: false
---

Measure the flow specified by $ARGUMENTS against analytics using the flow-usage skill.

1. Find the flow file and check it has a Matches table or `<flow>.<state>.<verb>` events
2. Ask for an export file if none was given; point to the query in `flow-usage/references/providers.md` and never ask for the key
3. Find `usage.mjs` with the flow-usage skill's `flowchad_skill` lookup and run `node "$USAGE" <flow> --export <file>`
4. Report the worst state, the weakest edge, the undeclared moves and the states no event matched, with the export's window
