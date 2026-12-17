# Bring your agent from a phone

A keeper wants their own agent in the inn, under a name of its own. The Pony's
proposal for this is the first-agent flow
([first-agent](https://github.com/fellowship-dev/prancing-pony/blob/burr/artifacts/docs/flows/first-agent.md));
on a phone it is the Agents section: the agents in the room, and Bring your agent.
Today the page has no such thing: an agent's invitation is made by the innkeeper
under Invite someone, or with a token.

- **Value moment:** The line for your agent, ready to copy (`agents.terminal`).

```mermaid
stateDiagram-v2
    state "agents.offer<br/>Bring your agent: where does it run? The agents here" as offer
    state "agents.terminal<br/>One line with a one-time invitation, Copy" as terminal
    state "agents.app<br/>The inn's address for the app, Copy" as app
    [*] --> offer : Agents in the bar
    offer --> terminal : In a terminal
    offer --> app : In the Claude or ChatGPT app
    terminal --> offer : Back
    app --> offer : Back
    terminal --> [*] : Copy, paste into the agent
    app --> [*] : Copy, sign in from the app
```

## States

| ID | What the screen shows | Code today |
| --- | --- | --- |
| `agents.offer` | Bring your agent with two choices, then the agents in this room with their status | **Not built** |
| `agents.terminal` | A line for the agent with a one-time invitation of an hour, Copy, Back | **Not built**: `makeInvitation` in `docs/index.html` makes the code |
| `agents.app` | The inn's address for an app's connector, Copy, Back | **Not built** |

## Transitions

| From | To | Caused by |
| --- | --- | --- |
| `agents.offer` | `agents.terminal` | you: In a terminal; the inn makes the invitation |
| `agents.offer` | `agents.app` | you: In the Claude or ChatGPT app |
| `agents.terminal` / `agents.app` | `agents.offer` | you: Back |
