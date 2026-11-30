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

These rules load only for matching files. The repository-wide rules in
`.github/copilot-instructions.md` always apply as well.

- Setup saves the entire event draft, not just the visible round. Keep round
  drafts and pending version reads mounted when switching; search must retain
  selected inputs and must not implicitly save. Distinguish saved-input review
  from editable selections, and preserve scored-round locks and explicit index
  refresh confirmation independently of collapsed sections.
- Round tee time is optional course-local HH:mm schedule metadata, not a scoring
  input or generated group departure schedule. Preserve it on legacy omission;
  explicit blank clears it. Scored setup locks remain independent of schedule edits.
- Event end dates are optional date-only scheduling metadata. Validate against
  the effective saved start date, preserve omission and support explicit clearing.
  Event and round sorting still uses start dates, never automatic archival.
- Event/round start dates are optional real YYYY-MM-DD local calendar metadata.
  Omission preserves dates, blank clears, and scoring locks do not prevent date
  edits. Complete bounded directory reads precede global date ordering; failures
  retain progress, never silently publish a partial list as globally sorted.
  Sort dated events earliest-to-latest then undated (ID ties), and display rounds
  by date with configured-order ties without changing stored order or score cursors.
