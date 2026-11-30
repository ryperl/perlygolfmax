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

These rules load only for matching files. The repository-wide rules in
`.github/copilot-instructions.md` always apply as well.

- Identity sign-in is not event admission. Verify access tokens, authoritative
  object permissions and owner-versus-global-creator grants on every operation.
- Keep ordinary archived events owner-only. Ordinary archive/restore must
  conditionally check both event and owner-grant revisions. The bootstrapped
  organizer may separately list ready Quick-round archive summaries and restore
  them under their authoritative stored policy, never through public routes or
  fabricated ownership. Only that organizer may permanently delete an archived
  event; ordinary events also require current owner authority. Require exact-name
  confirmation and a conditional claim before resumable fenced cleanup of all
  event-owned data/locators. Never delete shared catalogs or unrelated events,
  acknowledge partial cleanup as success, or allow old/delayed writes to recreate
  data. Retain only the minimal technical tombstone needed for safe recovery.
  Pending/completed tombstones must not poison unrelated public discovery;
  preserve its unavailable-event contract, paging and direct-access denial.
  No automatic retention or provider backup/log erasure is implied.
- Public app access is an explicit product decision: any visitor may read all
  active events/rosters/cards/standings/purse amounts and score any saved group,
  without accounts or links. Public roster/group displays may publish only the
  scalar current/captured HI or explicit NH, never observation/history metadata,
  audits, archives, catalogs or management writes. Legacy private projections
  retain their narrower index restrictions. Keep organizer sign-in separate. Public
  audits use a distinct unverified public-event actor, never a fake account or
  owner row. Preserve event/card concurrency, locks, idempotency and shared
  durable site/event request budgets.
- New Quick rounds explicitly allow anonymous creation and collaborative
  setup/game editing, including multiple playing groups. Gate these writes on
  the authoritative stored Quick-round policy, never a client flag, fake owner
  or member row. General ordinary-event setup stays protected; narrow public
  pre-scoring internal-game configuration is separately allowed below.
  Publish only allowlisted
  course selections and player name/scalar HI/NH; full catalogs/history remain
  private. Keep one round, shared game validation/capabilities, conditional
  event checks, immutable retry/audit receipts, staged transports and durable
  site/event budgets. Hide incomplete creations from discovery. Preserve
  first-score whole-round captures and locks, drafts/confirmed saves on failures,
  and explicit conflict review. Except create-only players above, no public
  catalog writes, corrections, purse/KP
  administration, archived-data reads, restore/delete or general organizer
  privileges are granted. Any visitor may archive a ready active Quick round
  after confirmation: exact event revision, immutable public-event receipt,
  stable retry identity and durable site/event budgets. Keep all saved scores,
  captures and history; ordinary event archive/restore stays owner-protected.
- Legacy approved account players may view all active events and score only
  their bound
  golfer's saved playing group per round, never competition teams or other
  events. Admission requires private expiring link, explicit claim and owner
  verification/approval. Revalidate member/binding/published-admission proofs;
  discovery indices alone are not authority. Preserve player roles in score
  transactions; never promote them to owner. Keep global catalogs, raw Handicap
  Index observations, audit identities and management endpoints protected.
  Publish derived playing handicaps where readonly net results need them.
  Clear raw invitation secrets after claim/logout/expiry; never log them.
- Legacy tester links are separate seven-day event-scoped capabilities.
  Holders may view round scorecards and score any group in that event only;
  never global events/catalogs, purse, history, raw indices or management.
  Owner creation/revocation stays JWT-protected. Validate digest/expiry/revocation
  and conditional grant revisions; never fabricate a tenant/object identity.
  Record a distinct shared tester-link score actor and explicit tester
  permissions, not owner role or individual attribution. Keep secrets in the
  URL fragment/authorization header only; no logs or application persistence.
  Clear private views/drafts on access end/change. Archives deny tester access.
  Preserve legacy one-day expiries. Explicit owner renewal retains the same
  URL/digest/creation time and expires seven days from server renewedAt; retries
  must not extend twice. Never renew on reads or reactivate revoked/archived
  grants. Keep conditional event/owner/link checks and expiry audit receipts.
  Retain old API/audit compatibility, but old UI links open the public event and
  discard secrets. Revoking a legacy link cannot disable separate public access.
- Public pre-scoring internal-game setup in ordinary active events is explicitly
  allowed for Dots, new Wolf and enabled Churchie only. Check both old/new game
  scope, unchanged protected peers, actual saved groups, version and setup locks.
  No legacy Wolf conversion, protected game-ID conversion, owner promotion,
  general setup, catalog, Ball Drop administration, purse or archive authority.
  Keep old tester projections unchanged and omit internal ledgers/declarations.
- Main trip tabs use the explicitly selected saved event, never demo fallback.
  Keep fictional views under Preview, clear private selection on sign-out and
  preserve server access checks independently of navigation or catalog rights.
