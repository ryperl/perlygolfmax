---
applyTo: "docs/game-rules.md,src/features/games/**,**/games.ts,**/internal-game*,**/game-negotiation*,api/src/scoring/store.ts,api/src/scoring/handlers.ts,**/churchy*,src/features/churchy/**,api/src/churchy/**,**/*murphy*,**/*pully*"
paths:
  - "docs/game-rules.md"
  - "src/features/games/**"
  - "**/games.ts"
  - "**/internal-game*"
  - "**/game-negotiation*"
  - "api/src/scoring/store.ts"
  - "api/src/scoring/handlers.ts"
  - "**/churchy*"
  - "src/features/churchy/**"
  - "api/src/churchy/**"
  - "**/*murphy*"
  - "**/*pully*"
---

# Churchie

These rules load only for matching files. The repository-wide rules in
`.github/copilot-instructions.md` always apply as well.

- Display the game as Churchie; keep internal `churchy` kinds/keys and the
  `CHURCHY_GAME_ENABLED` switch compatible. New games use version 3 with
  explicitly advertised `churchyRulesVersions` support. Never silently
  rescore v1/v2. Only explicit unstarted v2-to-v3 upgrades are allowed;
  preserve their initial partnership sequence from the selected start.
  V3 supports tee order or approach ranking on the group's first played hole.
  Rank 1 closest through 4 farthest; pair 1+4/2+3, then 1+3/2+4, then 1+2/3+4
  in three-played-hole blocks, repeating after nine. Stakes/carries use the
  actual circuit, not printed hole numbering. Approach order is a conditional
  immutable receipt on the canonical group-first card's starting hole, not
  a setup edit. Other groups starting cannot block it. Missing order leaves
  results pending but raw scoring available; late recovery is server-marked.
  Clearing specials/raw-only edits never erase or reshuffle the order.
  Score entry shows the selected hole's current teams directly from that saved
  context, not a collapsed future schedule or a new roster-order calculation.
  Retain pending/order-entry and late-recovery states without extra requests.
  V3 reuses Dots configuration/qualifications: Sticky is canonical Dime, Sandy
  allows par or better, and same-golfer exclusions apply. All compatible
  specials are selectable; defaults retain the familiar subset, Birdie 2/
  Eagle 4/other units 1, including KP and Blue Plate enabled at 1 each.
  KP carries only between default-tee par 3s; Blue Plate requires a qualifying
  GIR on default-tee par 5s and carries only between those holes. No qualifier
  carries; missing decisions stay pending. Credit the full accumulated award
  once to the winning golfer and their current partner, never split or apply
  again for partner entry. Do not retro-enable or relabel saved Other entries.
  Murphy stages scale configured units by 1/2/3;
  Sweep scales units by the current stake and is separate from Dots presses.
  Target-aware Murphy is an explicit per-call par/birdie choice with derived
  gross-personal-par outcomes; blanks stay pending and pickup/DNF misses.
  A missed birdie Murphy followed by par may coexist with valid Sandy/Pully.
  Use called checkbox and 1x/2x/3x stakes; never infer a call from a score.
  Preserve manual calls until explicit opt-in, target identities and raw-only
  edits. Negotiate target-aware transport/capability and project compatible
  reads for older clients; never make old browsers reject entire scorecards.
  Paree has independent explicit par-target opt-in/capability/negotiation and
  score-derived gross par-or-better outcomes. Keep blanks pending, configured
  units/repeated calls/team attribution intact, and legacy manual results until
  explicit opt-in. Raw-only corrections never require a second declaration save.
  Category holes use the captured default tee; source qualifications use
  personal tees. Shared presets copy configuration into games, never bind
  live settings. Custom presets are device-local config/units only, injected
  from app/client adapters, with explicit storage errors and draft retention.
  No public preset catalog, scores/identities/money in preset storage, or
  implicit offline scoring. New Other in ordinary Dots requires explicit
  `dotsSpecialKinds` support; missing capability retains legacy kinds.
- Legacy Churchie version 1 retains its original definition, declarations,
  one-dot Birdie, single Sandy and shared-pot math; never silently convert it.
  Legacy Churchie version 2 supports one independent game per saved foursome, with
  distinct configuration, carry, standings and settlement. Named specials are
  enabled/disabled before scoring at fixed values: Birdie 2, Eagle 4 without
  Birdie overlap, manual Sticky 1, repeated exact-gross-par Sandy and shared
  per-hole Other whole counts without required explanations. Sticky is a
  scorer-decided approach inside flagstick length; no invented score condition.
  Other is a catch-all, not a round-level adjustment or negative earned dots.
  Both current teammates receive each source award in full, entered only once.
  Preserve legacy and new extras on raw-only saves; validate game version,
  enabled fields, group, revision and counters authoritatively. Keep all setup,
  capture, concurrency, retry and audit safeguards. Version 2 requires explicit
  `churchyRulesVersions` support, not just the general Churchie flag.
  New money uses `(4*d_i - sum(d)) * rateMinor`, source-aware earned dots and
  net due/owed, points-only at zero, no second settlement or payments. Keep
  Churchie independent from Dots/Wolf; Ball Drop stays between foursomes.
  Present compact accessible controls/results without Experimental labels,
  redundant copy or hidden essential state. The kill switch remains intact.
- Legacy Churchie v1/v2 gameplay retains
  Explicit P1–P4 order rotates partners in three-hole blocks; stakes 1/2/3 repeat.
  Net compares max/min numeric strokes using captured CH minus the foursome's
  lowest CH on each personal tee. High/Low carry independently across the turn;
  sweep is current stake only. Earned dots credit both partners in full, never
  netted. Calls Paree/Murphy are gross par-or-better; Murphy presses are explicit
  initial/opposing/calling stages 1/2/3. Sandy requires confirmed exact par;
  Pully allows confirmed par or birdie in either Churchie version.
  automatic birdie is exactly one under. Legacy version 1 has no eagle dots.
  Pickup/DNF
  loses High to an all-numeric pair; remaining numeric Low still competes.
  Unapproved both-pair/no-numeric comparisons are unavailable, never penalties
  or automatic ties. Preserve carry uncertainty and pending versus unavailable.
  Stage specials in the same conditional/audited score write, with game revision
  and selected-group checks. No offline dots, second write or optimistic results.
  Legacy version-1 USD minor-unit shared-pot settlement is separate from earned standings:
  units `2*d_i - sum(d)/2`, planned pays/collects only, not place-based purse or
  overall Stableford. Setup/order lock after scoring; stake edits require owner
  authority except for explicitly collaborative Quick-round game management.
  The authoritative API defaults on; `CHURCHY_GAME_ENABLED=false` kills all
  Churchie surfaces and specific mutations without erasing saved definitions,
  specials or audits, or blocking ordinary score/other game edits. UI missing
  capability is disabled for old APIs; never infer backend support from a
  frontend default. Unknown configured flag values fail closed.
