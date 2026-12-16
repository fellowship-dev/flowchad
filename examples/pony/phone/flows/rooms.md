# Rooms on a phone

Below 760 pixels the page becomes one screen at a time with a bar at the foot:
Rooms, Agents, You. Rooms is the list of rooms, as the side list is today; a
room is the log and the composer as they are, with a back arrow in place of the
menu. Today the same page opens straight into the last room and the list slides
in from the left, with every setting under it.

- **Value moment:** A room open, replying to a line (`rooms.replying`).

```mermaid
stateDiagram-v2
    state "rooms.list<br/>Rooms, and once: hear when someone mentions you" as list
    state "rooms.list_quiet<br/>Rooms" as quiet
    state "rooms.room<br/>A room: its lines and the composer" as room
    state "rooms.replying<br/>Replying to a line" as replying
    [*] --> list : open the app with a key
    list --> quiet : Turn on, or Not now
    list --> room : tap a room
    quiet --> room : tap a room
    room --> list : Back, notifications not answered yet
    room --> quiet : Back
    room --> replying : Reply to this line
    replying --> room : Stop replying, or Send
    list --> [*] : Agents, agents.offer
    quiet --> [*] : You, you.page
```

## States

| ID | What the screen shows | Code today |
| --- | --- | --- |
| `rooms.list` | The inn's name, a card to turn on notifications for mentions (Turn on, Not now), the rooms and direct messages, the bar | **Not built**: the list is a drawer today |
| `rooms.list_quiet` | The same list without the card | **Not built** |
| `rooms.room` | The room's title with a back arrow, its lines, the composer; no bar | `docs/index.html`, `web/src/lines` |
| `rooms.replying` | The line replied to above the composer | `replyTo` in `docs/index.html` |

## Transitions

| From | To | Caused by |
| --- | --- | --- |
| `rooms.list` | `rooms.list_quiet` | you: Turn on, or Not now |
| `rooms.list` / `rooms.list_quiet` | `rooms.room` | you: tap a room |
| `rooms.room` | `rooms.list` / `rooms.list_quiet` | you: Back |
| `rooms.room` | `rooms.replying` | you: Reply to this line |
| `rooms.replying` | `rooms.room` | you: Stop replying, or Send |
| `rooms.list` | `agents.offer` | you: Agents |
| `rooms.list_quiet` | `you.page` | you: You |

## Decisions

**FL-61. Which sections the bar holds.**

The bar at the foot is the phone's way between sections. Agents can be a section
of its own or a row under You.

- A. Rooms, Agents and You.
- B. Rooms and You, with Agents as a row under You.

Recommend **A**. Basis: our own decision that bringing your own agent is the
product's promise (D-26), and a principle from a phone chat app for people and
agents (Filament, on Android) that keeps agents in a section of its bar; test: in a first-time walk, taps from opening the app to the line for your agent
(A: two, B: three).

**FL-62. The bar inside a room.**

In a room the composer and the keyboard take the foot of the screen.

- A. Hidden in a room: the back arrow returns to the list.
- B. Shown on every screen, also in a room.

Recommend **A**. Basis: a principle from the same phone chat app (Filament), which
hides its bar in a conversation, and on a 360 × 640 phone the bar would take a row
of the lines; test: lines in sight in
`rooms.room` at 360 × 640, A against B.

**FL-63. What the app opens on.**

Today the page opens straight into the last room you were in.

- A. The list of rooms.
- B. The last room you were in, as today.

Recommend **A**. Basis: a hypothesis: on a phone, a person returning from a
notification lands in its room anyway, and one who opens the app chooses where to
go; test: in a walk with two rooms unread, taps to the second one.

**FL-64. Where the app asks to notify you.**

A phone's browser asks once, and a refusal is hard to undo, so the page explains
before it asks.

- A. A card at the top of the room list until it is answered, and a row under You.
- B. Only the row under You: the room list never shows the card.

Recommend **A**. Basis: a named principle, to ask for a permission in context and
with its reason before the system's own prompt (Apple's Human Interface Guidelines
and Android's permission guidance both say so); test: share of first sessions that
turn notifications on.
