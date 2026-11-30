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

These rules load only for matching files. The repository-wide rules in
`.github/copilot-instructions.md` always apply as well.

- Routine scoring uses the versioned lean transport, not eager award evidence.
  Preserve transmitted numerical authority, strict coherence validation and
  immutable backend audits. Do not mount mobile audit/evidence panels or grant
  public history access; explicit legacy/investigation reads stay compatible.
  Show one net money amount per golfer, with optional calculation details.
  Combine standings only for an authoritative explicit Wolf/Dots link, never
  unrelated games or foursomes; retain pending/unavailable/points-only states.
  Common Dots/Churchie entry uses 44px touch choices/steppers without a keyboard.
  Preserve custom/invalid count drafts, explicit saves, retries and focus.
- Persist only allowlisted public scoring navigation: version/event/round/group/
  hole/view. No scores, drafts, credentials or identities in that record.
  Cold/foreground resume reads fresh server data without resetting place.
  Advance only after acknowledged Save & Next; failures stay pending on the
  same hole. Surface storage failures/stale selections. Intra-round URL updates
  must not focus the main page or scroll entry back to the landing header.
- Score-entry headers show subtle CH and applicable authoritative off-low SO
  together, such as CH 4, SO 1; SO is total relative handicap, not hole strokes.
  Keep unavailable distinct from zero, labels generic and existing rule scope.
  Show saved numeric gross-to-personal-par progress afterward, such as
  Thru 6 +2/E/-2. Count only acknowledged numeric holes; missing,
  pickup/X7/DNF never count as par or replace the running total with Incomplete.
  Keep overall completeness separate, no-scores distinct from even par,
  drafts out of saved summaries and no new reads merely for this display.
- Present golfer scores as hole-ordered scorecards, not audit records. Keep
  operation IDs, actor GUIDs, revisions and raw timestamps out of player
  entry/view screens; preserve backend audit and conditional-save safeguards.
- Keep score entry focused without opening the keyboard: show round navigation,
  reserve save/discard feedback space, and never insert controls above fields
  when drafting. Discard clears all local round drafts, never saved scores.
  Keep navigation buttons below the styled Round picker; block switching while
  foreground requests or local score/game edits are pending. Avoid repeated static
  public disclaimers; retain actionable errors and unsaved/save feedback.
  Use a compact accessible indicator/count rather than routine success/status
  boxes. Only acknowledged writes claim Saved; no-op blanks do not.
  Entry has one Save & Next action with Refresh below it; Refresh never saves.
  Keep toolbar Refresh available in scorecards/games/leaderboard and recovery states.
- Each playing group captures its starting hole; legacy omission uses the first
  captured layout hole. Arrows wrap without saving. Save & Next follows one
  circuit then opens cards, not formal finalization. Preserve remembered places
  and scored setup locks, treating explicit legacy defaults as unchanged.
