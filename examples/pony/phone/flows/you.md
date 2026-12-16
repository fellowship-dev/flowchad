# You, on a phone

Everything about you on this inn and this phone, on one page, as the settings
decision has it (D-77: the avatar menu, then one grouped page): your name and
status, your key, notifications on this phone, voice notes written out (off by
default, D-60), the room's own settings, inviting someone, leaving and logging out.
Today these are rows at the foot of the room list; on a phone every one of them is
here, with the page's own words and glyphs, and each row presses the page's own
button, so what it opens is today's.

- **Value moment:** Your key, ready to save (`you.key`).

```mermaid
stateDiagram-v2
    state "you.page<br/>You: name, key, this phone, this inn" as page
    state "you.transcribe_on<br/>Voice notes written out" as transcribe
    state "you.key<br/>Save your key" as key
    state "you.logout<br/>Log out on this device?" as logout
    [*] --> page : You in the bar
    page --> transcribe : Write out voice notes
    transcribe --> page : Write out voice notes
    page --> key : Save your key
    key --> page : Done
    page --> logout : Log out on this device
    logout --> page : Cancel
    logout --> [*] : Log out, door.invitation
```

## States

| ID | What the screen shows | Code today |
| --- | --- | --- |
| `you.page` | Your name; Name and status, Save your key; notifications, Write out voice notes, off; the room's own rows (Room note, Archive, Close, as the page offers them); who may message you, Invite someone, the inn's logo, Leave this inn, Log out on this device | **Not built**: the rows are under the room list |
| `you.transcribe_on` | The switch on, and that it is experimental | **Not built** |
| `you.key` | The inn's address and your key, Copy key, Done | `keyBtn` in `docs/index.html` |
| `you.logout` | What logging out forgets, Log out, Cancel | `logoutBtn` in `docs/index.html` |

## Transitions

| From | To | Caused by |
| --- | --- | --- |
| `you.page` | `you.transcribe_on` | you: Write out voice notes |
| `you.transcribe_on` | `you.page` | you: Write out voice notes |
| `you.page` | `you.key` | you: Save your key |
| `you.key` | `you.page` | you: Done |
| `you.page` | `you.logout` | you: Log out on this device |
| `you.logout` | `you.page` | you: Cancel |
| `you.logout` | `door.invitation` | you: Log out |
