# Invite a member

- **Value moment:** The invite link is on the clipboard, ready to send (`invite.copied`).

The form at the top of Members, as it works at `880d9f93`
(`web/src/pages/members/MembersPage.tsx`, `InviteSection`). The invite is not emailed: the
person passes the link on, and it is shown only this once.

```mermaid
stateDiagram-v2
    state "invite.ready<br/>The Members page" as ready
    state "invite.creating<br/>Creating the link" as creating
    state "invite.failed<br/>Could not create it" as failed
    state "invite.link<br/>The link is there" as link
    state "invite.copied<br/>Link copied" as copied
    state "invite.not_copied<br/>The browser refused to copy" as notcopied
    [*] --> ready
    ready --> creating : type an email, Create invite link
    creating --> link : the server creates it
    creating --> failed : the server fails or refuses
    failed --> creating : Create invite link
    link --> copied : Copy, the browser copies
    link --> notcopied : Copy, the browser refuses. FAULT, it says copied
    copied --> link : 5 seconds, Dismiss
    notcopied --> link : 5 seconds, Dismiss
    link --> creating : type an email, Create invite link
```

## States

| ID | What the screen shows | Code today |
| --- | --- | --- |
| `invite.ready` | The form, and who is a member | `link` is null |
| `invite.creating` | Create invite link is busy | `invite.isPending` |
| `invite.failed` | The reason, under the form | `invite.isError` |
| `invite.link` | The link, with Copy, and the invite under Pending invites | `link` |
| `invite.copied` | "Invite link copied" | `toast` |
| `invite.not_copied` | "Invite link copied" too, with nothing on the clipboard | `.catch(() => {})`, then the same `toast` |

## Transitions

| From | To | Caused by |
| --- | --- | --- |
| `invite.ready` | `invite.creating` | you: type an email, Create invite link |
| `invite.creating` | `invite.link` / `invite.failed` | server: creates it / fails or refuses |
| `invite.failed` | `invite.creating` | you: Create invite link |
| `invite.link` | `invite.copied` | you: Copy, and the browser copies |
| `invite.link` | `invite.not_copied` | you: Copy, and the browser refuses. **Fault:** it says that the link was copied |
| `invite.copied` | `invite.link` | time: 5 seconds, or you: Dismiss |
| `invite.not_copied` | `invite.link` | time: 5 seconds, or you: Dismiss |
| `invite.link` | `invite.creating` | you: type an email, Create invite link |

Not drawn: a new link can be asked for while the message is still there, and a pending
invite can be revoked.

## Decisions

**D-2. What does Copy say when the browser refuses?**

- A. "Could not copy. Select the link and copy it by hand.", under the link, and it stays there.
- B. The same in a passing message, as the app's other copy buttons do.
- C. Nothing.

Recommend **A**. Basis: the app's other copy buttons say this when the browser refuses
(`CopyField`, `CopyValue`, `CopyAddress`), but in a message at the bottom of the screen,
which on a phone covers the link it speaks of. The form above already says what went
wrong in place (`FieldError`), so this does too. The link
is shown only once, so a person who believes today's message pastes something else and
has to make a new one.
