---
applyTo: "docs/game-rules.md,src/features/games/**,**/games.ts,**/internal-game*,**/game-negotiation*,api/src/scoring/store.ts,api/src/scoring/handlers.ts,**/wolf*,src/features/wolf/**,**/game-declarations*"
paths:
  - "docs/game-rules.md"
  - "src/features/games/**"
  - "**/games.ts"
  - "**/internal-game*"
  - "**/game-negotiation*"
  - "api/src/scoring/store.ts"
  - "api/src/scoring/handlers.ts"
  - "**/wolf*"
  - "src/features/wolf/**"
  - "**/game-declarations*"
---

# Wolf

How Wolf scores is in `docs/game-rules.md` ("How each game scores").

## Both versions

- Store declarations on the canonical group-first card through conditional
  saves, keeping extras through raw-only saves. Require the authoritative
  supported declaration kinds.
- Legacy testers cannot see or author Wolf or Nassau match ledgers or
  declarations.
- Wolf and Nassau setup lock after the first score, except Nassau sides (see
  `stroke-games`); unchanged peer games survive edits to other games. Earned
  Wolf keeps its stake, High/Low Sweep, score basis, handicap rule and Wolf
  order editable (`changeAllowedAfterScoring`); legacy Wolf stays fully locked.

## Wolf order after scoring (Option A)

- An order change keeps the foursome. The definition adds the rotation in use
  until now to `earlierOrders`; once present, the rotation is `playerIds`, also
  for a first-tee game (`wolfOrderProblem`, 400 `INVALID_WOLF_ORDER_HISTORY`).
  A first-tee game changes only after its order receipt exists (409
  `WOLF_ORDER_PENDING`). Repeating the current rotation is not a change.
- New choices carry the current `orderVersion`. A rotation-hole choice from an
  earlier version counts only if that hole's Wolf is unchanged; otherwise it is
  `earlierOrderChoice`: kept, not counted, pending, listed for review, and the
  only kind of saved choice that may be replaced. Final holes follow the saved
  comeback Wolf. Never rewrite order or comeback receipts.
- Older browsers need `wolfOrderChanges=1` and the advertised `scoredWolfOrder`;
  others get 426 `WOLF_ORDER_CHANGES_CLIENT_UPDATE_REQUIRED` before any write
  (cards are scanned too, since a deleted game can leave such choices) and keep
  409 `MATCH_SETUP_LOCKED` for an order change. The staged game save scans
  cards for them as well. Legacy testers never see Wolf, so their raw saves are
  never refused for it.
- Keep saved choices, server-marked late recovery and honest honor-system
  timing.

## Legacy Wolf (version 1)

- A signed balance ranks golfers and sums to zero on each hole. Ties score zero,
  with no carry. No second settlement or per-dot cash rate.

## New Wolf (version 2)

- Never an automatic conversion of a saved version 1 game.
- No deductions, no carry and no opponent-count multiplier.
- Use the actual playing circuit and captured personal inputs.
- Comeback: after hole 16 of 18 (7 of 9), the golfer with the lowest combined
  Wolf points plus explicitly linked prefix specials is Wolf on both final
  played holes. Persist the candidate receipt before the write; ties go to the
  next golfer in the printed rotation. Once the final holes start, keep the
  chosen Wolf even if earlier corrections change standings.
- Put the declaration before scores, with name-only partner options.
- A picked partner may decline and play alone (`mode: 'declined'`, the decliner
  as `partnerId`): stake 2, Low only, never in version 1. `wolfSide` is then the
  decliner alone, while `wolfId` stays the rotation Wolf; use `soloWolfId` for
  whose solo turn it was. Requires `wolfDecline=1` and the advertised
  `wolfPartnerDecline`, otherwise 426 `WOLF_DECLINE_CLIENT_UPDATE_REQUIRED`
  (cards are scanned, since a deleted game can leave such choices).
- Remind who still needs a solo Wolf or PIG from acknowledged choices only.
  Never block play or override the comeback choice to enforce it.
- First-tee-order games choose First to Fourth Wolf in score entry, at the
  saved starting hole, before the declaration, never in setup. The order is a
  partner order receipt. Unmarked saved orders and comeback proofs stay
  unchanged. Require `wolfOrders=1` and `wolfOrderVersion: 1` before affected
  reads and publications.
