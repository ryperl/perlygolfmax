---
applyTo: "docs/game-rules.md,src/features/games/**,**/games.ts,**/internal-game*,**/game-negotiation*,api/src/scoring/store.ts,api/src/scoring/handlers.ts,src/features/leaderboard/**,**/*leaderboard*,src/features/differentials/**,**/round-differential*,**/stableford*,**/team-games*,**/game-handicaps*,**/game-calculations*"
paths:
  - "docs/game-rules.md"
  - "src/features/games/**"
  - "**/games.ts"
  - "**/internal-game*"
  - "**/game-negotiation*"
  - "api/src/scoring/store.ts"
  - "api/src/scoring/handlers.ts"
  - "src/features/leaderboard/**"
  - "**/*leaderboard*"
  - "src/features/differentials/**"
  - "**/round-differential*"
  - "**/stableford*"
  - "**/team-games*"
  - "**/game-handicaps*"
  - "**/game-calculations*"
---

# Stableford, handicap rules, standings, teams and differentials

## Stableford and game handicaps

- The server derives Stableford from raw strokes and captured round inputs.
  Never rewrite strokes or silently use current global indexes.
- Games have versioned, audited, editable points and net allowance. The
  allowance defaults to 95% for individual games and 100% for new team games.
- Pickup and DNF earn the minimum configured points; unplayed stays pending.
  Missing net inputs are never a zero handicap.
- Explicit game handicap rules leave unmarked legacy results unchanged. New UI
  net games default to full CH. A selected SO subtracts the lowest full CH in
  the entire saved playing group, never a match pair or competition team.
- Starting holes are shared round setup, not per-game writes. A Nassau without
  the turn press keeps printed Front and Back membership, in actual circuit
  order; with `turnPress`, Front and Back are the group's first and second nine
  from its starting hole. Details are in `docs/game-rules.md`.

## Leaderboards

- Order by saved server game points, never drafts or projected totals. Mixed
  progress is provisional and shows holes played.
- Equal points share a position, with no tie-break. Unplayed or unavailable
  golfers are never ranked as zero points.
- Team games rank teams, never an individual fallback. Never imply finalization.

## Competition teams

- Explicit per round and game, separate from playing groups. Full teams include
  every round golfer exactly once.
- Each hole counts the best one of two, both of two, or best two of four net
  point contributions. Wait for every teammate's saved entry. Never infer
  partners or copy conceded scores.
- After an unscored roster change, stale assignments stay visible but give no
  team results until repaired. An unchanged stale peer game may be kept while
  another is repaired. Legacy individual definitions stay valid.
- Remove artificial golfer, team and group-count ceilings, not safeguards: team
  sizes 2 or 4, playing groups of at most four, at least one event golfer, and
  separate round and game budgets.

## Overall standings

- An optional setup competition covering every configured round dynamically.
- Stableford sums one selected game's actual points per round, with explicit
  team-member credit.
- Stroke play ranks cumulative relative-to-par on numeric holes, gross or net
  with captured inputs. Pickup or DNF invalidates a stroke total; never invent a
  penalty.
- In a legacy setup request, an undefined competition keeps saved settings and
  explicit `null` disables it.
- Deleting a round's selected Stableford game drops that round's binding in
  the same game save; the round then counts as not configured.
- Admitted active-event viewers may read it. Reads stay bounded, quota-charged
  per round and check consistent event and access revisions. Archives stay
  owner-only.

## Estimated round differentials

- Server-derived for completed numeric 18-hole cards only, with captured
  personal or default tee ratings, full CH and allocation.
- Net-double-bogey caps change only the derived adjusted gross, never raw
  strokes, captures, standings or index history.
- Label them estimates with PCC 0, not official GHIN results or postings. Never
  guess nine-hole WHS expected-score parts or call incomplete scores official.
- Keep missing scores, pickup, DNF, NH, missing ratings or allocation and unsafe
  arithmetic explicit. Public summaries allowlist derived values, without
  observation metadata.
- Contracts keep missing-state reasons, but cells show only `—`, with no per-row
  explanation.
- Headings are "Adj. Gross" and "Est. Diff." ("A.G" and "E.D" when narrow), with
  full accessible column names.
- Round and individual differential sections start collapsed, so they do not
  push the main scorecards down.
