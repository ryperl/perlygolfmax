# Perly Golf Max contributor instructions

## Public repository safety

- Commit fictional demo data only. Never commit real trip details, names,
  handicaps, emails, scores, credentials, account identifiers, or corporate feeds.
- Keep local `.npmrc` and environment files ignored. The lockfile must use only
  public npm URLs with integrity hashes; run `npm run check:lockfile`.
- Install through the approved local feed when required. After dependency
  updates, run `npm run lockfile:public` and inspect the diff. URL normalization
  does not establish public provenance; never introduce internal packages.
  GitHub CI must use public npm without corporate credentials.
- Do not add deployment, cloud infrastructure, authentication, business rules,
  or score synchronization without an explicit scope decision.

## Module boundaries

- `src/domain/`: readonly TypeScript models; no React, fixtures, browser APIs,
  or infrastructure dependencies. Do not invent unfinished scoring contracts.
- `src/demo/`: explicitly fictional fixtures importing domain models only.
- `src/contracts/`: runtime network validation shared by client and API; no UI
  or provider SDK dependencies.
- `src/client/`: browser identity/API adapters, composed by `src/app/`.
- `api/src/`: separate Functions workspace; JWT trust, concrete event storage
  and request limits. Import shared domain/contracts, never UI or fixtures.
- `src/features/<feature>/`: cohesive UI and co-located tests. Receive data via
  typed props; import another feature only through its public `index.ts`.
  Stateful workflow controllers may receive injected typed client interfaces;
  app constructs adapters, and features never construct identity/browser SDKs.
- `src/app/`: composition root, navigation, global presentation. This layer
  wires fixtures into feature views, never the reverse.
- `src/test/`: test setup only. Browser smoke tests belong in `tests/smoke/`.
- Keep exports explicit, dependencies downward, and files responsibility-focused.
  Avoid generic repositories/services or placeholder modules for future features.

## Code readability

Write for a person reading the code for the first time, not only for agents.
Much existing code is very dense; improve the code you touch, gradually.

- One decision per line. Never stack ternaries; use early returns or a small
  named function instead (for example `submitLabel()` returning a label).
- Name things. Pull long inline expressions, conditions and magic numbers into
  named helpers or constants (`removedSoFar(job)`, `spacingMs: 6_500`).
- Keep functions single-purpose and short. Split a long function into a
  coordinator and named steps rather than adding another branch.
- Keep lines under about 120 characters. Do not chain several statements on one
  line, and avoid comma-joined declarations such as `const a = 1, b = 2`.
- Comment why, not what: the rule, limit, race or compatibility concern that
  makes the code look the way it does. Add a short doc comment to exported
  types, hooks and functions whose purpose is not obvious from the name.
- Prefer plain control flow (`if`, `for`) over clever expressions when both
  work. Readable beats short.
- Tests follow the same rules: a test name says what must be true, and long
  set-up gets a helper or a one-line comment explaining the scenario.
- Tidy only what you are already changing. Do not mass-reformat files or mix
  large style-only rewrites into a behavior change; propose those separately.

## Implementation and verification

- Preserve strict TypeScript, readonly inputs, semantic HTML, keyboard access,
  visible focus, and narrow-screen layout. No `any` or unchecked type assertions.
- Use theme variables for component colors. Keep UI copy honest about demo,
  persistence, synchronization, sign-in, and offline behavior.
- Reuse round-theme accents in configured round order, not date-sorted order.
  Scope the selected tone over round views, not only their picker, and use
  round tokens for contextual selections/rails. Do not override global accent
  tokens: save actions, status feedback and golf score marks keep their meaning.
  Keep score fields neutral, status colors semantic and round names visible;
  verify light/dark text contrast and never use color as the only identifier.
- Keep public views compact and informative: remove redundant metrics and
  routine explanatory text. Prefer small inline SVGs for familiar meaning,
  retaining accessible labels and essential state/error explanations.
- Keep recovery actionable for the user's role; never ask players to update
  APIs, repair deployment settings or manage retry IDs. Preserve drafts and
  distinguish unconfirmed writes. Log safe operation/error/correlation fields
  through existing developer telemetry, never scores, identities or secrets.
- Shape network reads for their display purpose. Use explicit allowlisted
  summary contracts instead of sending full scorecards, captures or editing
  context to simple public views. Preserve server authority, exact money,
  freshness, coherent snapshots, compatibility and distributed request budgets.
- Add co-located success and edge-case tests for each changed component/module.
- Run `npm run check:lockfile`, `npm run typecheck`, `npm run lint`, `npm test`,
  `npm run build`, and `npm run test:smoke`; inspect individual suite outcomes.
- If adding offline behavior later, define private-data caching, update handling,
  and storage/synchronization semantics explicitly before adding a service worker.
- Scoring is online-only. First saved
  scores lock setup inputs; preserve atomic score/audit/grant checks, explicit
  unplayed/pickup/DNF and incomplete totals. Do not infer admission, offline
  durability, team rules or permission to unlock scored rounds.
  `X7` preserves a pickup's reported seven in recorded totals, but never makes
  that hole a completed numeric score. Blank shorthand stays unplayed.
- Keep limits effective across instances; fail closed on missing configuration
  or limit-store failure. CORS and Functions keys are not user authentication.
- Read `docs/operations.md` before identity, infrastructure, deployment or
  recovery changes. Preserve existing SWA/DNS and identity/data continuity;
  IaC scaffolding and execution require their separate approvals.

## Area rules

Detailed rules live in `.github/instructions/`, one file per area. Copilot and
Claude Code (through the `.claude/rules` link) load each file only when a
matching file is in play. Read the relevant file before changing an area it
covers, even from a shared file its globs miss.

- `access.instructions.md`: Access, archives and public scoring.
- `catalogs-handicaps.instructions.md`: Catalogs, handicaps, tees and corrections.
- `score-entry.instructions.md`: Score entry and scorecards.
- `results.instructions.md`: Stableford, handicap rules, standings, teams and differentials.
- `stroke-games.instructions.md`: Ball Drop, Skins, Stroke Play and Nassau.
- `wolf.instructions.md`: Wolf.
- `dots.instructions.md`: Dots.
- `nines-sixes.instructions.md`: Nines and Sixes.
- `churchie.instructions.md`: Churchie.
- `money.instructions.md`: Settlement, purse, KP and event-wide skins.
- `event-setup.instructions.md`: Event setup, dates and schedule.
- `api-operations.instructions.md`: API hosting and operations.
