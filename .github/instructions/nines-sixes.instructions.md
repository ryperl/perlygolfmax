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

How both games score, alone and with linked Dots, is in `docs/game-rules.md`.

## Nines

- Version 1, for one saved playing group of exactly three. A hole scores only
  when all three have saved it. An optional stake per point settles once, N = 3.
  Setup locks at the first score, except the stake, score basis and handicap
  rule. Nines has no sides or order, so nothing else changes.
- Negotiate `nines=1`. Older clients get 426 for rounds with Nines and never see
  it advertised.
- One Dots game may link to Nines, like Wolf version 2. Nines points are the
  base; Dots keeps its own specials and units. One combined settlement at the
  Nines stake; linked Dots has no stake.
- In linked Dots every golfer plays alone: individual special rules, no Assassin
  or automatic Sweep, and Walk or Pickup awards both opponents.
- Linked Dots requires `nines=2` and `ninesLinkedDots`; `nines=1` clients get
  426 for those rounds.

## Sixes and 3s

- Version 1 (`kind: 'sixes'`) for one saved foursome, listed as Sixes
  (`rotationHoles: 6`) and 3s (`3`). No specials.
- First teams use tee flip or approach ranking. P1–P4 is a partner order
  receipt, as in Dots version 3.
- An optional stake settles once, N = 4. Setup locks at the first score, except
  the stake, High/Low Sweep, score basis, handicap rule and P1–P4 order.
- After scoring, a new P1–P4 order adds the order in use to `earlierOrders`
  (shared `order-history.ts`); P1–P4 is then `playerIds`, with the receipt's
  hole as the start. Never rewrite the receipt. No receipt yet is 409
  `SIXES_ORDER_PENDING`; a wrong history 400 `INVALID_SIXES_ORDER_HISTORY`.
  Older browsers need `sixesOrderChanges=1` and the advertised
  `scoredSixesOrder`, otherwise 426 `SIXES_ORDER_CHANGES_CLIENT_UPDATE_REQUIRED`
  before any write, and keep 409 `MATCH_SETUP_LOCKED` for an order change.
- Negotiate `sixes=1`. Older clients get 426 for rounds with Sixes and never see
  it advertised. Rotating Dots versions 2 and 3 stay unchanged.
- One Dots game may link to Sixes or 3s, like Wolf version 2. Sides are the
  current partners from the Sixes receipt (`sixesDotsContexts`). Partnered
  special rules and Assassin apply. No automatic Sweep (Sixes owns it); manual
  and Category Sweep still work. One combined settlement at the Sixes stake;
  linked Dots has no stake.
- Linked Dots requires `sixes=2` and `sixesLinkedDots`; `sixes=1` clients get
  426 for those rounds.
