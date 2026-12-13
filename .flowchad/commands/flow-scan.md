---
description: Read a web app's source and list the faults in how its screens handle state, worst first
disable-model-invocation: false
---

Scan the repository specified by $ARGUMENTS (this one if none is given) using the flow-scan skill.

1. Run `node .flowchad/skills/flow-scan/scripts/scan.mjs <repo>`, with `--html <file>` if the user wants a page
2. If it says the app was not understood, report that and stop; if it found no fault but could not judge everything (exit 4), say that, never "no faults"
3. Open the source of the first ten findings and say which hold
4. Report the confirmed faults worst first, each with file:line and the smallest fix, then what the scan could not tell
