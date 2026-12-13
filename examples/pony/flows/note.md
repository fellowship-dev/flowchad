# The room's note, for a reader

- **Value moment:** The note, whole (`note.reading`).

The line under the room's title in The Prancing Pony's chat page, as it works at
`aa27332c` (`loadNote` in `docs/index.html`, `web/src/rooms/note.tsx`).

```mermaid
stateDiagram-v2
    state "note.loading<br/>The note is loading" as loading
    state "note.shown<br/>A note" as shown
    state "note.reading<br/>Reading the whole note" as reading
    state "note.none<br/>No note" as none
    state "note.failed<br/>The note did not load" as failed
    [*] --> loading : open the room
    loading --> shown : the inn answers
    loading --> none : the room has none
    loading --> failed : the inn fails
    shown --> reading : The room's note
    reading --> shown : Done, Escape
    none --> loading : somebody writes a note
    failed --> loading : open the room again
    shown --> loading : somebody changes the note
```

## States

| ID | What the screen shows | Code today |
| --- | --- | --- |
| `note.loading` | Nothing yet where the note will be | `mountNote` |
| `note.shown` | The start of the note, on one line | `mountNote` |
| `note.reading` | A card with all of it, and Done | `openNote` |
| `note.none` | Nothing: this room has no note | `mountNote` |
| `note.failed` | The same nothing as without a note. Nobody is told that there is one | `loadNote` swallows the error |

## Transitions

| From | To | Caused by |
| --- | --- | --- |
| `note.loading` | `note.shown` / `note.none` / `note.failed` | server: a note / none / fails |
| `note.shown` | `note.reading` | you: tap the note |
| `note.reading` | `note.shown` | you: Done, or Escape |
| `note.none` | `note.loading` | server: somebody writes a note |
| `note.shown` | `note.loading` | server: somebody changes the note |
| `note.failed` | `note.loading` | you: open the room again |
