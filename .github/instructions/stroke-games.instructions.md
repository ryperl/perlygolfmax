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

These rules load only for matching files. The repository-wide rules in
`.github/copilot-instructions.md` always apply as well.

- Ball Drop and Skins are versioned stroke games, never Stableford presets.
  Net uses full captured CH or explicit saved-group-low SO and personal tees;
  keep their points/allowance controls absent. Ball Drop uses explicit foursomes:
  minimum two-ball combination from different golfers, 1 Net + 1 Gross/2 Net/
  2 Gross, or a three-ball 3 Net combination, summed relative to personal par,
  lowest first. Wait for all four saved dispositions; fewer numeric balls than
  the format counts is unavailable. 3 Net requires `ballDrop=2` and advertised
  `ballDropThreeNet`; older clients get 426 before mutation. Skins compares
  individual numeric gross/net strokes round-wide, unique lowest wins, highest
  awarded count ranks first. New/changed carries require the entire round to
  be one saved foursome and use its shared starting-hole circuit. Unmarked
  saved carries retain printed order without migration.
  Earlier pending holes block later carry awards; final unclaimed skins remain
  unawarded. Pickup/X7/DNF are ineligible, not penalties. Keep exact overflow,
  pending/unavailable/known-zero, stale teams and saved/draft separation explicit.
  New metrics may fund existing place-based purse prizes with team-member
  attribution, never per-skin transfers. Overall Stableford accepts Stableford
  only; reject converting a bound game until its selection is removed.
- Ball Drop scorecards show one authoritative team row after golfer rows, never
  repeat the team score under every player. N/G cell markers use saved ordered
  counting IDs, not a new client calculation; retain gross score marks, pending/
  unavailable states and actual team identity when playing groups differ.
- Round Stroke Play is gross/net with 100% captured CH, actual strokes and
  personal-to-par ranking; pickup/X7/DNF never acquire invented stroke totals.
  Nassau is separate 18-hole match play: singles, three pairwise individuals,
  1v2 best ball or 2v2 best ball/aggregate, net off the match's lowest captured CH.
  Explicit per-side USD stakes split equally, leaving indivisible cents
  unallocated. Ties push. Manual presses use acknowledged two-down positions;
  automatic presses fire once per bet and may themselves be pressed. Keep
  immutable/stale receipts and independent bet money, not a place-purse metric.
- Skins leaderboards omit known zero awards from standings/search/pages only.
  Preserve awarded ranks/ties, pending/unavailable displays and underlying
  game/purse results; hidden search controls must not hide refreshed winners.
