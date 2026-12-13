---
applyTo: "docs/game-rules.md,src/features/games/**,**/games.ts,**/internal-game*,**/game-negotiation*,api/src/scoring/store.ts,api/src/scoring/handlers.ts,**/churchie*,src/features/churchie/**,api/src/churchie/**,**/*murphy*,**/*pully*"
paths:
  - "docs/game-rules.md"
  - "src/features/games/**"
  - "**/games.ts"
  - "**/internal-game*"
  - "**/game-negotiation*"
  - "api/src/scoring/store.ts"
  - "api/src/scoring/handlers.ts"
  - "**/churchie*"
  - "src/features/churchie/**"
  - "api/src/churchie/**"
  - "**/*murphy*"
  - "**/*pully*"
---

# Churchie

How each version is played is in `docs/game-rules.md` ("How each game scores").

## Names, versions and the kill switch

- Display Churchie; keep the internal `churchy` kinds and keys and the
  `CHURCHY_GAME_ENABLED` switch compatible.
- Name new code, files, components and CSS classes Churchie. Only saved and
  wire values keep the old spellings: the `churchy` kind and score key, flags
  such as `churchyRulesVersions`, `CHURCHY_*` codes, `churcie-*` result reasons
  and the saved default names `Churcie` and `Churchy Game`.
- The API defaults on. `CHURCHY_GAME_ENABLED=false` turns off every Churchie
  surface and its specific mutations without erasing saved definitions, specials
  or audits, or blocking ordinary score and other game edits.
- New games are version 3 with advertised `churchyRulesVersions` support;
  version 2 also needs it, not just the general flag. Never silently rescore
  version 1 or 2. The only upgrade is an explicit version 2 to 3 upgrade of an
  unstarted game, keeping its initial partnership sequence from the selected
  start.
- Keep Churchie independent of Dots and Wolf; Ball Drop stays between foursomes.
- Compact accessible controls and results, without Experimental labels,
  redundant copy or hidden essential state.

## Version 3

- First teams come from tee order or approach ranking.
- Approach order is entered on the group's first played hole as a partner order
  receipt, not a setup edit. Other groups starting cannot block it. Tee-order
  games use the saved player order, with no receipt.
- Stakes and carries follow the actual circuit, not printed hole numbers.
- Score entry shows the selected hole's current teams straight from the saved
  order, never a collapsed future schedule or a roster-order recount. Keep the
  pending, order-entry and late-recovery states without extra requests.
- Specials reuse the Dots configuration and qualifications: Sticky is the
  canonical Dime, Sandy allows par or better, and same-golfer exclusions apply.
- Every compatible special is selectable. Defaults keep the familiar subset:
  Birdie 2, Eagle 4, other units 1, with KP and Blue Plate enabled at 1 each.
- Category holes use the captured default tee; source qualifications use
  personal tees.
- KP carries only between default-tee par 3s. Blue Plate needs a qualifying GIR
  on a default-tee par 5 and carries only between those holes. No qualifier
  carries; missing decisions stay pending.
- Credit the full accumulated award once to the winner and their current
  partner. Never split it or apply it again when the partner enters it.
- Never retro-enable or relabel saved Other entries.
- Murphy stages scale configured units by 1, 2 or 3. Sweep scales units by the
  current stake, separately from Dots presses.

### Calls

- Target-aware Murphy is an explicit par or birdie choice per call, with the
  outcome derived from gross score against personal par. Blanks stay pending;
  pickup and DNF miss. A missed birdie Murphy followed by par may coexist with a
  valid Sandy or Poley.
- Use the called checkbox and 1x, 2x or 3x stakes. Never infer a call from a
  score.
- Keep manual calls until explicit opt-in. Keep target identities and raw-only
  saves.
- Negotiate the target-aware transport and capability, and project compatible
  reads for older clients. Never make an old browser reject a whole scorecard.
- Paree has its own par-target opt-in, capability and negotiation, with a
  derived gross par-or-better outcome. Keep blanks pending, configured units,
  repeated calls and team attribution, and legacy manual results until opt-in.
- Raw-only corrections never need a second declaration save.

### Presets

- Shared presets copy configuration into games, never bind live settings.
- Custom presets are device-local configuration and units only, injected from
  app or client adapters, with explicit storage errors and kept drafts.
- Saved game templates (`/api/organizer/game-templates`) are the account-owned
  successor: configuration only, never golfers, groups, sides, order, scores or
  balances. They follow the shared write rules; see `docs/operations.md`.
- No public preset catalog, except saved game templates their owner marks
  usable in Quick rounds (decided 2026-12-13). Quick rounds read only their name
  and settings, never the owner. No scores, identities or money in preset
  storage; no implied offline scoring.
- A new Other in ordinary Dots needs explicit `dotsSpecialKinds` support;
  without it, legacy kinds stay.

## Legacy versions 1 and 2

- Version 1 keeps its original definition, declarations, one-dot Birdie, single
  Sandy and shared-pot math. Never convert it silently.
- Version 2 runs one independent game per saved foursome, with its own
  configuration, carry, standings and settlement. Named specials are switched on
  or off before scoring.
- Sticky is the scorer's call that an approach finished inside a flagstick
  length; never invent a score condition for it.
- Other is a catch-all whole count needing no explanation, never a round-level
  adjustment or negative earned dots.
- Both current teammates receive each source award in full, entered once.
- Keep legacy and new extras through raw-only saves. Validate game version,
  enabled fields, group, revision and counters on the server.
- Comparisons with no approved rule are unavailable, never penalties or
  automatic ties: High when both pairs are incomplete, and Low when a pair has
  no numeric ball. Keep carry uncertainty.
- Stage specials in the same score write, with game revision and selected-group
  checks. No offline dots, second write or optimistic results.
- Foursome and order lock after scoring. The rate per dot, enabled specials
  (version 2), specials and units (version 3) and the handicap rule stay
  editable. Version 3 may also change its P1–P4 order: `earlierOrders` keeps the
  order in use (shared `order-history.ts`), P1–P4 is then `playerIds`, and an
  approach receipt is never rewritten. No approach order yet is 409
  `CHURCHY_ORDER_PENDING`; a wrong history 400 `INVALID_CHURCHY_ORDER_HISTORY`.
  Older browsers need `rotationOrderChanges=1` and `scoredRotationOrder`,
  otherwise 426, and keep 409 `CHURCHY_SETUP_LOCKED` for an order change.
  These edits need owner authority, except in explicitly collaborative
  Quick-round game management.
- A special switched off after scoring keeps its saved claims, which are simply
  not counted (`countedChurchieSpecials`); switching it back on counts them
  again. Writes may keep or clear such claims, never add or change them.

## Money

- Versions 2 and 3 settle `(4*d_i - sum(d)) * rateMinor` with source-aware
  earned dots and net due or owed. A zero rate is points-only. No second
  settlement and no payments.
- Version 1 has a USD shared pot in cents, separate from earned standings: units
  `2*d_i - sum(d)/2`, planned pays and collects only, never a place-based purse
  or overall Stableford.
