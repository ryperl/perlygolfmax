---
applyTo: "docs/game-rules.md,src/features/games/**,**/games.ts,**/internal-game*,**/game-negotiation*,api/src/scoring/store.ts,api/src/scoring/handlers.ts,src/features/dots/**,**/dot*,**/*dots*,**/*high-low*,**/*sweep*,**/*murphy*,**/*pully*,**/string-rules*,**/linked-dots*,**/partner-rotation*"
paths:
  - "docs/game-rules.md"
  - "src/features/games/**"
  - "**/games.ts"
  - "**/internal-game*"
  - "**/game-negotiation*"
  - "api/src/scoring/store.ts"
  - "api/src/scoring/handlers.ts"
  - "src/features/dots/**"
  - "**/dot*"
  - "**/*dots*"
  - "**/*high-low*"
  - "**/*sweep*"
  - "**/*murphy*"
  - "**/*pully*"
  - "**/string-rules*"
  - "**/linked-dots*"
  - "**/partner-rotation*"
---

# Dots

What each special means, and how String, King and Assassin work, is in
`docs/game-rules.md` ("Dots specials").

Poley, Birdie String and Super Dime were first named Pully, BirdyString and
SuperDime. Keep the old `pully`, `birdy-string` and `super-dime` kinds, and the
saved names from `dotsSpecialSavedName`, in saved results; only the screen
labels changed.

## Play modes

- Legacy version 1 modes are individual, fixed partners or explicitly linked
  neutral contexts, never a Wolf-owned special subsystem.
- Individual play uses every golfer in a saved group of one to four; two or
  three players never form teams. Solo is stats-only: blank or zero rate, no
  opponents, no money.
- Fixed, rotating and linked modes need four players. Smaller individual groups
  need explicit `dotsIndividualPlayerCounts` support, otherwise only legacy
  four-player individual play is allowed.
- Standalone contexts stay independent until explicitly linked.
- Linked Dots takes its sides, and its stake or price, from its base, so
  deleting its Wolf, Nines, Sixes or Nassau base deletes it in the same save;
  the API refuses a save that keeps it.
- Dots linked to a Nassau (`nassau-dots.ts`) carries `nassauDotPrice`: half the
  Front stake (never the turn-press double) or a set price in cents. Only that
  link has a price, and it needs one; it plays the Nassau's 2-4 golfers and
  settles on its own line. Sides follow the Nassau's: golfers alone in singles
  and three-way, golfer-owned awards (`awards: 'golfer'`) and opponent-only
  pairs in 1v2, shared team dots in 2v2. No automatic Sweep; Assassin only in
  2v2 (`nassauLinkSpecialsSupported`). The price stays editable after scoring.
  Requires `nassauDots=1` and the advertised `nassauDots`, otherwise 426
  `NASSAU_DOTS_CLIENT_UPDATE_REQUIRED`.
- Dots cannot stack with Churchie. Thief is still deferred. Sixes and 3s
  High/Low is rotating Dots or the top-level Sixes game.

## Awards and calls

- Each qualifying occurrence is shared with current teammates. Walk, manual
  Pickup and failed called Paree, Murphy or Poley Murphy award the actual
  opponents (none in solo play).
- Derive streaks from acknowledged scores in actual play order, never drafts.
- String rules version 2 recalculates existing and future derived results,
  never raw cards, captures or original receipts. It negotiates `stringRules=2`
  and an explicit response version; decode a missing marker strictly as legacy.
- Ordinary Dots shares called Paree (par) and Murphy (par or birdie) outcomes.
  Murphy pays an explicit 1x, 2x or 3x stake times configured units, never the
  hole stake.
- Calls require separate `dotsCalls=score-v1` and `dotsCallTargets` support.
  Keep manual legacy calls until opt-in, and keep target IDs and echoes from
  raw-only or old clients.

## Category specials and Sweeps

- Category carries resolve independently in actual order. Whatever is still
  unclaimed at the end stays unawarded.
- Category Sweep: ordinary Dots adds one dot automatically when the same golfer
  wins enabled Long Drive and Blue Plate on the same hole, in existing rounds
  too. Share it with current teammates. Never multiply it, infer it from carried
  ownership or second qualifiers, or change linked High/Low Sweep or Churchie.
  Negotiate its derived calculation context.
- King is awarded only after inputs are complete, with no fixed number of
  category holes.
- Optional second KP, Blue Plate and Long Drive picks never win extra category
  dots. Absent seconds mean no Assassin, not a pending decision. Hide seconds in
  individual and solo contexts.
- Name the three Sweeps distinctly: Manual Sweep, High/Low Sweep, Category
  Sweep.
- Unmarked legacy Sweep needs real linked High/Low outcomes. Explicit
  `sweepRule: "manual-v1"` allows a scorer-declared Sweep with normal units and
  sharing and no gross qualification; it stays independent of automatic Sweeps.
- Wolf version 2 `highLowSweep: true` is a separate opt-in: one extra dot per
  partnered winning teammate who wins both High and Low, with no solo, carry or
  multiplier. Never enable both automatic sources for one match.
- These Sweep rules require `sweepRules=2` and its capabilities. Keep legacy
  definitions, audits and immutable final-hole Wolf choices.

## Rotating Dots (3s and Sixes)

- Version 2 shares specials over 3s (three played holes) and Sixes (six).
- Opt-in 3s net High/Low uses full captured CH or whole-group SO: one dot per
  winning teammate per contest, ties push with no carry, specials stay gross.
  Keep base and special sources separate and settle once.
- Legacy version 2 games require `dotsHighLow=1` and keep three-hole-only
  High/Low with no automatic Sweep.
- New version 3 games use High/Low version 2, which adds the automatic High/Low
  Sweep. Require `dotsRules=3` plus `dotsHighLow=2`, and advertised support,
  before affected reads and publications. Require explicit `dotsRulesVersions`
  support, and keep group, input, revision and audit checks.
- No retrospective reshuffle or implicit High/Low migration.
- P1–P4 is a partner order receipt in versions 2 and 3. Missing order is
  pending, never inferred fixed partners.
- The tee-flip cycle is 12/34, 13/24, 14/23; version 2 always uses it. The
  approach-rank cycle (version 3 only) is 14/23, 13/24, 12/34.
- New version 3 first teams use tee flip or approach ranking, keeping the
  selected three- or six-hole period. Choose the method in a clear setup step,
  and the actual names on the first tee, on the first played hole.
- Show the initial Sixes order above the score fields; once acknowledged, show
  only current teams, not the future cycle.
- Show hole stroke and net values, and individual round-only bonuses, without
  audit identities.

## Settings after scoring

- Specials, their units, the Sweep rule and the High/Low handicap rule stay
  editable after the first score; golfers, mode, link, fixed partners, rotation
  length and whether High/Low is played stay locked.
- Rotating Dots may change its P1–P4 order after scoring (`rotation-order.ts`,
  shared `order-history.ts`): `earlierOrders` keeps the order in use, P1–P4 is
  then `playerIds`, and the receipt still fixes the first hole and is never
  rewritten. No receipt yet is 409 `DOTS_ORDER_PENDING`; a wrong history 400
  `INVALID_DOTS_ORDER_HISTORY`. Older browsers need `rotationOrderChanges=1`
  and the advertised `scoredRotationOrder`, otherwise 426
  `ROTATION_ORDER_CHANGES_CLIENT_UPDATE_REQUIRED`, and keep 409
  `MATCH_SETUP_LOCKED` for an order change.
- A switched-off special keeps its saved claims, calls and contests on the card.
  Calculation, validation and coexistence count only enabled parts
  (`countedDotsRecord`), so a switched-off claim never blocks a round. Switching
  it back on counts it again. Writes may keep or clear such claims, never add or
  change them (`keepsUncountedDotsClaims`). Switching a special back on is
  refused (409 `SPECIAL_CLAIMS_CONFLICT`) while a restored claim would conflict
  with a newer one on the same golfer's hole.
- Older browsers would still count those claims, so a round holding one needs
  `gameSettings=1`; others get 426 `GAME_SETTINGS_CLIENT_UPDATE_REQUIRED` before
  any score, game, KP, purse or staged write.

## Specials that cannot combine

Same-source-golfer and whole-hole exclusions, for new or changed declarations:

- Blocked: Hogan with Seve; Poley with Dime or Super Dime; Hogan with Chippy or
  with a Murphy not called for birdie; Chippy with Poley; Seve with a KP or Long
  Drive qualification; Sandy with KP on a default-tee par 3. This includes first
  and second category qualifiers, never historical carry ownership.
- Allowed: Hogan or Seve with Walk (with a warning); Seve with Blue Plate or
  Gorilla. Awards shared from different teammates may differ.
- Hogan with a Murphy called for birdie is allowed on a personal par 4 or 5,
  because that chip reaches the green in regulation. The call decides, not the score. It requires
  `hoganMurphy=1` and the advertised `hoganBirdieMurphy`, otherwise 426
  `HOGAN_MURPHY_CLIENT_UPDATE_REQUIRED`. A new Murphy beside a Hogan starts as a
  birdie call.
- A failed Paree, Murphy or Poley Murphy excludes that golfer's same-hole
  par-or-better manual claims, made calls, earned automatic awards, and Dime,
  Sticky and Super Dime. The exception is a Murphy called for birdie that ends
  in par: those par-or-better claims and the Dime stand. Offer that Dime only
  when `hoganBirdieMurphy` is advertised; older clients can still read it.
- Enforce these in the UI, group preflight and API alike, including conflicts
  a score creates. Use personal gross score and par, and require an explicit
  repair in the same save when a score change invalidates a claim. Negotiate
  `dotCoexistence=2`.
- Old records stay compatible: accept valid old writes, keep historical reads
  and calculations, and never make version 1 records unreadable or silently
  delete old awards. Never silently clear saved choices or let an old conflict
  hide a whole round. Keep each teammate's sources independent.

## Setup form

- Dots asks how it is played and which specials count first, then golfers,
  stake and name. A new game starts on Dots common.
- Picking a preset replaces the specials at once. Undo returns specials set by
  hand until the next change. Select all only adds, keeping custom units.
- In a new game an unchanged preset is refitted when the mode, link or High/Low
  changes. Never refit a saved game or specials set by hand.

## Entry screen

- Automatic-award choices belong in setup only. Score entry has manual tap
  choices and counters below each golfer, next to KP, not a keyboard-heavy form.
- Select all applies only to compatible setup rules and keeps custom units.
- Explicit "Par for blanks" fills untouched unplayed fields with personal par.
  It never overwrites saved, typed, cleared or pickup values or implies a save.
