# Coming in on a phone

A person opens the inn's address on a phone for the first time, from an invitation
link or with a key they saved. The page has no account and no password: an
invitation gives a key, and a saved key opens the inn again
([login-with-key](https://github.com/fellowship-dev/prancing-pony/blob/burr/artifacts/docs/flows/login-with-key.md),
[first-visit-invitation](https://github.com/fellowship-dev/prancing-pony/blob/burr/artifacts/docs/flows/first-visit-invitation.md)).
The phone version keeps today's door as it is; what follows it changes.

- **Value moment:** The key goes in and the inn opens (`door.key`).

```mermaid
stateDiagram-v2
    state "door.invitation<br/>Paste your invitation link" as invitation
    state "door.key<br/>The inn's address and your key" as key
    [*] --> invitation : open the address with no key kept
    invitation --> key : Use a key instead
    key --> invitation : Use an invitation link instead
    invitation --> [*] : Enter, rooms.list
    key --> [*] : Enter, rooms.list
```

## States

| ID | What the screen shows | Code today |
| --- | --- | --- |
| `door.invitation` | The name, one line on what the inn is, a field for the invitation link, Enter | `web/src/splash/gate.tsx` |
| `door.key` | Fields for the inn's address and the key, Enter | `web/src/splash/gate.tsx` |

## Transitions

| From | To | Caused by |
| --- | --- | --- |
| `door.invitation` | `door.key` | you: Use a key instead |
| `door.key` | `door.invitation` | you: Use an invitation link instead |
| `door.invitation` | `rooms.list` | you: Enter, with a link the inn takes |
| `door.key` | `rooms.list` | you: Enter, with a key the inn knows |
