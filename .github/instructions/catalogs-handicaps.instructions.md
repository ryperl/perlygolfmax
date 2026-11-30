---
applyTo: "**/*catalog*,src/features/catalog/**,api/src/catalog/**,**/*corrections*,src/features/corrections/**,api/src/corrections/**,**/*handicap*,**/*manual-index*,**/tees*,**/round-tee*,**/player-*,src/features/player-names/**,**/course-import*"
paths:
  - "**/*catalog*"
  - "src/features/catalog/**"
  - "api/src/catalog/**"
  - "**/*corrections*"
  - "src/features/corrections/**"
  - "api/src/corrections/**"
  - "**/*handicap*"
  - "**/*manual-index*"
  - "**/tees*"
  - "**/round-tee*"
  - "**/player-*"
  - "src/features/player-names/**"
  - "**/course-import*"
---

# Catalogs, handicaps, tees and corrections

These rules load only for matching files. The repository-wide rules in
`.github/copilot-instructions.md` always apply as well.

- Only the bootstrapped organizer manages global course/player catalogs.
  The sole public catalog-write exception is create-only shared players with
  required name and manually entered GHIN HI. No public profile edits, index
  history, account fields or catalog administration. Server authors fresh IDs,
  observation dates and unverified public-player attribution; bind immutable
  retries to the allowlisted payload and charge durable site catalog-write quota.
  Advertise `publicPlayerCreation` before enabling the two-field Quick setup
  form. Preserve unconfirmed entries/retry identity and separate creation from
  the conditional round save; never fabricate account/event authority.
  Keep catalogs compact with whole-directory search and focused editors.
  Retain page/cursor progress on interrupted reads; never call a loaded-page
  filter a complete search. Preserve import/creation drafts, publish approval,
  conditional revisions and retry identities independently of presentation.
  Course Update publishes an immutable version, never an in-place scored edit.
  Sort player catalog/selection lists by surname before paging through shared
  display-name ordering; preserve selected-first sections and saved group/order
  identities. Display-name surname parsing is presentation, not profile data.
  Event ownership is not catalog authority. Use allowlisted member projections,
  immutable course versions and captured round inputs. Active unstarted rounds
  use current catalog HI; atomically freeze all indexes with the first saved
  score, immutable capture receipt and setup lock. Started/archived rounds never
  automatically adopt later catalog changes. The explicit manager-only roster
  HI shortcut may apply its acknowledged catalog observation to unfinished
  started rounds in the selected active event; completed rounds remain frozen.
  Complete requires every golfer/hole to have a saved non-unplayed disposition.
  Guard completion with the same conditional event transaction; preserve original
  captures/cards/locks, issue corrected input revisions and retain private audits.
  Keep catalog/event acknowledgements and retries separate, with explicit partial
  success and conflict review. Default manual HI metadata to local today/GHIN,
  never claim GHIN verification; quick entry exposes only HI. Old APIs require
  explicit capability. No ordinary-owner catalog authority; anonymous access
  is limited to the create-only exception above.
  Explicit owner corrections are event-local,
  conditional/idempotent/audited and retain the roster and captured course/version.
  Author changed HI observations on the server; never reuse an observation ID
  for a different value or trust client-authored observation identities.
  Preserve original capture receipts, raw cards and scoring locks. Bind score
  writes/drafts to corrected input revisions, including unsigned public writes.
- Scoring names show server-derived Course Handicap from captured HI and each
  golfer's captured tee, without game allowance or a stroke-allocation requirement.
  Keep scratch/plus values distinct from NH and other unavailable inputs.
  Scorecard stroke dots use applicable selected-game SO, otherwise full server
  Course Handicap, and the captured
  personal/default tee's complete stroke allocation, never game allowances,
  current catalog HI or Churchie earned dots. Use shared allocation math;
  never halve an already-calculated nine-hole CH again. Bound visual counts,
  preserve gross marks/counting badges and surface unavailable allocation.
- Event Roster retains current HI. Round playing groups, unassigned golfers and
  competition teams show CH using that round's index and each personal/default
  tee through shared domain handicap math, never roster HI or game allowance.
  Public scalar-only projections and private captured observations must agree;
  legacy missing inputs remain unavailable, not scratch or NH.
- Per-golfer tees are organizer-enabled/assigned per round, common tee default.
  Capture only compatible layouts from the selected immutable course version.
  Use each golfer's par/yardage/rating/slope/allocation throughout entry,
  scorecards, handicap/points and stroke standings; never unlock scored captures.
- Player display names resolve from the current catalog for authorized event
  views. Never rewrite captured handicap/course inputs, stored card revisions or
  audit receipts to propagate a rename; keep catalog profiles private.
