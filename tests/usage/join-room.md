# Join a room

A synthetic flow for the /flow-usage tests: someone opens an invite link, picks a name and lands in the room.

```mermaid
stateDiagram-v2
    state "join.invite<br/>The invite page" as invite
    state "join.name<br/>Pick a name" as name
    state "join.room<br/>In the room" as room
    state "join.full<br/>The room is full" as full
    [*] --> invite : open the invite link
    invite --> name : Join
    invite --> full : server, the room is full
    name --> room : Enter
    full --> [*] : leave
    room --> [*]
```

**Value moment:** `join.room`, the person is in the room.

## States

| ID | What the screen shows | Code today |
| --- | --- | --- |
| `join.invite` | The room's name and a Join button | invite page |
| `join.name` | A name field and Enter | name form |
| `join.room` | The room with the person in it | room view |
| `join.full` | The room is full | full page |

## Transitions

| From | To | Caused by |
| --- | --- | --- |
| `join.invite` | `join.name` | you: Join |
| `join.invite` | `join.full` | server: the room is full |
| `join.name` | `join.room` | you: Enter |

## Matches

| State | Match |
| --- | --- |
| `join.invite` | page `/i/*` |
| `join.name` | click `Join` |
| `join.full` | page `/i/*/full` |

`join.room` has no row: the app sends `join.room.entered`.
