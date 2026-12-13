# Delete your account

- **Value moment:** The account is gone, and the app is back at its sign-in page (`delete.deleted`).

The dialog behind Delete my account, in Settings under Danger zone, as it works at
`880d9f93` (`web/src/pages/settings/DangerZone.tsx`, `DeleteAccount`). It asks the
server what goes and what stays (`GET /api/account`) when it opens.

```mermaid
stateDiagram-v2
    state "delete.closed<br/>The Settings page" as closed
    state "delete.checking<br/>Checking what goes" as checking
    state "delete.unchecked<br/>The check failed" as unchecked
    state "delete.listed<br/>The list of what will be deleted" as listed
    state "delete.left_behind<br/>And what is left behind" as leftbehind
    state "delete.typed_checking<br/>Email typed, still checking" as typedchecking
    state "delete.typed_unchecked<br/>Email typed, the check failed" as typedunchecked
    state "delete.typed<br/>Email typed, all listed" as typed
    state "delete.deleting<br/>Deleting the account" as deleting
    state "delete.refused<br/>Refused: others remain" as refused
    state "delete.failed<br/>Could not delete it" as failed
    state "delete.deleted<br/>Account deleted" as deleted
    [*] --> closed
    closed --> checking : Delete my account
    checking --> listed : the server says what goes
    checking --> leftbehind : and what stays active
    checking --> unchecked : the server fails
    checking --> typedchecking : type your email
    checking --> closed : Cancel, Close, Escape, outside
    typedchecking --> typed : the server says what goes
    typedchecking --> typedunchecked : the server fails
    typedchecking --> deleting : Delete my account. FAULT, nothing said what goes
    unchecked --> typedunchecked : type your email
    unchecked --> closed : Cancel, Close, Escape, outside
    typedunchecked --> deleting : Delete my account. FAULT, nothing said what goes
    listed --> typed : type your email
    listed --> closed : Cancel, Close, Escape, outside
    leftbehind --> typed : type your email
    leftbehind --> closed : Cancel, Close, Escape, outside
    typed --> deleting : Delete my account
    typed --> closed : Cancel, Close, Escape, outside
    deleting --> deleted : the server deletes it
    deleting --> refused : the server refuses
    deleting --> failed : the server fails
    refused --> deleting : Delete my account
    refused --> closed : Cancel, Close, Escape, outside
    failed --> deleting : Delete my account
    failed --> closed : Cancel, Close, Escape, outside
```

## States

| ID | What the screen shows | Code today |
| --- | --- | --- |
| `delete.closed` | Settings, with Delete my account at the bottom | `open` is false |
| `delete.checking` | The dialog and its general warning. Nothing says that more is coming | `preview.isPending`, not read |
| `delete.unchecked` | The same dialog. Nothing says that the check failed | `preview.isError`, not read |
| `delete.listed` | The workspaces that are deleted too, by name | `preview.data.deleted_workspaces` |
| `delete.left_behind` | And the Cloudflare connections that stay active in workspaces that go on | `preview.data.connections_left_behind` |
| `delete.typed_checking` | Delete my account can be pressed, and what goes is not listed | `matches` |
| `delete.typed_unchecked` | The same, and it never will be | `matches` |
| `delete.typed` | What goes is listed, and Delete my account can be pressed | `matches` |
| `delete.deleting` | Delete my account is busy | `del.isPending` |
| `delete.refused` | Which workspace still has other members, and what to do first | `blocking`, from a 409 `transfer_required` |
| `delete.failed` | The server's reason, in the dialog | `del.isError` |
| `delete.deleted` | The sign-in page. "Your account was deleted" goes with the reload | `window.location.reload()` |

## Transitions

| From | To | Caused by |
| --- | --- | --- |
| `delete.closed` | `delete.checking` | you: Delete my account |
| `delete.checking` | `delete.listed` / `delete.left_behind` / `delete.unchecked` | server: says what goes / and what stays active / fails |
| `delete.checking` | `delete.typed_checking` / `delete.closed` | you: type your email / Cancel |
| `delete.typed_checking` | `delete.typed` / `delete.typed_unchecked` | server: says what goes / fails |
| `delete.typed_checking` | `delete.deleting` | you: Delete my account. **Fault:** the person was not told that the list is still coming |
| `delete.unchecked` | `delete.typed_unchecked` / `delete.closed` | you: type your email / Cancel |
| `delete.typed_unchecked` | `delete.deleting` | you: Delete my account. **Fault:** the person was not told that the list did not load |
| `delete.listed` | `delete.typed` / `delete.closed` | you: type your email / Cancel |
| `delete.left_behind` | `delete.typed` / `delete.closed` | you: type your email / Cancel |
| `delete.typed` | `delete.deleting` / `delete.closed` | you: Delete my account / Cancel |
| `delete.deleting` | `delete.deleted` / `delete.refused` / `delete.failed` | server: deletes it / refuses / fails |
| `delete.refused` | `delete.deleting` / `delete.closed` | you: Delete my account / Cancel |
| `delete.failed` | `delete.deleting` / `delete.closed` | you: Delete my account / Cancel |

Not drawn: the dialog can be closed while the account is being deleted, which does not
stop it, and closing from the two states with a fault leads to `delete.closed` as well.

## Decisions

**D-1. May the account be deleted when the check of what goes failed?**

- A. No. Say that it failed, offer Try again, and keep Delete my account off until it is there.
- B. Yes, after a warning that the list is missing.

Recommend **A**. Basis: the server works out the same list again before it deletes
(`impactOf`, for `GET` and `DELETE /api/account`), so a check that keeps failing would
most likely stop the deletion too, and little is lost by waiting. The app already holds
back when it cannot be sure: "Cloudflare must be reachable for every domain of every
workspace that goes, or nothing is deleted" (`src/account/routes.ts`). Its design rules
forbid showing what is unknown as if there were nothing (`DESIGN.md`, Unknown).

**D-3. What does the dialog say when the check failed?**

- A. One line and Try again beside it: "Internal server error" when the server answers with 500 or above, the app's own words for anything else, and no Try again without permission (403).
- B. The app's large error notice, with a title, a second sentence, Try again and Talk to Max.

Decided: **A**. The dialog is about deleting, and the notice took more room than the
question. The line is the one the dialog already uses when the deletion itself fails
(`FieldError`). Talk to Max stays where it is in the rest of the app.
