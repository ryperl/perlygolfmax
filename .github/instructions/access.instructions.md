---
applyTo: "src/app/**,src/client/**,api/src/functions.ts,api/src/identity*,api/src/event-access*,**/*admission*,src/features/admission/**,**/*access*,src/features/test-access/**,**/*quick-round*,src/features/quick-round/**,**/*event-administration*,src/features/event-administration/**,**/*invitation*,src/features/trip/**,src/features/event-trip/**"
paths:
  - "src/app/**"
  - "src/client/**"
  - "api/src/functions.ts"
  - "api/src/identity*"
  - "api/src/event-access*"
  - "**/*admission*"
  - "src/features/admission/**"
  - "**/*access*"
  - "src/features/test-access/**"
  - "**/*quick-round*"
  - "src/features/quick-round/**"
  - "**/*event-administration*"
  - "src/features/event-administration/**"
  - "**/*invitation*"
  - "src/features/trip/**"
  - "src/features/event-trip/**"
---

# Access, archives and public scoring

- Signing in is not event admission. Every operation verifies the access token,
  stored object permissions, and whether the grant is the owner's or the global
  creator's.

## Public access

An explicit product decision:

- Any visitor, with no account or link, may read every active event's rosters,
  cards, standings and purse amounts, and score any saved group.
- Public roster and group views show only a scalar current or captured HI, or
  explicit NH. No observation or history metadata, audits, archives, catalogs or
  management writes. Legacy private projections keep their narrower index rules.
- Keep organizer sign-in separate.
- Public audits use a distinct unverified public-event actor, never a fake
  account or owner row.
- Public scoring keeps event and card concurrency checks, locks, idempotency
  and the shared request budgets.

## Quick rounds

- New Quick rounds allow anonymous creation and collaborative setup and game
  editing, including several playing groups. Gate these writes on the stored
  Quick-round policy, never a client flag, fake owner or member row.
- General setup of ordinary events stays protected (the public game setup
  below is a separate, narrow exception).
- Publish only allowlisted course selections and player names with scalar HI or
  NH. Full catalogs and history stay private.
- Also publish, read-only, the name and settings of saved game templates their
  owner marked usable in Quick rounds, never the owner or revisions (see
  `docs/operations.md`).
- Keep one round with shared game validation and capabilities. Hide incomplete
  creations from discovery.
- Keep the whole-round capture and lock at the first score, drafts and
  confirmed saves after failures, and explicit conflict review.
- Nothing else is granted publicly: no catalog writes (except create-only
  players and the Quick round HI fix, see the catalogs rules), other
  corrections, purse or KP administration, archived-data reads, restore, delete
  or general organizer privileges.
- Any visitor may archive a ready active Quick round after confirmation, with
  the exact event revision, an immutable public-event receipt, a stable retry
  identity and the request budgets. Every saved score, capture and history entry
  is kept.

## Archives

- Ordinary archived events are owner-only. Ordinary archive and restore check
  both the event and owner-grant revisions.
- The bootstrapped organizer may also list ready Quick-round archive summaries
  and restore them under their stored policy, never through public routes.
- Permanent delete:
  - Only the bootstrapped organizer may delete an archived event; ordinary
    events also need current owner authority.
  - Require exact-name confirmation and a conditional claim, then run a
    resumable, fenced cleanup of all event-owned data and locators.
  - Never delete shared catalogs or unrelated events, report partial cleanup as
    success, or let old or delayed writes recreate data.
  - Keep only the minimal technical tombstone needed for safe recovery. Pending
    or completed tombstones must not break public discovery of other events:
    keep its unavailable-event contract, paging and direct-access denial.
  - No automatic retention or provider backup or log erasure is implied.

## Public game setup before scoring

- In ordinary active events, the public may set up Dots, new Wolf and enabled
  Churchie games before scoring, and nothing else.
- Check old and new game scope, unchanged protected peers, actual saved groups,
  version and setup locks. Deleting follows the same scope: only those games,
  only before scoring. Quick-round scorers may delete any game at any time.
- No legacy Wolf conversion, protected game-ID conversion, owner promotion,
  general setup, catalog, Ball Drop administration, purse or archive authority.
- Old tester projections stay unchanged, without internal ledgers or
  declarations.

## Legacy account players

- Approved account players may view all active events. They score only their
  bound golfer's saved playing group per round, never competition teams or
  other events.
- Admission needs a private expiring link, an explicit claim, and owner
  verification and approval.
- Revalidate member, binding and published-admission proofs; discovery indexes
  alone are not authority.
- Keep player roles in score transactions; never promote a player to owner.
- Keep global catalogs, raw HI observations, audit identities and management
  endpoints protected. Publish derived playing handicaps where read-only net
  results need them.
- Clear raw invitation secrets after claim, logout or expiry. Never log them.

## Legacy tester links

- A separate seven-day capability for one event. Holders may view its round
  scorecards and score any of its groups, nothing else: no global events or
  catalogs, purse, history, raw indexes or management.
- Owner creation and revocation stay JWT-protected. Validate digest, expiry,
  revocation and the conditional grant revision.
- Record a distinct shared tester-link score actor with explicit tester
  permissions, never the owner role or individual attribution.
- The secret lives only in the URL fragment or authorization header: no logs,
  no application persistence.
- Clear private views and drafts when access ends or changes. Archives deny
  tester access. Keep legacy one-day expiries.
- Explicit owner renewal keeps the URL, digest and creation time, and expires
  seven days after the server's `renewedAt`. A retry never extends twice. Never
  renew on reads or reactivate revoked or archived grants. Keep conditional
  event, owner and link checks and expiry audit receipts.
- Keep old API and audit compatibility, but old UI links open the public event
  and discard the secret. Revoking a legacy link cannot disable the separate
  public access.

## Trip tabs

- Main trip tabs use the explicitly selected saved event, never a demo
  fallback. Fictional views stay under Preview.
- Clear the private selection on sign-out. Server access checks stay
  independent of navigation and catalog rights.
