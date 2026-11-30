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

These rules load only for matching files. The repository-wide rules in
`.github/copilot-instructions.md` always apply as well.

- Internal USD settlement is `(N*d_i - sum(d)) * rateMinor`, once per explicitly
  linked combination/group, with separate sources and actual participant count.
  N remains four for partnered games; solo never settles money.
  Blank/zero is points-only.
  User money input is dollars (`1`, `.50`), storage stays exact integer cents;
  dot units remain whole points. Preserve all legacy Churchie math/saved values.
  Total to settle sums positive net balances, never absolute balances or dots.
  Immutable private score/correction receipts retain changed award snapshots
  with rule/input bindings; public views explain current awards without private
  actors or claiming a historical audit browser. No payment transfers.
- Purse management remains owner-only, conditional/idempotent/audited; admitted
  active-event readers may see plans/winnings, never management/audit identities.
  Amounts are planned, never collected/paid. Use exact minor units. Attribute
  team pots to
  individual members; pool occupied-place ties or explicit organizer resolution.
  Keep remainders unallocated, partial results projected, unavailable totals
  distinct from zero, and stale decisions readable for repair. No money transfers.
- Public purse uses a course/round pool selector and an event-wide winnings
  table: each roster player, calculated awards and winning pool names only.
  Exclude projected awards from that public summary, not from organizer
  calculations. Known non-winners show 0.00/no pools; missing/overflowed money
  and unavailable sources remain explicit. This is not payment or finalization.
  Award-card breakdown actions lazily load allowlisted winnings explanations, never
  protected edit/audit history. Keep pending money out, exact shares intact,
  newer totals explicit, and abort/ignore closed or superseded reads.
- Review notices use already-loaded canonical data, without extra global scans.
  Flag required manual ties, stale inputs/teams/decisions, unavailable required
  inputs, unassigned awards and budget issues; do not flag normally covered
  skins, automatically pooled ties or ordinary future unplayed holes.
- KP is one separate competition per saved round, using saved default-tee par 3
  holes/lengths/stroke indexes, never personal tees or current catalogs. Whole
  feet/inches require on-green confirmation; explicit zero is a hole-in-one.
  Sparse contenders suffice; absent/No measurement is unknown, not zero or
  missed green. Stage measured/clear/No measurement with existing conditional
  score writes, preserve KP on raw-only clients, and acknowledge before advancing.
  No browser persistence of KP drafts. Owner-only close/reopen does not finalize
  ordinary golf; closed KP refuses changed entries while preserving raw scoring.
  Tie choices bind to exact measured contenders/single-use identities and hole
  amounts. Choose one tied winner or split all, explicitly selecting extra-cent
  recipients. One canonical round pot is a genuine existing-budget purse source;
  100.00 is an unsaved editor default, never automatically configured money.
  Only after closure exclude empty holes and divide equally per winning hole,
  with cents to longest winning default-tee hole then harder/lower stroke index.
  Ambiguous required inputs block allocation; all-empty stays unawarded without
  rollover. Unresolved/stale ties never claim fully allocated money. Preserve
  existing public/legacy permissions, ordinary captures, Churchie and other purses.
- Event-wide skins is an independently enabled version-1 event competition,
  never a replacement for primary overall or round Skins games.
  Details use captured-hole navigation and one saved comparison, without row
  outcomes or repeated covering-name lists. Keep winner cards unchanged.
  Preserve selection across refresh/retry and retain all golfer rows.
  Compete each round/hole separately, sum actual wins across all configured
  rounds, no carry.
  Lowest net numeric strokes uses 100% captured CH/personal tees. Only net ties
  prefer actual gross birdie-or-better on personal par, then lower qualifying
  gross; equal qualifying gross stays tied, gross par never breaks a tie.
  Wait for all field dispositions; pickup/X7/DNF are ineligible and missing net
  inputs unavailable, not scratch. Later independent holes may resolve.
  Owner configuration is conditional/idempotent/audited; public active readers
  may view, testers may not, archives owner-only readonly. Reuse bounded
  quota-charged coherent aggregate reads and digest paging. One explicit event
  skins purse pot divides floor(minor units / awarded skins) per skin, multiplying
  actual wins, leaving cents unallocated. No winners reserves the whole pot;
  pending holes mean projected shares and unknown final denominator. No default
  stake, budget increase, auto-reallocation, transfers or automatic finalization.
- Show event purse navigation only for authoritative workspace
  `purseConfigured`; do not calculate winnings or add requests just to show a link.
