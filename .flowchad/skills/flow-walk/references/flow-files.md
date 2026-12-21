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
| State id | `<flow>.<state>`, first in the state's label: Mermaid ids cannot hold a dot. `<flow>` is one short word of lower case letters and digits, which need not be the file's name (`book` in `book-appointment.md`); `<state>` may also hold `_`. Never renamed once built, never reused. |
| Charts | One, or two titled Before and After (the column titles, or the headings above them). `stateDiagram-v2`. A `<<choice>>` is looked through: what leads to it leads to what follows it. Nested, parallel and forked states are refused, not guessed. |
| The end | `a --> [*]` says the flow is meant to stop there. A state with no way on and no `[*]` is a dead end, also when its only arrow comes back to itself. |
| Leaving for another flow | `a --> [*] : Sign in, account.sign_in`, with the state it goes to last, after a comma. |
| Tables | Headings start with "States" and "Transitions", plus "before" or "after" when there are two charts. With no word they belong to the proposal. |
| Caused by | Starts with who moves the flow on: `you` (or person, user, visitor, agent) or anything else, such as `server:`, another person included. Causes split by ` / ` pair with the targets. A state the person cannot leave is a wait. |
| Decision | Two options or more, a recommendation and its basis. A line `Decided: …` closes it. |
| Matches | Optional. How `/flow-usage` finds a state in analytics data; see below. |

## Matches

A state may say what it looks like in the app's analytics: one event, one page
view or one click. `/flow-usage` uses it to count people through the chart.

```markdown
## Matches

| State | Match |
| --- | --- |
| `book.times` | page `/book/*` |
| `book.details` | click `Pick this time` |
| `book.saving` | click `#book-button` |
| `book.confirmed` | event `booking_confirmed` |
```

| Kind | Matches |
|---|---|
| `event` | an event with exactly this name |
| `page` | a page view whose path fits: `*` is one path segment, `**` any number; no query string |
| `click` | an autocaptured click on an element with this text (any case), or with this id when it starts with `#` |

An app that adds its own events names them `<flow>.<state>.<verb>`, such as
`book.confirmed.viewed`. Such an event matches its state without a row. A
state with neither shows as "no event matched" in the usage snapshot. A flow
without a Matches table is still a valid flow file. `--check` fails on a row
it cannot read, a match to a state no file has, and two matches for one state.

## Reading them

```
node scripts/flowfile.mjs docs/flows                    # every flow, scored
node scripts/flowfile.mjs docs/flows --check            # exit 1 when a chart and its tables disagree
node scripts/flowfile.mjs docs/flows --flow book        # one flow, checked against the others
node scripts/flowfile.mjs docs/flows --out <folder>     # <flow>-<before|after|now>/results.json, for the gate
```

Give the whole folder: exits are checked against the states the other files
define.

It reports, for each chart, the states on the shortest path to the value
moment, the waits among them, dead ends, loops and states nothing leads to
([measures.md](measures.md)), and then every disagreement: a state drawn but
missing from its table or the reverse, the same for transitions, an exit to a
state no file has, or a row from one, a transition that does not say who causes it, a state or
decision defined twice, and a decision that lacks options, a recommendation or
a basis. A chart that is neither Before nor After is called `now`. A cell in words ("any", "back")
is not compared; a way back with such a cell makes the loops unknown. Ways in
are compared once the table has a row for one.

A missing value moment can be tried out with `--value <state id>`. It counts
the path; it does not declare the value moment, and the gate still says so.

## Walking one that is built

The page says which state it is in, on `<html>` or on any one element
that is shown (a closed dialog names nothing):
`<html data-flow-state="book.times">`. One state at a time: when a dialog that
is a state of its own opens, take the attribute off the page behind it. A step of the flow's YAML says where it
must land:

```yaml
- action: click
  selector: "#book"
  state: book.times
```

The walk waits for that state, fails when the page names another, and names
the pictures by state (`book.times-375-light.png`), so two walks or two builds
can be set side by side. Set the attribute when the state is on screen, not
when the request for it starts.

## What is built

```
node scripts/coverage.mjs docs/flows --source src                        # which states does the code name?
node scripts/coverage.mjs docs/flows --source src --walk <snapshot>      # and which of them was a walk in?
```

`--source` is the product's code, without its tests. `--walk` is a snapshot of
this build, or a folder of them. `--check` exits 1 when a line below is a gap.
It reads each flow's proposal and gives every state one answer:

| Answer | Means | Gap |
|---|---|---|
| walked | A step with this `state` passed, and the page named it, however the code writes the id | |
| in the code | The code holds the id; no walk was given | |
| not walked | The code holds the id; no walk given was in it | yes |
| not named in the code | The table does not say Not built, and the code does not hold the id. The screen may exist and not say its state | yes |
| marked not built, in the code | The code holds the id or a walk was in it: the table is out of date | yes |
| not built | The last column of its row in the states table starts with "Not built" | |
| not on a page | The same column starts with "Not on a page": an email, or text for an agent | |

It also names what it cannot place, each a gap: a state drawn without an id, and
a state no flow file has that a walk was in or the code writes straight into
`data-flow-state` (`--marker` when the attribute has another name). One chosen
in an expression, `data-flow-state={ok ? "a.b" : "c.d"}`, is not checked this
way; a walk that lands in it is.

Write ids whole and in quotes: `"join.splash"` is found, `` `join.${step}` ``
is not. A folder called `node_modules`, `vendor`, `dist`, `build` or `coverage` is
not read as code, nor is a hidden one or a link. Point `--source` at the code
alone: mockups and tests that hold the ids would count as the product. An id in a comment counts; a selector,
`[data-flow-state="join.splash"]`, does not.

An id in the code is only a name; a walk is what shows the state can
be reached.

## Judging one

1. Run `node scripts/flowfile.mjs <flow_files> --flow <id> --out
   .flowchad/snapshots/<date>-map`. It writes `<id>-before/results.json` and
   `<id>-after/results.json` there.
2. Judge every rule whose `Applies to` includes `map`, as in
   [flow-maps.md](flow-maps.md), reading the states table for what each screen
   shows. Record them in the result's `rule_results`, in the form given there.
3. Run `gate.mjs <id>-after/results.json --previous <id>-before/results.json`
   (`/flow-gate`). Compare `states_to_value` and `dead_ends`: waits and loops
   are unknown in a chart that has no transitions table.

The shortest path is the fewest states, not the most usual path. When two
charts end on different states, their numbers are not a before and after; say
so in the report.
