# Flow files

One Markdown file per flow: what the flow is for, a state chart of how it
works today and how it is proposed, a table of states, a table of
transitions, and the decisions still open. GitHub draws the charts, people
argue over the file in a pull request, and FlowChad scores it before anything
is built.

Use one when the screen changes for reasons other than a tap: an answer from
a server, a link that expired, a key already held. For a straight sequence of
screens, a [flow map](flow-maps.md) is shorter.

## Where they live

Any folder, named once in `.flowchad/config.yml` as `flow_files: docs/flows`.
The file name is the flow's id. Files in the folder with no state chart (a
README) are skipped.

## The format

````markdown
# Book a first appointment

- **Value moment:** The confirmed time, on screen (`book.confirmed`; today `today.confirmed`).

<table>
<tr><th>Before: today</th><th>After: proposed</th></tr>
<tr><td>

```mermaid
stateDiagram-v2
    state "today.account<br/>make an account first" as account
    …
```

</td><td>

```mermaid
stateDiagram-v2
    state "book.times<br/>free times" as times
    state "book.saving<br/>Booking…" as saving
    [*] --> times : open the link
    …
    times --> [*] : Sign in, account.sign_in
```

</td></tr>
</table>

## States after

| ID | What the screen shows | Code today |
| --- | --- | --- |
| `book.times` | Free times, this week first | **Not built** |

## Transitions after

| From | To | Caused by |
| --- | --- | --- |
| `book.times` | `book.details` / `account.sign_in` | you: pick a time / Sign in |
| `book.saving` | `book.confirmed` | server: saved |

## Decisions

**D-1. Account before or after booking.**

- A. After, offered on the confirmation.
- B. Before (today).

Recommend **A**. Basis: our own walk of the sign-up.

Decided: A, the owner, 2026-12-01.
````

| Part | Rule |
|---|---|
| Value moment | One sentence, then the state that shows it, in backticks. Name one for each chart. Without it the gate fails `PATH-01`. |
| State id | `<flow>.<state>`, first in the state's label: Mermaid ids cannot hold a dot. Never renamed once built, never reused. |
| Charts | One, or two titled Before and After (the column titles, or the headings above them). `stateDiagram-v2`; nested and parallel states are refused, not guessed. |
| The end | `a --> [*]` says the flow is meant to stop there. A state with no way on and no `[*]` is a dead end. |
| Leaving for another flow | `a --> [*] : Sign in, account.sign_in`, naming the state it goes to. |
| Tables | Headings start with "States" and "Transitions", plus "before" or "after" when there are two charts. With no word they belong to the proposal. |
| Caused by | Starts with who moves the flow on: `you` (or person, user, visitor, agent) or anything else, such as `server:`. A state only the product can leave is a wait. |
| Decision | Two options or more, a recommendation and its basis. A line `Decided: …` closes it. |

## Reading them

```
node scripts/flowfile.mjs docs/flows                    # every flow, scored
node scripts/flowfile.mjs docs/flows --check            # exit 1 when a chart and its tables disagree
node scripts/flowfile.mjs docs/flows --out <folder>     # results.json per chart, for the gate
```

Give the whole folder: exits are checked against the states the other files
define.

It reports, for each chart, the states on the shortest path to the value
moment, the waits among them, dead ends, loops and states nothing leads to
([measures.md](measures.md)), and then every disagreement: a state drawn but
missing from its table or the reverse, the same for transitions, an exit to a
state no file has, a state or decision defined twice, and a decision that
lacks options, a recommendation or a basis. A cell in words ("any", "back")
is not compared.

A missing value moment can be tried out with `--value <state id>`. It counts
the path; it does not declare the value moment, and the gate still says so.

## Judging one

1. Run the script with `--out .flowchad/snapshots/<date>-<id>-map`.
2. Judge every rule whose `Applies to` includes `map`, as in
   [flow-maps.md](flow-maps.md), reading the states table for what each screen
   shows. Record them in the result's `rule_results`.
3. Run `/flow-gate` on the After result, with the Before result as
   `--previous`. Compare `states_to_value` and `dead_ends`: waits and loops
   are unknown in a chart that has no transitions table.

The shortest path is the fewest states, not the most usual path. When two
charts end on different states, their numbers are not a before and after; say
so in the report.
