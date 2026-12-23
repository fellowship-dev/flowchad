---
description: Read a web app's source and list the faults in how its screens handle state, worst first
disable-model-invocation: false
---

Scan the repository specified by $ARGUMENTS (this one if none is given) using the flow-scan skill.

1. Find `scan.mjs` with the flow-scan skill's `flowchad_skill` lookup and run `node "$SCAN" <repo>`, with `--html <file>` if the user wants a page
2. If it says the app was not understood, report that and stop; if it found none, repeat its headline as it stands and say what it did not follow, never "no faults"; exit 4 means only a part was scanned
3. Open the source of the first ten findings and say which hold
4. Report the confirmed faults worst first, each with file:line and the smallest fix, then what the scan could not tell
