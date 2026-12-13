# The list of projects

- **Value moment:** Every project, with its website (`list.shown`).

The middle of OpenSEO's Projects page, as it works at `236761ad`
(`src/routes/_app/projects.tsx`, `src/client/components/QueryState.tsx`).

```mermaid
stateDiagram-v2
    state "list.loading<br/>Loading the projects" as loading
    state "list.shown<br/>The projects" as shown
    state "list.empty<br/>No projects at all" as empty
    state "list.failed<br/>The projects did not load" as failed
    state "list.outdated<br/>An old list, with an error" as outdated
    state "list.refreshing<br/>An old list, trying again" as refreshing
    [*] --> loading
    loading --> shown : the server answers
    loading --> empty : the server has none
    loading --> failed : four tries failed
    failed --> loading : Try again, back from another tab
    shown --> outdated : loading it again failed
    outdated --> refreshing : Try again, back from another tab
    refreshing --> shown : the server answers
    refreshing --> outdated : failed again
    shown --> [*] : open a project
    outdated --> [*] : open a project
    refreshing --> [*] : open a project
    empty --> [*] : New project, create.open
```

## States

| ID | What the screen shows | Code today |
| --- | --- | --- |
| `list.loading` | Grey bars where the projects will be. When the server is failing this lasts about seven seconds, through four tries | `QueryState`, `SkeletonCard` |
| `list.shown` | One row for each project: name, website, and "Current" on the last one used | `ProjectsPage` |
| `list.empty` | An empty box, without a word. OpenSEO's server makes a first project by itself, so this should never be seen | `ProjectsPage`, no case of its own |
| `list.failed` | What went wrong, and Try again, which takes the message away and shows the grey bars again | `ErrorState` |
| `list.outdated` | What went wrong, above the projects as they were before. Comes after a project was restored or created | `QueryState` with data and an error |
| `list.refreshing` | The same, with Try again busy | `ErrorState`, `isRetrying` |

## Transitions

| From | To | Caused by |
| --- | --- | --- |
| `list.loading` | `list.shown` / `list.empty` / `list.failed` | server: answers / has none / fails |
| `list.failed` | `list.loading` | you: Try again, or come back from another tab |
| `list.shown` | `list.outdated` | server: fails when the list is loaded again |
| `list.outdated` | `list.refreshing` | you: Try again, or come back from another tab |
| `list.refreshing` | `list.shown` / `list.outdated` | server: answers / fails |
| `list.empty` | `create.open` | you: New project |
