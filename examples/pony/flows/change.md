# Changing the note, for a moderator

- **Value moment:** The new note, in front of everyone (`change.saved`).

Room note is the button a moderator has in the room list, at `aa27332c`
(`openNote` and `loadNote` in `docs/index.html`; the inn's side is `setRoomNote`
in `src/chat/rooms.ts` and `setNote` in `src/room.ts`). Until the inn has answered,
and after it failed, the page goes by the moderator's tag and offers the button.

```mermaid
stateDiagram-v2
    state "change.loading<br/>The note is loading" as loading
    state "change.shown<br/>A note" as shown
    state "change.none<br/>No note" as none
    state "change.failed<br/>The note did not load" as failed
    state "change.sheet_failed<br/>Room note, after it did not load" as sheet_failed
    state "change.wiped<br/>Room note, then Save, after it did not load" as wiped
    state "change.sheet_loading<br/>Room note, before it has loaded" as sheet_loading
    state "change.editing<br/>Changing the note" as editing
    state "change.writing<br/>Writing the first note" as writing
    state "change.saving<br/>Saving" as saving
    state "change.save_failed<br/>The note was not saved" as save_failed
    state "change.saved<br/>Saved" as saved
    [*] --> loading : open the room
    loading --> shown : the inn answers
    loading --> none : the room has none
    loading --> failed : the inn fails
    loading --> sheet_loading : Room note
    shown --> editing : Room note
    none --> writing : Room note
    failed --> sheet_failed : Room note
    sheet_failed --> wiped : Save
    sheet_loading --> wiped : Save
    sheet_failed --> failed : Cancel
    editing --> saving : Save
    writing --> saving : Save
    editing --> shown : Cancel
    writing --> none : Cancel
    saving --> saved : the inn answers
    saving --> save_failed : the inn fails
    save_failed --> saving : Save
    save_failed --> shown : Cancel
    saved --> editing : Room note
    wiped --> writing : Room note
```

## States

| ID | What the screen shows | Code today |
| --- | --- | --- |
| `change.loading` | No note yet. Room note is offered already | `innLets(null, moderates())` |
| `change.shown` | The start of the note, on one line | `mountNote` |
| `change.none` | Nothing: this room has no note | `mountNote` |
| `change.failed` | The same nothing as without a note, with Room note beside it | `loadNote` swallows the error |
| `change.sheet_failed` | An empty field and Save, as if the room had no note | `openNote` |
| `change.wiped` | Save sent the empty field: the note is gone for everyone, and a line says that this moderator cleared it | `setNote` with an empty note |
| `change.sheet_loading` | The same empty field, while the note is on its way. It does not come into the field later | `openNote` |
| `change.editing` | Who wrote the note, the note in the field, Cancel and Save | `openNote` |
| `change.writing` | An empty field, which is right here | `openNote` |
| `change.saving` | Save is off and says “Saving…” | `sheet` |
| `change.save_failed` | What went wrong, under the field. What was typed stays | `sheet` |
| `change.saved` | The new note under the title, and a line that says it | `setNote` |

## Transitions

| From | To | Caused by |
| --- | --- | --- |
| `change.loading` | `change.shown` / `change.none` / `change.failed` | server: a note / none / fails |
| `change.loading` | `change.sheet_loading` | you: Room note |
| `change.shown` | `change.editing` | you: Room note |
| `change.none` | `change.writing` | you: Room note |
| `change.failed` | `change.sheet_failed` | you: Room note |
| `change.sheet_failed` | `change.wiped` / `change.failed` | you: Save / Cancel |
| `change.sheet_loading` | `change.wiped` | you: Save |
| `change.editing` | `change.saving` / `change.shown` | you: Save / Cancel |
| `change.writing` | `change.saving` / `change.none` | you: Save / Cancel |
| `change.saving` | `change.saved` / `change.save_failed` | server: answers / fails |
| `change.save_failed` | `change.saving` / `change.shown` | you: Save / Cancel |
| `change.saved` | `change.editing` | you: Room note |
| `change.wiped` | `change.writing` | you: Room note |
