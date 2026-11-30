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

These rules load only for matching files. The repository-wide rules in
`.github/copilot-instructions.md` always apply as well.

- Legacy Dots version 1 supports individual, fixed partners, or explicit
  linked neutral contexts, never a Wolf-owned special subsystem.
  Individual play uses every golfer in a saved 1–4-player group; two/three
  players never form teams. Solo is stats-only with blank/zero rate, no
  opponents or money. Fixed/rotating/linked modes still require four players.
  Small individual groups require explicit `dotsIndividualPlayerCounts` API
  support; absence permits legacy four-player individual play only.
  Standalone contexts stay independent until explicitly linked. Each qualifying occurrence
  shares with current teammates; Walk, manual Pickup and failed called
  Paree/Murphy/Pully Murphy award actual opponents (none in solo play).
  Count repeated fairway/greenside Sandys, including a separately called Paree.
  Hogan/Seve/Sandy/Paree/Murphy/Haz Par/Chippy allow gross par or better;
  par-3 Hogan/Seve omit fairway conditions. Pully allows its long par or birdie
  putt; called Pully Murphy retains its long par requirement. Birdie does not
  infer Hogan; a qualified manual Hogan may stack. SuperDime replaces Dime;
  Eagle never also earns Birdie. Derive
  streaks from acknowledged scores and actual play order, not drafts.
  String is three consecutive gross par-or-better, then every qualifier;
  BirdyString is birdie-or-better. Award only qualifying configured BirdyString
  when both qualify, retaining the underlying String run for a later par.
  Recalculate existing/future derived results, never raw cards/captures/original
  receipts. Negotiate `stringRules=2` and explicit response version; strictly
  decode missing markers as legacy. Unsupported affected clients require 426
  before mutation, not successful alternate totals or lost pending drafts.
  Ordinary Dots shares called Paree/par and Murphy/par-or-birdie outcomes with
  explicit 1x/2x/3x Murphy stakes times configured units, never hole stakes.
  Require independent `dotsCalls=score-v1`/`dotsCallTargets` support; preserve
  manual legacy calls until opt-in, target IDs and raw-only/old-client echoes.
  Nonrepresentable old reads/writes require an update before any mutation.
  Category carries resolve independently in actual order; final unclaimed stays
  unawarded. Ordinary Dots automatically adds one Category Sweep dot when the
  same golfer wins enabled Long Drive and Blue Plate on the same hole, including
  existing rounds. Share with current teammates; never multiply the bonus,
  infer it from carried ownership/second qualifiers or alter linked High/Low
  Sweep or Churchie. Negotiate the derived calculation context, guard affected
  old writes/publications before mutation, and preserve original receipts.
  King requires every eligible category-hole award owned directly or
  through carry, individual x1 only after complete inputs. No fixed hole counts.
  Assassin needs both approach qualifiers or both longest drives in a 2-v-2
  side. Optional second KP/Blue Plate/Long Drive selections never win extra
  category dots; absent seconds mean no Assassin, not a pending decision.
  Hide seconds in individual/solo contexts. Unmarked legacy Sweep needs real
  linked High/Low outcomes. Explicit `sweepRule: "manual-v1"` allows a
  scorer-declared Sweep with normal units/sharing, without gross qualification.
  Wolf v2 `highLowSweep: true` is separately opt-in, one extra dot per partnered
  winning teammate for both High/Low; no solo, carry or multiplier. Never enable
  both automatic sources for the same match. Require `sweepRules=2`/capabilities,
  preserve legacy definitions/audits and immutable final-hole Wolf choices.
  Thief remains deferred. Sixes/3s High/Low is rotating Dots below or the
  top-level Sixes game. Dots cannot stack with Churchie.
- Rotating Dots version 2 shares specials for 3s (three played
  holes) and Sixes (six). Opt-in 3s net High/Low uses full captured
  CH or whole-group SO, one dot per winning teammate per lane, ties push/no
  carry; specials stay gross. Keep base/special sources separate and settle
  once. Legacy version-2 games require `dotsHighLow=1` and retain their
  three-hole-only High/Low without automatic Sweep. New version-3 Sixes and
  3s use High/Low version 2, adding one automatic High/Low Sweep
  dot per teammate only when the same pair wins both net contests, no carry or
  multiplier. Require `dotsRules=3` plus `dotsHighLow=2` and explicit advertised
  support before affected reads/publications; do not silently rescore old games.
  First-played-hole P1–P4
  order cycles 12/34, 13/24, 14/23 from an acknowledged canonical group-first
  card receipt. Missing order is pending, never inferred fixed partners.
  Preserve the immutable order/origin on clears/raw-only edits and mark absent
  order recovery late on the server. Initial Sixes order goes above score
  fields; after acknowledgement show current teams only, not a future cycle.
  No retrospective reshuffle or implicit High/Low migration; explicit manual
  Sweep remains independent. Require explicit `dotsRulesVersions` support, keep legacy
  definitions/results unchanged and retain group/input/revision/audit checks.
  New first teams use tee flip (12/34,13/24,14/23) or approach rank closest to
  farthest (14/23,13/24,12/34), keeping the selected 3/6-hole period. Choose the
  method in clear setup and actual names on the first tee/first played hole.
  Preserve drafts, canonical immutable receipts and raw scoring on missing order.
  Name Manual Sweep, High/Low Sweep and Category Sweep distinctly; show hole
  stroke/net values and individual round-only bonuses without audit identities.
  New/changed declarations enforce same-source-golfer/whole-hole exclusions:
  Hogan/Seve, Pully with Dime/SuperDime, Hogan with Murphy/Chippy. Shared
  teammate awards may differ. Hogan/Seve with Walk warns but is allowed.
  Also block same-source Chippy/Pully, Seve with KP/Long Drive qualification,
  and Sandy/KP on a default-tee par 3, including first/second category
  qualifiers, never historical carry ownership. Seve with Blue Plate or
  Gorilla is explicitly allowed. Use personal gross score/par to prevent
  newly invalid score-qualified claims and require explicit same-save repair
  on score changes. Keep current UI/group preflight/API checks consistent;
  negotiate `dotCoexistence=2`, preserving valid old writes and historical reads.
  Do not make old version-1 records unreadable or silently delete old awards.
  Failed Paree/Murphy/Pully Murphy excludes that source golfer's same-hole
  par-or-better manual claims, made calls and earned automatic awards, plus
  Dime/Sticky/SuperDime. Enforce new/changed inputs in UI/API, including
  score-derived conflicts, but keep old read calculations and records compatible.
  Preserve teammate-source independence and explicit repair; never silently
  clear saved choices or make an old conflict hide an entire round.
  Keep automatic-award choices in setup only; score entry has manual tap
  choices/counters below each golfer alongside KP, not a keyboard-heavy form.
  Select all applies only to compatible setup rules and preserves custom units.
  Explicit Par for blanks fills untouched unplayed fields using personal par;
  never overwrite saved/typed/cleared/pickup values or imply an automatic save.
