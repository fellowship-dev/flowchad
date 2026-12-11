# Sides: the input of compare.mjs

A side is one folder: the pictures of one build, or of a drawing, and a
`side.json` that says which state each picture shows.

```json
{
  "name": "main",
  "commit": "a1b2c3d",
  "kind": "build",
  "states": [
    { "id": "signup.form",
      "shots": { "phone": "signup.form-phone.png", "desktop": "signup.form-desktop.png" },
      "notes": {} },
    { "id": "signup.code",
      "shots": {},
      "notes": { "phone": "No screen: the browser's own box asks for the code." } }
  ]
}
```

- `name` is what the reader sees above the pictures. A branch name is fine.
  `commit` stands beside it.
- `kind` is `build` or `drawing`. Pixels of a drawing are never compared with
  a build's: the page shows the two in the order of the flow and leaves the
  judgement to the reader.
- `id` is the state id of the flow file (`flow-walk/references/flow-files.md`).
  The same id on two sides is the same state, whatever either screen looks like.
- `shots` holds one PNG per size, in the folder itself. Use the same size
  names, viewports and scale on every side.
- `notes` holds one sentence per size. Without a picture it stands in its
  place, so a state a build does not have says why. A state with
  no picture on either side is shown as having none, never as the same. Never leave a state out:
  an absent state and one nobody looked at would read the same. With
  `--flow-file`, a state of the chart that no side lists is shown as having no
  picture, and a chart with a state id it cannot read, or the same id twice, is
  refused. With a Before and an After chart, the After one is read: a state only in
  Before is shown when a side lists it.

## Taking pictures that can be compared

Any difference in colour counts as a change, however small, so a difference
should come from the product. Before photographing two builds:

1. Give each its own fresh server with the same made-up data, at the same
   address and port, one after the other. An address on screen would differ
   otherwise.
2. Hold still what moves: fix the clock and the date format, turn off
   animations and transitions, hide the text cursor.
3. Photograph the same part of the screen on both: the window, or the whole page.
   Pictures of different sizes count as changed, without marking where.
4. Drive both with the same script, taken from one branch, and find elements
   by ids both builds have.
5. Reach waiting states by holding the server's answer, and refusals by
   making them real: spend the invitation, take the name.
6. Check the setup by comparing a build with itself. Every state must come
   out the same; whatever does not is noise to remove first.
