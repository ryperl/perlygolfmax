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

## Catalog authority

- Only the bootstrapped organizer manages the global course and player
  catalogs. Event ownership is not catalog authority.
- Use allowlisted member projections, immutable course versions and captured
  round inputs.
- The only public (and only anonymous) catalog writes are creating a shared
  player and the Quick round HI fix below. Creating a shared player:
  - Create-only, with a required name and manually entered GHIN HI. No public
    profile edits, index history, account fields or catalog administration.
  - The server authors fresh IDs, observation dates and the unverified
    public-player attribution.
  - Bind immutable retries to the allowlisted payload and charge the durable
    site catalog-write quota.
  - Advertise `publicPlayerCreation` before enabling the two-field Quick setup
    form. Keep unconfirmed entries and retry identity, separate from the
    conditional round save.
- Quick round HI fix (decided 2026-12-15): anyone in a Quick round may fix a
  golfer on it. The server records an unverified `public-quick-round-fix`
  observation as the current HI, then gives an unfinished started round a
  corrected input revision with a public audit receipt. Completed rounds stay
  frozen. Conditional on the round revision, the HI the round showed and the
  saved observation; every acknowledged fix has an event receipt. Advertised as
  `quickHandicapFix` only to `quickHandicapFix=1` requests. Private
  responses that carry observations need `observationActors=2`. See
  `docs/operations.md`.

## Catalog screens

- Keep catalogs compact, with whole-directory search and focused editors.
- Keep page and cursor progress on interrupted reads. A filter over loaded
  pages is never a complete search.
- Keep import and creation drafts, publish approval, conditional revisions and
  retry identities independent of presentation.
- Course Update publishes an immutable version, never an in-place scored edit.
- Sort player catalog and selection lists by surname before paging, through
  the shared display-name ordering. Keep selected-first sections and saved
  group and order identities. Surname parsing is presentation, not profile data.

## HI in rounds

- Unstarted active rounds use the current catalog HI. The first saved score
  freezes every index atomically, with an immutable capture receipt and the
  setup lock.
- Started and archived rounds never adopt later catalog changes automatically.
  Exceptions: the explicit manager-only roster HI shortcut may apply its
  acknowledged catalog observation to unfinished started rounds in the selected
  active event, and the Quick round HI fix to its own unfinished round.
  Completed rounds stay frozen.
- A round is complete when every golfer has a saved, non-unplayed disposition
  on every hole. Guard completion with the same conditional event transaction;
  keep original captures, cards, locks and private audits, and issue corrected
  input revisions.
- Keep catalog and event acknowledgements and retries separate, with explicit
  partial success and conflict review.
- Manual HI metadata defaults to today's local date with GHIN as the source.
  Never claim GHIN verified it. Quick entry exposes only HI. Older APIs need
  the explicit capability.

## Owner corrections

- Explicit owner corrections are event-local, conditional, idempotent and
  audited. They keep the roster and the captured course and version.
- The server authors changed HI observations. Never reuse an observation ID for
  a different value or trust client-authored observation identities.
- Keep original capture receipts, raw cards and scoring locks. Bind score
  writes and drafts, including unsigned public writes, to the corrected input
  revision.

## Showing handicaps

- Scoring names show the server-derived CH from captured HI and each golfer's
  captured tee, with no game allowance and no stroke allocation required.
- Keep scratch and plus values distinct from NH and other unavailable inputs.
- The event roster shows current HI. Round playing groups, unassigned golfers
  and competition teams show CH from that round's index and each personal or
  default tee, through shared domain handicap math, never roster HI or a game
  allowance.
- Public scalar-only projections and private captured observations must agree.
  Legacy missing inputs stay unavailable, never scratch or NH.
- Scorecard stroke dots use the selected game's SO where it applies, otherwise
  the full server CH, with the captured personal or default tee's complete
  allocation. Never game allowances, current catalog HI or Churchie earned dots.
  Use the shared allocation math; never halve a nine-hole CH again. Bound the
  visual count, keep gross marks and counting badges, and show unavailable
  allocation.

## Tees and names

- The organizer enables and assigns per-golfer tees per round; the common tee is
  the default. Capture only compatible layouts from the selected immutable
  course version.
- Use each golfer's par, yardage, rating, slope and allocation throughout entry,
  scorecards, handicap points and stroke standings. Never unlock scored
  captures.
- Display names come from the current catalog for authorized event views. Never
  rewrite captured inputs, stored card revisions or audit receipts to spread a
  rename. Catalog profiles stay private.
