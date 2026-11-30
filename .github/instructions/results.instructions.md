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

These rules load only for matching files. The repository-wide rules in
`.github/copilot-instructions.md` always apply as well.

- Stableford results are server-derived from raw strokes and captured round
  inputs. Games have versioned/audited editable points and net allowance
  (individual default 95%, new team default 100%); never rewrite strokes or
  silently use current global indices.
  Pickup/DNF award minimum configured points; unplayed remains pending.
  Missing net inputs are unavailable, never a zero handicap.
- Explicit game handicap rules preserve unmarked legacy results. New UI net
  games default full CH (Stableford retains configured allowance); selected SO
  subtracts the lowest full CH in the entire saved playing group, not a match
  pair or competition team. Specials/calls remain personal gross. Starts are
  shared round setup, not per-game writes; new Nassau retains printed Front/Back
  membership in actual circuit order. Require negotiated markers and
  fail-before-mutation compatibility. See `docs/game-rules.md`.
- Estimated round differentials are server-derived for completed numeric
  18-hole cards only, using captured personal/default tee ratings, full CH and
  allocation. Net-double-bogey caps affect derived adjusted gross only; never
  raw strokes, captures, standings or index history. Label PCC 0 and estimate,
  not official GHIN or posting. Keep missing, pickup/DNF, NH, missing ratings/
  allocation and unsafe arithmetic explicit; never guess nine-hole WHS
  expected-score components or claim incomplete scores are official results.
  Public summaries allowlist derived values without observation metadata.
  Keep missing-state reasons in contracts, but show only — in differential
  cells, without per-row explanations. Use Adj. Gross / Est. Diff. headings
  and A.G / E.D in narrow containers, retaining full accessible column names.
  Keep round and individual differential sections collapsed by default so
  optional summaries do not push the primary scorecards down the page.
- Leaderboards order saved server game points, not local drafts or projected
  totals. Mixed progress is provisional with holes shown. Equal points share
  positions without a tie-break; unplayed/unavailable golfers are not ranked
  as zero-point scores. Team games rank teams, never individual fallback.
  Do not imply round finalization.
- Competition teams are explicit per round/game, separate from playing groups.
  Require every round golfer exactly once in full teams; count best one of two,
  both of two, or best two of four net point contributions per hole. Wait for
  every teammate's saved entry. Never infer partners or copy conceded scores.
  Stale assignments after an unscored roster change remain visible but produce
  no team results until repaired; unchanged stale peer games may be retained
  while another game is repaired. Keep legacy individual definitions valid.
  Remove artificial golfer/team/group-count ceilings, not safeguards. Keep
  team sizes 2/4, playing groups max4, min1 event golfer and separate round/game
  budgets. Bounded staged writes publish immutable fragments atomically;
  legacy inline data stays readable. Digest-bound read pages must never be
  mixed or exposed partially. Retain progress across quota waits; abort safely.
- Overall standings are an optional setup competition covering every configured
  round dynamically. Stableford sums one selected game's actual points per round;
  team-member credit is explicit. Stroke play ranks cumulative relative-to-par
  on numeric holes, gross/net with captured inputs; pickup/DNF invalidates a
  valid stroke total, never invent a penalty. Keep pending/unavailable distinct.
  Undefined competition in a legacy setup request preserves saved settings;
  explicit null disables. Overall reads allow admitted active-event viewers,
  remain bounded, quota-charged per round and check consistent event/access
  revisions. Archives remain owner-only. No finalization.
