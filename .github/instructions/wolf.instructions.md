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
  Wolf keeps its stake, High/Low Sweep, score basis and handicap rule editable
  (`changeAllowedAfterScoring`); legacy Wolf stays fully locked.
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
- Remind who still needs a solo Wolf or PIG from acknowledged choices only.
  Never block play or override the comeback choice to enforce it.
- First-tee-order games choose First to Fourth Wolf in score entry, at the
  saved starting hole, before the declaration, never in setup. The order is a
  partner order receipt. Unmarked saved orders and comeback proofs stay
  unchanged. Require `wolfOrders=1` and `wolfOrderVersion: 1` before affected
  reads and publications.
