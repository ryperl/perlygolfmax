---
applyTo: "**/*purse*,src/features/purse/**,api/src/purse/**,**/money*,**/*settlement*,**/winnings*,**/kp*,src/features/kp/**,**/event-skins*,src/features/event-skins/**,**/event-review*,src/features/event-review/**"
paths:
  - "**/*purse*"
  - "src/features/purse/**"
  - "api/src/purse/**"
  - "**/money*"
  - "**/*settlement*"
  - "**/winnings*"
  - "**/kp*"
  - "src/features/kp/**"
  - "**/event-skins*"
  - "src/features/event-skins/**"
  - "**/event-review*"
  - "src/features/event-review/**"
---

# Settlement, purse, KP and event-wide skins

## Internal game settlement

- Internal USD settlement is `(N*d_i - sum(d)) * rateMinor`, once per
  explicitly linked combination or group, with separate sources and the actual
  participant count. N stays four for partnered games. Solo never settles; a
  blank or zero rate is points-only.
- Dots linked to a Nassau settles alone at its price per dot. In 1v2 only
  opponents settle (`nassauDotsSettlementPairs`); other formats settle
  everyone, N = 4 in 2v2.
- Dot units stay whole points. Keep all legacy Churchie math and saved values.
- "Total to settle" sums positive net balances, never absolute balances or dots.
- Private score and correction receipts keep changed-award snapshots bound to
  their rule and inputs. Public views explain current awards without private
  actors, and never claim to be a historical audit browser.

## Purse

- Purse management is owner-only. Admitted active-event readers may see plans
  and winnings, never management or audit identities.
- Attribute team pots to individual members. Ties for an occupied place pool,
  unless the organizer explicitly resolves them.
- Keep remainders unallocated, partial results projected, and stale decisions
  readable for repair. A prize from a deleted round game stays saved and
  unavailable (`missing-game`) until the organizer changes it; never rewrite
  the plan from a game save.
- Show event purse navigation only for the authoritative workspace
  `purseConfigured`. Never calculate winnings or add requests just for the link.
- Public purse is a course or round pool selector plus an event-wide winnings
  table: each roster player, their calculated awards and winning pool names.
  - Projected awards stay out of this public summary (organizer calculations
    keep them). Known non-winners show 0.00 and no pools. Missing or overflowed
    money and unavailable sources stay explicit.
  - Award-card breakdowns lazily load allowlisted winnings explanations, never
    protected edit or audit history. Keep pending money out, exact shares intact
    and newer totals explicit; abort or ignore closed or superseded reads.
- Review notices use already-loaded canonical data, with no extra global scans.
  Flag required manual ties, stale inputs, teams or decisions, unavailable
  required inputs, unassigned awards and budget issues. Do not flag normally
  covered skins, automatically pooled ties or ordinary future unplayed holes.

## KP (closest to the pin)

- One separate competition per saved round, on the saved default-tee par 3
  holes, lengths and stroke indexes, never personal tees or current catalogs.
- Each playing group enters one KP per hole: the sheet chooses the closest
  golfer, and saving it removes other entries in that group. Sparse contenders
  are enough. When two scorers save different golfers, the last save wins: it
  removes the other measured KP with a conditional write and warns the scorer.
  Another scorer's KP on an untouched golfer is not a raw-score conflict.
- Entries are whole feet and inches; saving a distance confirms the ball is on
  the green, and off-green balls stay blank. Explicit zero is a hole-in-one.
  Absent or an older "No measurement" is unknown, not zero or a missed green;
  the app keeps "No measurement" readable but no longer creates it.
- Stage measured and removed entries in the existing
  conditional score write. Keep KP through raw-only saves and acknowledge before
  advancing. Never persist KP drafts in the browser.
- The owner closes or reopens KP, and so may a public event link when the API
  advertises `kpPublicEntryToggle`. Public links never set up KP or record tie
  decisions. Closing does not finalize ordinary golf.
  Closed KP refuses changed entries but keeps raw scoring open.
- A tie choice binds to the exact measured contenders, single-use identities and
  hole amounts: one tied winner, or split among all with extra-cent recipients
  chosen explicitly. Unresolved or stale ties never claim full allocation.
- One canonical round pot is a genuine purse source within the existing budget.
  100.00 is an unsaved editor default, never automatically configured money.
- Only after closure, drop empty holes and divide equally per winning hole.
  Extra cents go to the longest winning default-tee hole, then the harder
  (lower) stroke index. Ambiguous required inputs block allocation. All-empty
  stays unawarded, with no rollover.
- Keep existing public and legacy permissions, ordinary captures, Churchie and
  other purses unchanged.

## Event-wide skins

- An independently enabled version 1 event competition. It never replaces the
  primary overall or round Skins games.
- Each round and hole competes separately; sum actual wins across all
  configured rounds, with no carry.
- Lowest net numeric strokes wins, with 100% captured CH and personal tees. Only
  a net tie looks further: actual gross birdie or better on personal par, then
  lower qualifying gross. Equal qualifying gross stays tied; gross par never
  breaks a tie.
- Wait for every field disposition. Pickup, X7 and DNF are ineligible. Later
  independent holes may still resolve.
- Owner-only configuration. Public active-event readers may view; testers may
  not. Archives are owner-only and read-only. Reuse the bounded, quota-charged,
  coherent aggregate reads and digest paging.
- Details use captured-hole navigation and one saved comparison, without row
  outcomes or repeated covering-name lists. Winner cards stay unchanged. Keep
  the selection across refresh and retry, and every golfer row.
- One explicit event skins pot pays `floor(cents / awarded skins)` per skin,
  times each golfer's wins; leftover cents stay unallocated. No winners reserves
  the whole pot. Pending holes mean projected shares and an unknown final
  denominator. No default stake, budget increase, automatic reallocation or
  finalization.
