<!-- prefix: ACC -->
# Accessibility

Every walked state is checked by the accessibility checker that ships with
flow-walk (`scripts/a11y.mjs`, one pinned file, nothing to install). It runs
the WCAG level A and AA rules at each width, after that width's screenshot,
and records every violation with its rule id, impact, count, selectors and
help link. The same page gives the same result, so these rules are decided
by the measures, not by the walker's eye.

Only the two highest impacts have rules. Moderate and minor violations are
reported with the step and compared with the previous walk; they do not
affect the gate. An automated checker finds only part of what makes a screen
inaccessible, so a clean result is evidence, not proof.

Only the page's own document counts. Violations inside child frames (payment
fields, captchas, chat widgets) are reported, not counted, and selectors in
`accessibility.exclude` in `.flowchad/config.yml` are skipped. A walk without
the counts (an older walk, or a page the checker could not run on) leaves
both rules not evaluated: residual risk in the report, not a gap in the gate.

### ACC-01 · No critical accessibility violations

- **Rule:** No walked state has a violation that the shipped accessibility checker rates critical, at any width, in the page's own document.
- **Check:** Read `access_critical` for each width of each step, measured by `scripts/a11y.mjs`. Fail the step for any count above zero and name the rule ids and selectors from its `accessibility` evidence.
- **Measure:** `access_critical`
- **Threshold:** `access_critical = 0`
- **Severity:** blocker
- **Applies to:** step
- **Basis:** source — W3C, "Web Content Accessibility Guidelines (WCAG) 2.2" (2023), conformance requirements, <https://www.w3.org/TR/WCAG22/> (checked 2026-12-20): "For Level AA conformance, the web page satisfies all the Level A and Level AA success criteria, or a Level AA conforming alternate version is provided."
- **Basis:** source — Deque Systems, "Issue Impacts" (axe-core 4.14.1 documentation), <https://github.com/dequelabs/axe-core/blob/v4.14.1/doc/issue_impact.md> (checked 2026-12-20): a critical issue "Results in blocked content for people with disabilities, and will definitely prevent them from accessing fundamental features or content."
- **Threshold source:** tool standard: zero critical violations is FlowChad's own standard; the impact definition says a critical violation blocks content outright, <https://github.com/dequelabs/axe-core/blob/v4.14.1/doc/issue_impact.md> (checked 2026-12-20).
- **Pass:** A sign-in form whose inputs have labels and whose icon-only submit button has an accessible name.
- **Fail:** The only way to continue is an icon button with no accessible name, which a screen reader announces as just "button".
- **Since:** 0.6.0

### ACC-02 · No serious accessibility violations

- **Rule:** No walked state has a violation that the shipped accessibility checker rates serious, at any width, in the page's own document.
- **Check:** Read `access_serious` for each width of each step, measured by `scripts/a11y.mjs`. Fail the step for any count above zero and name the rule ids and selectors from its `accessibility` evidence.
- **Measure:** `access_serious`
- **Threshold:** `access_serious = 0`
- **Severity:** should-fix
- **Applies to:** step
- **Basis:** source — W3C, "Web Content Accessibility Guidelines (WCAG) 2.2" (2023), conformance requirements, <https://www.w3.org/TR/WCAG22/> (checked 2026-12-20): "For Level AA conformance, the web page satisfies all the Level A and Level AA success criteria, or a Level AA conforming alternate version is provided."
- **Basis:** source — Deque Systems, "Issue Impacts" (axe-core 4.14.1 documentation), <https://github.com/dequelabs/axe-core/blob/v4.14.1/doc/issue_impact.md> (checked 2026-12-20): a serious issue "will partially or fully prevent them from accessing fundamental features or content."
- **Threshold source:** tool standard: zero serious violations is FlowChad's own standard; the impact definition says a serious violation can prevent access to fundamental content, <https://github.com/dequelabs/axe-core/blob/v4.14.1/doc/issue_impact.md> (checked 2026-12-20).
- **Pass:** Body text on a settings page is dark grey on white and meets the contrast minimum.
- **Fail:** Help text under each field is pale grey on white and fails the contrast minimum at both widths.
- **Since:** 0.6.0
