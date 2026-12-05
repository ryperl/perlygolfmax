---
applyTo: "src/features/scoring/**,**/scoring.ts,api/src/scoring/handlers.ts,api/src/scoring/store.ts,api/src/scoring/lock.ts,**/lean-round-scores*,**/round-navigation*,**/score-location*,**/round-context*"
paths:
  - "src/features/scoring/**"
  - "**/scoring.ts"
  - "api/src/scoring/handlers.ts"
  - "api/src/scoring/store.ts"
  - "api/src/scoring/lock.ts"
  - "**/lean-round-scores*"
  - "**/round-navigation*"
  - "**/score-location*"
  - "**/round-context*"
---

# Score entry and scorecards

## Transport and scorecards

- Routine scoring uses the versioned lean transport, not eager award evidence.
  Keep transmitted numbers authoritative, strict coherence validation and
  immutable backend audits.
- No mobile audit or evidence panels and no public history access. Explicit
  legacy and investigation reads stay compatible.
- Present golfer scores as hole-ordered scorecards, not audit records.
- Show one net money amount per golfer, with optional calculation details.
- Combine standings only for an authoritative explicit Wolf and Dots link, never
  unrelated games or foursomes. Keep pending, unavailable and points-only
  states.

## Entry screen

- Keep entry focused without opening the keyboard. Show round navigation, with
  its buttons below the styled Round picker.
- Reserve space for save and discard feedback; never insert controls above the
  fields while drafting. Discard clears all local round drafts, never saved
  scores.
- Block round switching while foreground requests or local score or game edits
  are pending.
- One Save & Next action, with Refresh below it; Refresh never saves. Keep the
  toolbar Refresh in scorecards, games, leaderboard and recovery states.
- Avoid repeated static public disclaimers; keep actionable errors and unsaved
  or save feedback. Prefer a compact accessible indicator or count to routine
  status boxes. No-op blanks never claim Saved.
- Common Dots and Churchie entry uses 44px touch choices and steppers, without a
  keyboard. Keep custom or invalid count drafts, explicit saves, retries and
  focus.

## Header

- Show subtle CH with the applicable authoritative SO, such as `CH 4, SO 1`. SO
  is the total relative handicap, not this hole's strokes. Keep labels generic
  and the existing rule scope.
- Mark this hole's strokes beside each golfer: a dot per stroke from each saved
  net game, so its own handicap rule applies. Use transmitted `strokesReceived`
  where a result sends it; Wolf's transmitted game handicap; and, for Nassau and
  Match Play, the shared `nassauMatchHandicaps` rule per match. When games or
  matches disagree or an input is unavailable, name each one, and each match
  by its opposing side. A golfer in a game with no result or ledger for them is
  unavailable, never skipped. Gross games and scratch holes show nothing. Add no
  reads for it.
- After saving, show gross progress against personal par, such as `Thru 6 +2`,
  `E` or `-2`. Count only acknowledged numeric holes; missing, pickup, X7 and
  DNF never count as par or turn the total into "Incomplete". Keep overall
  completeness separate, no scores distinct from even par, drafts out, and add
  no reads just for this.

## Navigation and resume

- Persist only allowlisted public scoring navigation: version, event, round,
  group, hole and view. Never scores, drafts, credentials or identities.
- A cold start or return to the foreground reads fresh server data and keeps
  the place. Surface storage failures and stale selections.
- Advance only after Save & Next is acknowledged; a failure stays pending on the
  same hole.
- URL updates within a round never focus the main page or scroll entry back to
  the landing header.
- Each playing group captures its starting hole; legacy groups use the first
  captured layout hole. Arrows wrap without saving. Save & Next follows one
  circuit, then opens the cards, with no formal finalization.
- Keep remembered places and scored setup locks, treating explicit legacy
  defaults as unchanged.
