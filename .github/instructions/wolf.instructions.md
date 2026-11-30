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

These rules load only for matching files. The repository-wide rules in
`.github/copilot-instructions.md` always apply as well.

- Legacy Wolf version 1 uses explicit foursome order and group starting hole,
  best ball and net
  off lowest captured CH. Partnered wins/losses transfer +/-2 each; Blind Wolf
  (after drives) transfers +/-6 versus +/-2 each; pre-drive PIG +/-9 versus +/-3
  each. Signed balance ranks, zero sum per hole; ties zero/no carry. No second
  settlement or per-dot cash rate. Preserve saved choices, server-marked late
  recovery and honest honor-system timing. Nassau/Wolf setup locks after first
  score; unchanged peers survive other edits. Store declarations on canonical
  group-first cards through conditional saves, preserve raw-only extras and
  require authoritative supported kinds. Legacy testers cannot see or author
  these match ledgers/declarations. Ordinary score transports stay 4 KiB;
  dedicated declaration parts reuse 12 KiB staging and immutable fragments.
- New Wolf is version 2, never an automatic conversion of saved version 1.
  Partnered High/Low each earns 1 per winning teammate, no deductions/carry.
  Solo Blind Wolf earns 2 per winning-side player; PIG earns 3. No opponent-count
  multiplier. Use the actual playing circuit and captured personal inputs.
  Lowest combined Wolf plus explicitly linked prefix specials chooses both
  final played holes after 16/7 in 18/9 holes. Persist the pre-write candidate
  receipt, use the next printed rotation for ties, and preserve the chosen Wolf
  after final holes start even when earlier corrections change standings.
  Put Wolf declaration before scores with name-only partner options. Remind
  who still needs a solo Wolf/PIG using acknowledged choices only; never block
  play or override comeback selection to enforce the reminder.
  New first-tee-order games choose First/Second/Third/Fourth Wolf in entry at
  the group's saved starting hole before declaration; never in setup. Store one
  immutable canonical card receipt, retain raw-only edits/clears/retries, mark
  late recovery on the server, and keep missing order pending without blocking
  raw scores. Unmarked saved orders and comeback proofs stay unchanged.
  Require `wolfOrders=1`/`wolfOrderVersion: 1` before affected reads/publications.
