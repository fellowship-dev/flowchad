# Archived projects

- **Value moment:** The project is back, and the page says so (`archived.restored`).

The bottom of OpenSEO's Projects page, as it works at `236761ad`
(`ArchivedProjects` in `src/routes/_app/projects.tsx`).

```mermaid
stateDiagram-v2
    state "archived.loading<br/>Archived, still loading" as loading
    state "archived.none<br/>Nothing archived" as none
    state "archived.failed<br/>Archived did not load" as failed
    state "archived.shown<br/>Archived projects" as shown
    state "archived.restoring<br/>Restoring a project" as restoring
    state "archived.restored<br/>Project restored" as restored
    state "archived.not_restored<br/>Could not restore" as notrestored
    state "archived.outdated<br/>An old list, no warning" as outdated
    [*] --> loading
    loading --> none : the server has none
    loading --> shown : the server has some
    loading --> failed : four tries failed
    none --> [*]
    failed --> loading : back from another tab
    none --> restored : both lists are loaded again
    shown --> restoring : Restore
    shown --> outdated : loading it again failed, after a project was created
    restoring --> none : the last one is back, the list above still loading
    restoring --> restored : done, lists loaded again
    restoring --> notrestored : the server refuses or fails
    restoring --> outdated : done, loading the lists again failed
    outdated --> restoring : Restore
    outdated --> shown : loaded again, back from another tab
    outdated --> none : the same, none are left
    outdated --> restored : the same, the message is still there
    notrestored --> outdated : the message leaves
    restored --> restoring : Restore another
    restored --> notrestored : an old row, gone since, was restored again
    none --> notrestored : the same, after the message left
    notrestored --> none : the message leaves, none are left
    restored --> shown : the message leaves
    restored --> none : the message leaves, none are left
    notrestored --> restoring : Restore again
    notrestored --> shown : the message leaves
```

## States

| ID | What the screen shows | Code today |
| --- | --- | --- |
| `archived.loading` | Nothing: the page does not say that it is still asking, the first time or again | `if (archived.length === 0) return null` |
| `archived.none` | Nothing, which is right: there is nothing archived | the same line |
| `archived.failed` | Nothing, as if there were no archived projects. No message and no Try again; going to another tab and back asks again | the same line |
| `archived.shown` | A row for each archived project, each with Restore | `ArchivedProjects` |
| `archived.restoring` | Every Restore is off until the server is done and both lists are loaded again | `restoreMutation.isPending` |
| `archived.restored` | "Project restored" for a few seconds; the project has moved up to the list | `toast.success` |
| `archived.outdated` | The list as it was before: a project that was just restored is still here, with Restore. Nothing says that the list is old | `archivedQuery.data` after a failed refetch |
| `archived.not_restored` | The reason, for a few seconds; the project is still archived | `queryClient.ts`, `toast.error` |

## Transitions

| From | To | Caused by |
| --- | --- | --- |
| `archived.loading` | `archived.none` / `archived.shown` / `archived.failed` | server: has none / has some / fails |
| `archived.shown` | `archived.restoring` | you: Restore |
| `archived.failed` | `archived.loading` | you: come back from another tab |
| `archived.outdated` | `archived.shown` / `archived.none` / `archived.restored` | server: answers, after coming back from another tab / has none left / answers while the message is still there |
| `archived.restoring` | `archived.restored` / `archived.not_restored` | server: done / refuses or fails |
| `archived.restored` | `archived.restoring` | you: Restore another |
| `archived.restored` | `archived.shown` / `archived.none` | time: the message leaves / and none are left |
| `archived.not_restored` | `archived.restoring` | you: Restore again |
| `archived.not_restored` | `archived.shown` | time: the message leaves |
| `archived.restoring` | `archived.outdated` | server: done, then fails to load the list again |
| `archived.outdated` | `archived.restoring` | you: Restore |
| `archived.not_restored` | `archived.outdated` | time: the message leaves |
| `archived.shown` | `archived.outdated` | server: fails when the list is loaded again |
| `archived.restoring` | `archived.none` | server: has none left, the list above still loading |
| `archived.none` | `archived.restored` | server: both lists are loaded again |
| `archived.restored` | `archived.not_restored` | server: refuses, as the row was an old one and is gone since coming back from another tab |
| `archived.none` | `archived.not_restored` | server: the same, after the message left |
| `archived.not_restored` | `archived.none` | time: the message leaves, and none are left |
