# Connecting a provider

`/flow-usage` reads a file. It never calls PostHog or Mixpanel, holds no key
and creates nothing there. Getting the export is the app's business: its owner
runs one read-only query with their own key and hands over the file.

## Config

`flowchad doctor --save posthog=yes` (or `mixpanel=yes`) writes this for you.

```yaml
# .flowchad/config.yml
flow_files: docs/flows
analytics:
  provider: posthog   # posthog | mixpanel | none
```

Only the provider's name goes here. Keys stay in the environment of whoever
runs the export, never in config, a flow file or a command written into a
report.

## What the app has to send

| Need | PostHog | Mixpanel |
|---|---|---|
| Page views | `capture_pageview` on (the default) | autocapture with page views on |
| Clicks | autocapture on (the default) | autocapture with clicks on; `captureTextContent` on to match by text, since `$el_text` is sent only then |
| Frustration (optional) | rage and dead clicks, `$exception` | rage and dead clicks |
| Its own events (optional) | named `<flow>.<state>.<verb>` | the same |
| Walks left out | posthog-js sends `$raw_user_agent` | Mixpanel keeps `$mp_raw_user_agent` |

A state matches through a `## Matches` row or an event named after it
(`flow-walk/references/flow-files.md`, "Matches"). Clicks match on the
element's text, or its id with `#`; give the buttons that move a flow on an
`id` if their text changes.

## PostHog

Read-only: a personal API key with the `query:read` scope, in the environment
as `POSTHOG_PERSONAL_API_KEY`, with `POSTHOG_HOST` (such as
`https://us.posthog.com`) and `POSTHOG_PROJECT_ID`. The Query API runs HogQL
(<https://posthog.com/docs/api/queries>):

```bash
curl -s "$POSTHOG_HOST/api/projects/$POSTHOG_PROJECT_ID/query/" \
  -H "Authorization: Bearer $POSTHOG_PERSONAL_API_KEY" -H 'Content-Type: application/json' \
  -d '{"query":{"kind":"HogQLQuery","query":"SELECT event, timestamp, distinct_id, properties, elements_chain FROM events WHERE timestamp >= now() - INTERVAL 14 DAY AND (event IN ('"'"'$pageview'"'"', '"'"'$autocapture'"'"', '"'"'$rageclick'"'"', '"'"'$dead_click'"'"', '"'"'$exception'"'"') OR event LIKE '"'"'join.%'"'"') ORDER BY timestamp LIMIT 50000"}}' \
  > ~/exports/join.json
```

Replace `join.%` with the flow's prefix. The result has `columns` and
`results`; a query stops at its `LIMIT`, so split a long window by day. A list
of event objects with the same fields is read too.

Do not create an Action, cohort, insight or dashboard for this. They are
writes to a shared project, and an Action cannot be taken back through the
API.

## Mixpanel

Read-only: a service account with the lowest role that can export, in the environment as
`MIXPANEL_SERVICE_ACCOUNT_USERNAME` and `MIXPANEL_SERVICE_ACCOUNT_SECRET`, with
`MIXPANEL_PROJECT_ID`. The raw export
(<https://docs.mixpanel.com/reference/raw-event-export>) returns one event per
line:

```bash
curl -s "https://data.mixpanel.com/api/2.0/export?project_id=$MIXPANEL_PROJECT_ID&from_date=2026-12-01&to_date=2026-12-14" \
  -u "$MIXPANEL_SERVICE_ACCOUNT_USERNAME:$MIXPANEL_SERVICE_ACCOUNT_SECRET" \
  > ~/exports/join.ndjson
```

Projects in the EU use `data-eu.mixpanel.com`. Add `&event=` with a JSON list
of names to keep the file small. Times in seconds and in milliseconds
(`time_in_ms=true`) are both read.

## The export holds personal data

Ids, emails, IP addresses and URLs are in it. Keep it outside the repository
and delete it when the snapshot is written. The snapshot holds counts only.
