---
applyTo: "docs/game-rules.md,src/features/games/**,**/games.ts,**/internal-game*,**/game-negotiation*,api/src/scoring/store.ts,api/src/scoring/handlers.ts,**/nines*,**/sixes*,**/linked-dots*,**/partner-rotation*"
paths:
  - "docs/game-rules.md"
  - "src/features/games/**"
  - "**/games.ts"
  - "**/internal-game*"
  - "**/game-negotiation*"
  - "api/src/scoring/store.ts"
  - "api/src/scoring/handlers.ts"
  - "**/nines*"
  - "**/sixes*"
  - "**/linked-dots*"
  - "**/partner-rotation*"
---

# Nines and Sixes

These rules load only for matching files. The repository-wide rules in
`.github/copilot-instructions.md` always apply as well.

- Nines is version 1 for one saved playing group of exactly three: 5/3/1 per
  hole, tied places share points, pickup/X7/DNF ranks worst, a hole scores only
  when all three have saved it. Gross, or net with full CH or group SO. Optional
  stake per point settles once with N = 3. Negotiate `nines=1`; older clients
  get 426 for rounds with Nines and never see it advertised. One Dots game may
  link to Nines like Wolf v2: Nines points are the base, Dots keeps its own
  specials/units, one combined settlement at the Nines stake, no Dots stake.
  Every golfer plays alone: individual special rules, no Assassin/automatic
  Sweep, Walk/Pickup award both opponents. Linked Dots requires `nines=2` and
  `ninesLinkedDots`; `nines=1` clients get 426 for those rounds.
- Sixes is version 1 (`kind: 'sixes'`) for one saved foursome, listed as Sixes
  (`rotationHoles: 6`) and 3s (`3`). Tee-flip or approach first teams; P1–P4 is
  one immutable canonical group-first card receipt on the first played hole,
  like Dots v3 (pending if missing, late recovery server-marked). High/Low give
  1 per winning teammate, ties push/no carry, optional setup Sweep; gross or net
  full CH/group SO. Optional stake settles once with N = 4; setup locks after the
  first score; no specials. Negotiate `sixes=1`; older clients get 426 for rounds
  with Sixes and never see it advertised. Rotating Dots v2/v3 stay unchanged.
  One Dots game may link to Sixes/3s like Wolf v2: sides are the current
  partners from the Sixes receipt (`sixesDotsContexts`), partnered special rules
  and Assassin allowed, no automatic Sweep (Sixes owns it; manual/Category Sweep
  work), one combined settlement at the Sixes stake, no Dots stake. Linked Dots
  requires `sixes=2` and `sixesLinkedDots`; `sixes=1` clients get 426 for those.
