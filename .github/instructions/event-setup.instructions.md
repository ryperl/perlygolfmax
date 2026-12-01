---
applyTo: "**/setup*,src/features/setup/**,api/src/setup/**,**/event-schedule*,**/event-directory*,**/events.ts,src/features/events/**,api/src/events/**"
paths:
  - "**/setup*"
  - "src/features/setup/**"
  - "api/src/setup/**"
  - "**/event-schedule*"
  - "**/event-directory*"
  - "**/events.ts"
  - "src/features/events/**"
  - "api/src/events/**"
---

# Event setup, dates and schedule

## Setup drafts

- Setup saves the entire event draft, not just the visible round.
- Keep round drafts and pending version reads mounted when switching rounds.
- Search keeps selected inputs and never saves implicitly.
- Distinguish review of saved inputs from editable selections.
- Keep scored-round locks and the explicit index-refresh confirmation working
  even when their sections are collapsed.

## Dates and times

In every optional field below, omitting it keeps the saved value and an explicit
blank clears it.

- Round tee time is optional course-local `HH:mm` schedule metadata. It is not a
  scoring input or a generated group departure schedule. Legacy requests that
  omit it keep it. Scored setup locks stay independent of schedule edits.
- Event end date is optional date-only metadata. Validate it against the
  effective saved start date.
- Event and round start dates are optional, real `YYYY-MM-DD` local calendar
  dates. Scoring locks never prevent date edits.
- An end date never triggers automatic archival.

## Sorting

- Event and round sorting uses start dates, never end dates.
- Read the complete, bounded directory before sorting events by date globally.
  A failed read keeps its progress and never publishes a partial list as
  globally sorted.
- Events: dated events earliest first, then undated events, with ID breaking
  ties.
- Rounds: display by date, with configured order breaking ties. Never change the
  stored order or score cursors.
