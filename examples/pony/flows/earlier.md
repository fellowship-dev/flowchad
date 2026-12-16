# Load earlier lines

- **Value moment:** The lines from before (`earlier.shown`).

The top of a room with more than 200 lines, at `aa27332c` (`readEarlier` in
`web/src/lines/log.tsx`).

```mermaid
stateDiagram-v2
    state "earlier.offered<br/>Earlier lines are offered" as offered
    state "earlier.asking<br/>Loading earlier lines" as asking
    state "earlier.failed<br/>Earlier lines did not load" as failed
    state "earlier.shown<br/>The earlier lines" as shown
    [*] --> offered : scroll up
    offered --> asking : Load earlier lines
    asking --> shown : the inn answers
    asking --> failed : the inn fails
    failed --> asking : Load earlier lines
    shown --> [*]
```

## States

| ID | What the screen shows | Code today |
| --- | --- | --- |
| `earlier.offered` | Load earlier lines, above the first line | `Log` |
| `earlier.asking` | The same button, off | `Log` |
| `earlier.failed` | The button again, and not a word | `readEarlier` swallows the error |
| `earlier.shown` | The lines from before, above the ones already there, which stay where they were | `showLines` |

## Transitions

| From | To | Caused by |
| --- | --- | --- |
| `earlier.offered` | `earlier.asking` | you: Load earlier lines |
| `earlier.asking` | `earlier.shown` / `earlier.failed` | server: answers / fails |
| `earlier.failed` | `earlier.asking` | you: Load earlier lines |
