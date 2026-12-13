# Perly Golf Max contributor instructions

## Public repository safety

- Commit fictional demo data only. Never commit real trip details, names,
  handicaps, emails, scores, credentials, account identifiers, or corporate
  feeds.
- Keep local `.npmrc` and environment files ignored. The lockfile must use only
  public npm URLs with integrity hashes; run `npm run check:lockfile`.
- Install through the approved local feed when required. After dependency
  updates, run `npm run lockfile:public` and inspect the diff. URL normalization
  does not establish public provenance; never introduce internal packages.
  GitHub CI must use public npm without corporate credentials.
- Do not add deployment, cloud infrastructure, authentication, business rules,
  or score synchronization without an explicit scope decision.

## Module boundaries

- `src/domain/`: readonly TypeScript models. No React, fixtures, browser APIs or
  infrastructure dependencies. Do not invent unfinished scoring contracts.
- `src/demo/`: explicitly fictional fixtures that import domain models only.
- `src/contracts/`: runtime network validation shared by client and API. No UI
  or provider SDK dependencies.
- `src/client/`: browser identity and API adapters, composed by `src/app/`.
- `api/src/`: separate Functions workspace for JWT trust, concrete event storage
  and request limits. Imports shared domain and contracts, never UI or fixtures.
- `src/features/<feature>/`: cohesive UI with co-located tests.
  - Features receive data through typed props.
  - A feature imports another feature only through its public `index.ts`.
  - Stateful workflow controllers may receive injected, typed client interfaces.
    The app constructs adapters; features never construct identity or browser
    SDKs.
- `src/app/`: composition root, navigation and global presentation. This layer
  wires fixtures into feature views, never the reverse.
- `src/test/`: test setup only. Browser smoke tests belong in `tests/smoke/`.
- Keep exports explicit, dependencies downward, and files
  responsibility-focused. Avoid generic repositories or services, and
  placeholder modules for future features.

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

## Terms

- **HI** Handicap Index, **NH** explicit no handicap, **CH** Course Handicap,
  **SO** strokes off the lowest CH in the whole saved playing group.
- **Pickup**, **X7**, **DNF**: unfinished holes. `X7` keeps a pickup's reported
  seven in recorded totals but is never a completed numeric score. Blank
  shorthand stays unplayed.
- **Canonical group-first card**: the group's first golfer's card, which holds
  group-wide receipts.
- **Raw-only save**: strokes without declarations or specials, for example from
  an older client. It keeps the saved extras.

## UI

- Preserve strict TypeScript, readonly inputs, semantic HTML, keyboard access,
  visible focus, and narrow-screen layout. No `any` or unchecked type
  assertions.
- Use theme variables for component colors. Keep UI copy honest about demo,
  persistence, synchronization, sign-in, and offline behavior.
- Round theme accents follow configured round order, not date order. Apply the
  selected round's tone across its views, and use round tokens for contextual
  selections and rails.
- Never override global accent tokens: save actions, status feedback and score
  marks keep their meaning. Keep score fields neutral, status colors semantic,
  round names visible and light and dark contrast checked. Color is never the
  only identifier.
- Keep public views compact: no redundant metrics or routine explanatory text.
  Prefer small inline SVGs with accessible labels; keep essential state and
  error explanations.
- Keep recovery actionable for the user's role. Never ask players to update
  APIs, repair deployment settings or manage retry IDs.
- Preserve drafts. Distinguish unconfirmed writes; only an acknowledged write
  claims "Saved".
- Log only safe operation, error and correlation fields through the existing
  developer telemetry. Never scores, identities or secrets.

## Shared rules

Every area relies on these; area files do not repeat them.

### Authority and writes

- Authority comes from verified grants and stored policy, never a client flag.
  Never fabricate an owner, account, member row, tenant or object identity.
  CORS and Functions keys are not user authentication.
- Score, setup, game, declaration, correction, purse, KP, archive and grant
  writes are conditional on the revisions they depend on (event, card, game or
  grant). Conflicts go to explicit review, never a silent overwrite.
- Their retries are idempotent, with a stable retry identity bound to the
  payload, and each accepted write records an immutable audit receipt.
- Keep operation IDs, actor GUIDs, revisions and raw timestamps off player
  screens.
- Never rewrite raw cards, captured inputs or original receipts. Corrections
  add input revisions and recompute derived results.
- Keep the durable site and event request budgets that reads and writes are
  charged to. Limits
  hold across instances and fail closed on missing configuration or a
  limit-store failure.
- Ordinary score transports stay within 4 KiB, including legacy Churchie
  version 1 and 2 extras. Setup, game and purse transports, and dedicated
  declaration parts, use 12 KiB staging. Bounded staged writes publish immutable
  fragments atomically. Legacy inline data stays readable.
- Never mix digest-bound read pages or expose them partially. Keep progress
  across quota waits and abort safely.

### Versions and older clients

- Versioned rules are negotiated: a request marker (such as `nines=2`) plus an
  advertised API capability.
- An older client gets HTTP 426 before any mutation for anything it cannot
  represent, never alternate totals or lost drafts. Unaffected rounds read as
  before.
- Saved definitions without a marker keep their original rules. Never silently
  rescore, convert or migrate them.
- The UI disables what the API does not advertise; never infer backend support
  from a frontend default. Unknown flag values fail closed.
- Decoders validate markers and keep transmitted numbers, never a local recount.

### Scoring and results

- Scoring is online-only. Do not infer admission, offline durability, team
  rules or permission to unlock scored rounds.
- The first saved score captures the round inputs and locks setup. Score, audit
  and grant checks stay atomic. Money games keep their stake, specials, Sweep
  and handicap rules editable; golfers, order and group stay locked. Nassau and
  Match Play sides may change within their group, and earned Wolf, Sixes,
  rotating Dots and Churchie version 3 their order (Option A: recalculate, keep
  records that no longer fit for review). See `changeAllowedAfterScoring`
  in `src/domain/game-money.ts`.
- Results come from acknowledged saved scores, never drafts or optimistic local
  totals.
- Keep pending, unavailable and zero distinct. Keep unplayed, pickup, DNF and
  incomplete totals explicit.
- Missing net inputs are unavailable, never scratch, zero or NH.
- New net games default to full captured CH, or SO when selected, on personal
  tees; Stableford keeps its configured allowance. Specials and calls are
  personal gross. See `docs/game-rules.md`.
- Nothing finalizes a round or event.
- Money is exact integer cents; users type dollars (`1`, `.50`). Amounts are
  planned pays and collects; the app never moves money.
- Any saved game may be deleted, before or after scoring, in one step. Its
  scorecard records stay stored and ignored. Linked Dots goes with its base
  game, an overall Stableford binding is dropped in the same save, and a purse
  prize from it stays saved as a missing source for repair. Deleting every game
  saves an empty list that keeps its revision. Deleting, and rounds keeping a
  deleted game's records or emptied by deletion, need `gameRemoval=1`; others
  get 426 `GAME_REMOVAL_CLIENT_UPDATE_REQUIRED` before any write.

### Partner order receipts

Approach-order Churchie v3, rotating Dots (versions 2 and 3), Sixes and
first-tee Wolf choose the P1–P4 order in score entry on the group's first played
hole. Tee-order Churchie v3 uses the saved player order and has no receipt.

- Save it once as a conditional, immutable receipt on the canonical group-first
  card, not as a setup edit.
- Missing order leaves results pending and raw scoring open.
- The server marks an order recovered after scoring as late.
- Raw-only saves, clears, corrections and retries never erase or reshuffle it.

### Network reads

- Shape reads for their display. Simple public views get allowlisted summary
  contracts, never full scorecards, captures or editing context.
- Preserve server authority, exact money, freshness, coherent snapshots,
  compatibility and request budgets.

## Verification

- Add co-located success and edge-case tests for each changed component or
  module.
- Run `npm run check:lockfile`, `npm run typecheck`, `npm run lint`, `npm test`,
  `npm run build`, and `npm run test:smoke`. Inspect each suite's outcome.
- Keep unit tests fast. `.test.ts` files run in node; one that needs browser
  APIs starts with `// @vitest-environment jsdom`. UI tests use `setupUser()`
  from `src/test/user-event.ts`. A test over 2 seconds is flagged: speed it up
  rather than raise its time limit. `npm run test:changed` runs only the tests
  your uncommitted changes affect.
- Before adding offline behavior, define private-data caching, update handling,
  and storage and synchronization semantics. Only then add a service worker.
- Read `docs/operations.md` before identity, infrastructure, deployment or
  recovery changes. Preserve existing SWA and DNS setup and identity and data
  continuity. IaC scaffolding and IaC execution each need their own approval.

## Area rules

Detailed rules live in `.github/instructions/<area>.instructions.md`. Copilot
and Claude Code (through the `.claude/rules` link) load a file only when a
matching file is in play. Read the relevant one before changing its area, even
from a shared file its globs miss. Areas: `access`, `api-operations`,
`catalogs-handicaps`, `churchie`, `dots`, `event-setup`, `money` (settlement,
purse, KP, event-wide skins), `nines-sixes`, `results` (Stableford, standings,
teams, differentials), `score-entry`, `stroke-games` (Ball Drop, Skins, Stroke
Play, Nassau) and `wolf`.

How each game is played is in `docs/game-rules.md`; read it before changing
game scoring.
