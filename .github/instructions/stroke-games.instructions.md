---
applyTo: "docs/game-rules.md,src/features/games/**,**/games.ts,**/internal-game*,**/game-negotiation*,api/src/scoring/store.ts,api/src/scoring/handlers.ts,**/stroke-*,**/ball-drop*,**/nassau*,src/features/nassau/**"
paths:
  - "docs/game-rules.md"
  - "src/features/games/**"
  - "**/games.ts"
  - "**/internal-game*"
  - "**/game-negotiation*"
  - "api/src/scoring/store.ts"
  - "api/src/scoring/handlers.ts"
  - "**/stroke-*"
  - "**/ball-drop*"
  - "**/nassau*"
  - "src/features/nassau/**"
---

# Ball Drop, Skins, Stroke Play and Nassau

How these games score is in `docs/game-rules.md` ("How each game scores").

## Ball Drop and Skins

- Versioned stroke games, never Stableford presets, with no points or allowance
  controls. Net uses full captured CH or an explicit saved-group-low SO, with
  personal tees.
- Pickup, X7 and DNF are ineligible, not penalties. Keep exact overflow, stale
  teams and saved versus draft values explicit.
- New metrics may fund existing place-based purse prizes, attributed to team
  members, never per-skin transfers.
- Overall Stableford accepts Stableford only. Refuse to convert a bound game
  until its selection is removed; deleting it unbinds the round instead.
- Ball Drop uses explicit foursomes. A hole waits for all four saved
  dispositions; fewer numeric balls than the format counts is unavailable. 3 Net
  requires `ballDrop=2` and the advertised `ballDropThreeNet`.
- Ball Drop scorecards show one authoritative team row after the golfer rows,
  never the team score under every player. `N` and `G` markers come from the
  saved ordered counting IDs, not a client recount. Keep gross marks, pending
  and unavailable states, and the actual team when playing groups differ.
- New or changed Skins carries require the whole round to be one saved
  foursome, using its shared starting-hole circuit. Unmarked saved carries keep
  printed order, without migration. Earlier pending holes block later carry
  awards; unclaimed skins at the end stay unawarded.
- Skins leaderboards omit known zero awards from standings, search and pages
  only. Keep awarded ranks and ties, pending and unavailable displays, and the
  underlying game and purse results. Hidden search controls never hide
  refreshed winners.

## Stroke Play and Nassau

- Round Stroke Play ranks actual strokes against personal par, gross or net with
  100% captured CH. Pickup, X7 and DNF never get invented stroke totals.
- Nassau is separate 18-hole match play. Ties push. Without the turn press,
  Front and Back are printed holes 1–9 and 10–18; with `turnPress`, they are
  the group's first and second nine from its starting hole.
- Explicit per-side USD stakes split equally; indivisible cents stay
  unallocated. Each bet's money is independent, not a place-purse metric.
- Manual presses use acknowledged two-down positions. Automatic presses fire
  once per bet and may themselves be pressed. Keep immutable and stale receipts.
- Stakes stay editable after the first score. Press proofs are compared without
  their stake values, so a stake edit never makes a press stale. Older browsers
  compare proofs in full, so a round with a repriced press needs
  `nassauStakes=1`; others get 426 `NASSAU_STAKES_CLIENT_UPDATE_REQUIRED`.
- The turn press (`turnPress: 'one-down-v1'`) is a Nassau opt-in, off by
  default and locked once scoring starts. Match Play never has it; an unknown
  rule fails closed. Only the side exactly 1 down after the first nine may call
  it, once per match, before any golfer in the match scores a second-nine hole.
  It doubles that match's second-nine stake and so every press on that nine.
- A turn press is an immutable receipt on the canonical group-first card, at
  the second nine's first hole. The API replays it with
  `validateNassauTurnPress`, never a client flag: 409
  `NASSAU_TURN_PRESS_CHANGED` when it no longer fits, 409
  `NASSAU_TURN_PRESS_CONFLICT` for a second one or a changed receipt. A saved
  one that stops fitting after a correction is kept, not counted, and holds the
  game's money until reviewed.
- Older browsers need `nassauTurnPress=1` and the advertised `nassauTurnPress`
  capability; others get 426 `NASSAU_TURN_PRESS_CLIENT_UPDATE_REQUIRED` before
  any write for a round with the setting or a saved turn press (cards are
  scanned too, since a deleted game can leave receipts). Game template routes
  check the same marker for a template list or write holding one.
- One Dots game may link to a Nassau (see `dots`). It settles on its own line,
  never inside the bets, at half the Front stake or a set price. While it is
  linked, a Nassau save may rearrange the same golfers into new sides, but not
  change its golfers (400 `INVALID_DOTS_LINK`).
- Score basis and handicap rule stay editable after the first score, unless the
  game has a manual or turn press on its current sides: its proof records the match
  position under the saved rule, so the API refuses with 409
  `NASSAU_PRESS_HANDICAP_LOCKED`.
- Sides (Nassau and Match Play) stay editable after the first score, with
  golfers from the game's playing group; format and group stay locked. Option A:
  every hole is recalculated with the new sides. A changed side set raises
  `sidesVersion` by exactly one (names alone do not; otherwise 400
  `INVALID_MATCH_SIDES_VERSION`), which gives the matches new IDs. Outcomes and
  presses on earlier IDs are never rewritten, reused or counted: they report as
  `superseded-outcome` and `superseded-press` for review and leave the game
  available. Only the format's own side pairs from an earlier version count as
  superseded; any other match ID still fails closed. Legacy testers never see
  Nassau, so a sides change never refuses their raw score saves.
- Older browsers decode definitions with fixed keys, so a round with
  `sidesVersion` needs `gameSides=1` and the advertised `scoredGameSides`;
  others get 426 `GAME_SIDES_CLIENT_UPDATE_REQUIRED` before any write, and keep
  409 `MATCH_SETUP_LOCKED` for a sides change.
