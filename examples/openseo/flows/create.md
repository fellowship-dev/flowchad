# Create a project

- **Value moment:** The new project opens (`create.created`).

The dialog behind New project, as it works at `236761ad`
(`src/client/features/projects/CreateProjectModal.tsx`).

```mermaid
stateDiagram-v2
    state "create.closed<br/>No dialog" as closed
    state "create.open<br/>New project" as open
    state "create.country<br/>Choosing a country" as country
    state "create.language<br/>Choosing a language" as language
    state "create.name_missing<br/>The name is missing" as namemissing
    state "create.saving<br/>Creating the project" as saving
    state "create.domain_refused<br/>Website refused" as domainrefused
    state "create.name_refused<br/>Name refused" as namerefused
    state "create.failed<br/>Could not create it" as failed
    state "create.created<br/>Project created" as created
    [*] --> closed
    closed --> open : New project
    open --> closed : Cancel, Escape, outside
    open --> country : Country
    country --> open : choose, Escape
    country --> namemissing : the same, the name is still missing
    country --> closed : outside
    open --> language : Language
    language --> open : choose, Escape
    language --> country : Country
    language --> namemissing : Create project, no name
    language --> closed : Cancel
    open --> namemissing : Create project, no name
    namemissing --> open : type a name
    namemissing --> country : Country
    namemissing --> language : Language
    namemissing --> closed : Cancel, Escape, outside
    open --> saving : Create project
    saving --> created : the server made it
    saving --> domainrefused : the server refuses the website
    saving --> namerefused : the server refuses the name
    saving --> failed : the server fails
    domainrefused --> open : type another
    domainrefused --> saving : Create project
    domainrefused --> closed : Cancel, Escape, outside
    namerefused --> open : type another, the first press of a button
    namerefused --> closed : Cancel, Escape, outside
    failed --> open : the message leaves
    closed --> failed : New project, the message is still there
    failed --> namemissing : Create project, no name
    namemissing --> failed : type a name, the message is still there
    failed --> saving : Create project
    failed --> closed : Cancel, Escape, outside
```

## States

| ID | What the screen shows | Code today |
| --- | --- | --- |
| `create.closed` | The Projects page, with New project at the top | `creating` is false |
| `create.open` | Name, website, country and language | `CreateProjectModal` |
| `create.country` | The list of countries, open over the dialog | `CountryCombobox` |
| `create.language` | The languages of that country, open over the dialog | `ProjectMarketFields` |
| `create.name_missing` | "Project name is required" under the name | `createProjectSchema` |
| `create.saving` | Create project is busy, and nothing closes the dialog | `createMutation.isPending` |
| `create.domain_refused` | "Enter a valid domain, like acme.com." under the website | `SERVER_FIELD_ERRORS`, `VALIDATION_ERROR` |
| `create.name_refused` | The name Default is taken as long as it has no website | `SERVER_FIELD_ERRORS`, `CONFLICT` |
| `create.failed` | The reason, for a few seconds. The dialog stays, with everything typed | `toast.error` |
| `create.created` | The new project's dashboard, with "Project created" | `navigate` to `/p/$projectId` |

## Transitions

| From | To | Caused by |
| --- | --- | --- |
| `create.closed` | `create.open` | you: New project |
| `create.open` | `create.closed` / `create.country` / `create.language` / `create.name_missing` / `create.saving` | you: Cancel / Country / Language / Create project, no name / Create project |
| `create.country` | `create.open` | you: choose, Escape |
| `create.language` | `create.open` | you: choose, Escape |
| `create.name_missing` | `create.open` / `create.closed` | you: type a name / Cancel |
| `create.saving` | `create.created` / `create.domain_refused` / `create.name_refused` / `create.failed` | server: made it / refuses the website / refuses the name / fails |
| `create.domain_refused` | `create.saving` / `create.closed` | you: Create project / Cancel |
| `create.name_refused` | `create.closed` | you: Escape, outside, or the second press of Cancel |
| `create.failed` | `create.saving` / `create.closed` | you: Create project / Cancel |
| `create.failed` | `create.open` | time: the message leaves |
| `create.domain_refused` | `create.open` | you: type another website |
| `create.name_refused` | `create.open` | you: type another name, or press Cancel or Create project in its middle: the message goes, the button moves up, and the press is lost |
| `create.closed` | `create.failed` | you: New project, while the message is still there |
| `create.failed` | `create.name_missing` | you: Create project, no name |
| `create.name_missing` | `create.failed` | you: type a name, while the message is still there |
| `create.country` | `create.name_missing` / `create.closed` | you: choose, Escape / outside |
| `create.language` | `create.country` / `create.name_missing` / `create.closed` | you: Country / Create project / Cancel |
| `create.name_missing` | `create.country` / `create.language` | you: Country / Language |
