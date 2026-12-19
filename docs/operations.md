# Operational architecture and recovery

## Status and approval boundary

### User recovery and developer diagnostics

Players are not asked to update APIs, change infrastructure, repair credentials
or manually copy score drafts. System/capability failures keep drafts in the
current page; retry, in-app refresh and explicit conflict review remain available
when appropriate. Unconfirmed writes are never described as unsaved or successful
without acknowledgement. Signing in, selecting an active event and repairing
actual game-input conflicts remain legitimate user actions.

Functions handlers send failure/rejection logs through the existing host and
Application Insights integration. System failures retain the operation, safe
error classification/status, invocation reference and a validated dependency
request reference when available. They do not include tokens, request/response
bodies, scores, drafts, golfer names, private observations or raw error messages.
These operational traces are separate from immutable scoring/correction audits.

Developers can inspect the existing Log Analytics workspace:

```kql
AppTraces
| where TimeGenerated > ago(24h)
| where SeverityLevel >= 3
| where Message has_any("API request failed", "API failed", "administration failed")
| project TimeGenerated, OperationId, Message
| order by TimeGenerated desc
```

Use the logged invocation/dependency reference and `OperationId` to correlate
failures with `AppRequests`. The infrastructure source configures 30-day retention
and the existing host uses adaptive sampling with a two-item/second cap. This is
not a complete or immutable failure history; sampling can omit traces. No
retention, sampling, resource, role or application-setting change is implied.
Pure browser/network failures may never reach the API and are not claimed to
have a server trace. No private client-data cache or diagnostic upload endpoint
is added.

The footer version/build label comes from the package version and actual Git
revision at build time. Local modifications are explicitly marked `-local`.
Its timestamp is the build time, not a claim about deployment completion.

### Request-size configuration for test and future production

Set `FUNCTIONS_REQUEST_BODY_SIZE_LIMIT` to **12288 bytes (12 KiB)** on the
Functions host. The previous 4096-byte host limit rejected larger event setup
requests before the application handlers could enforce their own limits,
surfacing as HTTP 500 errors when adding rounds.

Keep this setting in the infrastructure source and verify its live value during
future production preparation; application-only deployments do not apply
infrastructure settings. Workspace, game and purse handlers retain their
12 KiB transport limits, as does the dedicated game-declaration score transport.
Ordinary endpoints retain 4 KiB limits, and larger
logical private writes still use bounded staging. Authentication, conditional
writes and durable request budgets remain required. Raising the host ceiling
does not authorize a larger endpoint payload or bypass application validation.
Production provisioning or settings changes still require separate approval.

The approved design is Static Web Apps (SWA) Free, Entra External ID hosted
email-code sign-in, a standalone Functions API and Table Storage. The production
planning allowance is roughly USD 15/month, not a quote or spending cap.

The repository implements public round scoring and a separate organizer
workspace. The public model was explicitly chosen: any internet visitor may
browse active rosters/events, change any group score, and view standings and
purse/winnings. This is not a private tournament or verified-player model.
Organizer sign-in, API handlers, bounded discovery and idempotent event creation
with atomic owner membership remain. Manual test verification
has exercised hosted customer sign-in, signed-in event loading and event
creation followed by a page reload. Runtime resource settings and narrow
role scopes have been read back after foundation creation. Those checks do not
prove all authorization, concurrency or recovery boundaries.
Saved owner round setup and online group-scoped player scoring are implemented.
Individual gross/net Stableford, explicit net team games and configurable point
tables are implemented. Optional overall standings are configured in event
setup: actual daily Stableford points with explicit member credit, or individual
gross/net stroke play. Private invitations support explicit claim, organizer
verification/approval and revocation. No owner appointment UI, payment transfers,
audit exports or backup job are shipped. Organizer
purse configuration and calculated individual winnings are implemented.
An unconfigured Events page says so explicitly, without fictional saved events.

Main navigation starts at Events. Opening a saved event binds Overview, Rounds
and The Group to the same explicit event ID in the URL. Their typed projections
use allowlisted active-event projections, not global catalog reads or synthetic
demo models. Organizer management still checks authoritative owner/catalog
grants. Legacy memberships/tester links are not prerequisites for public scoring.
Snapshot rounds/groups are not assumed finished just because scoring started.
The public scoring cursor persists in an allowlisted navigation-only localStorage
record; fresh server scores are read on cold launch/foreground return. Tokens,
scores and unsaved drafts are not persisted. Requests abort on source changes.
Missing selection, unavailable configuration, rejected access and service errors
never fall back to fictional data. The separate Preview is explicitly selected.

Further tenant, consent, role, resource, push and deployment changes require the
relevant scope approval. The production frontend deployment workflow is
unchanged. The separate test workflow publishes validated frontend/API
artifacts, never infrastructure or production, and does not enable the API.
The test frontend publication waits for API deployment/readiness. This
intentionally trades deployment parallelism for compatibility: newly exposed
initial-index and setup-refresh controls must not reach older handlers that
ignore or lack their request contract.

Hosted browser checks use the official Playwright image with preinstalled
Chromium/WebKit and OS dependencies, pinned by version and immutable digest.
Keep both workflow image references aligned with the locked Playwright version.
The host still runs locked installation, Node 22 checks/builds and API packaging;
only smoke tests and read-only hosted sign-in checks run in the container.
Configured smoke tests explicitly forward the same public Vite configuration
and expectation flags as their build. No corporate feed credentials are passed.
Test packaging and its configured browser suite run alongside complete CI;
API publication waits for both jobs to succeed. Both browser suites retain
all configured projects and the original worker policy. Frontend publication
still waits for API publication and readiness.
This avoids repeated slow Ubuntu mirror downloads that exhausted both 15- and
25-minute jobs before browser tests began. The whole-job budget stays 25 minutes;
individual test timeouts, retries, assertions, browser coverage and Azure
runtime/capacity are unchanged. Local browser commands do not require Docker.

## Round Stroke Play, Nassau and Wolf capability rollout

Deploy the API before the frontend. `RoundScores.supportedGameKinds` lists actual
backend support; absence never enables new Stroke Play/Nassau/Wolf mutations.
Churchie's independent environment flag remains authoritative. No new environment
setting, infrastructure or role change is required.

Nassau/Wolf definitions lock after the first round score, including their sides,
order and press settings. Their stakes stay editable and reprice played holes;
manual press proofs are compared without stake values. Money games also keep
specials, Sweep and handicap rules editable; the API advertises this with
`scoredGameSettings` and older browsers that would still count a switched-off
special's claims get 426 unless they send `gameSettings=1`. Nassau and Match
Play sides are editable after scoring too, advertised with `scoredGameSides`;
older browsers get 426 for a round whose sides changed unless they send
`gameSides=1`. The earned Wolf order is editable too, advertised with
`scoredWolfOrder`; older browsers get 426 for a round whose order changed unless
they send `wolfOrderChanges=1`, and the same holds for the Sixes order
(`scoredSixesOrder`, `sixesOrderChanges=1`) and the rotating Dots and Churchie
order (`scoredRotationOrder`, `rotationOrderChanges=1`). Deploy the API first, as
usual.
Identical definitions survive peer-game edits and committed creation retries.
Invalid unstarted match assignments block the first score until repaired. Stroke
Play may be added to captured inputs without unlocking them. Overall Stableford still rejects all three non-Stableford kinds.

Group-level match declarations live on the saved playing group's first golfer's
card, not Wolf P1. The server checks group/game revisions, card/event/input
revisions and the actual account grant or public active-event authority in the
score transaction. Public writes retain the unverified public-event actor; no
owner membership is created. Nassau press eligibility uses pre-write saved
positions. Existing press identities/content are immutable, and earlier
corrections produce visible stale receipts rather than replacement money.
Wolf choices lock; a late initial choice is server-marked, never claimed to
verify real-world tee-shot timing.
Owner input corrections retain each match's selected group and declaration
anchor, and Wolf's effective starting hole, so stored choices cannot silently
move to another golfer or rotation. Handicap/compatible-tee corrections still
work; their input revision remains attached to score receipts and retries.

`PUT events/{id}/rounds/{roundId}/players/{playerId}/holes/{holeNumber}/games`
and its `public/` counterpart accept score writes containing Nassau/Wolf edits.
They reuse 12 KiB bounded part/commit transport and the existing 4 MiB logical
write budget, preserving exact retry identities and authority checks. Every
part/commit consumes the normal durable write budget. Ordinary score endpoints
remain 4 KiB. Large saved cards and score audits use existing digest-bound
immutable private fragments, activated only by conditional publication; inline
legacy rows remain readable. The host ceiling remains 12288 bytes.

Raw-only score clients preserve hidden declaration namespaces. Legacy tester
views omit these match definitions, stakes, ledgers and declaration records;
their ordinary raw writes still work without erasing stored data. Public active
readers retain the explicitly approved match views. No new archive, restore,
catalog, purse-management or settlement-transfer authority is granted.

## Independent Dots and earned Wolf rollout

New Wolf definitions are version 2; existing Wolf version 1 is never converted,
including unstarted games. The definition validator requires the version-2 stake
field explicitly (null is points-only) and rejects a stake field on legacy
version 1. Dollar-based editing is presentation/parsing only, not a migration.

Deploy the API before the frontend. The server publishes `supportedGameKinds`
including `dots`, explicit `wolfRulesVersions: [1, 2]`, `internalGamesSupported`
and narrow `permissions.canManageInternalGames` for eligible active pre-scoring
views. Missing capabilities do not enable new writes. Legacy testers receive
neither the new internal capability nor its Dots/Wolf ledgers or declarations.
The Churchie flag remains authoritative.

Any visitor may configure Dots, new Wolf or enabled Churchie inside an ordinary
event before scoring. The game handler compares complete old/new definitions:
protected peers retain identity, values and relative order, and a protected
game ID cannot be repurposed as an internal game. Stored groups, not submitted
membership, determine the foursome. General workspace/catalog/purse/KP/access,
Ball Drop/event-wide game administration, archives and raw audit history remain
protected. Public writes retain their unverified event actor and never create
or promote a member row. Quick rounds retain their other explicit management
policy; it does not become a blanket ordinary-event grant.

Internal game definitions lock with round scoring. Score authority does not end
when the first score ends setup authority: the serialized group-save access key
ignores only the new setup-only grant and continues checking scoring targets,
role, event status, saved groups and corrected input revision.

Dots and Wolf have separate rule engines and versioned definitions. The
composition module supplies neutral hole-side/multiplier/contest context only
when the link is explicit. Standalone Dots does not require Wolf. Creating Wolf
beside standalone Dots must not silently attach it or make an explicit later
link impossible. Independent games retain named source-specific settlement
views; a link produces one combined settlement without double counting.

Individual Dots accepts the entire authoritative saved group of 1–4 golfers.
Two/three golfers have singleton sides only; failure/Walk/Pickup awards reach
only actual remaining opponents. Solo retains declarations and own earned dots
without fabricated recipients, cash or transfers; positive stakes are rejected.
Fixed, rotating and linked Dots, Wolf and Churchie remain foursome-only.
Two/three-player cash uses `(N*d_i - sum(d)) * rateMinor` and exact pairwise
differences; four-player balances are unchanged. Score captures, setup locks,
conditional/idempotent writes and immutable audit receipts are unchanged.
Current owner/public responses advertise `dotsIndividualPlayerCounts`;
absence means legacy four-player individual editing only. Tester projections
do not gain internal-game capabilities. Lean replies retain this capability
and undergo the same strict full-result validation.

The comeback proof uses resolved saved prefix results, not current-hole drafts:
after 16 played holes (18-hole layout) or 7 (nine-hole layout), choose the lowest
combined linked total, with printed next-rotation ties. The first accepted
final-hole declaration carries an exact pre-write candidate receipt.
Once saved, this receipt is immutable and shared across the final two roles.
Earlier score/input changes may mark it changed, but never silently replace
the golfer who actually played Wolf. Raw-only late recovery remains explicit.

Dots adds another namespaced declaration to the existing dedicated
`.../holes/{holeNumber}/games` transport. The host/part ceiling stays 12288 bytes,
ordinary score routes stay 4096 bytes, logical writes retain their existing
bounded staging and scores/audits use immutable fragments when needed.
Counts, distinct called outcomes and category decisions share the same card,
event/input/grant transaction and retry identity as raw scores. Omission by
older clients preserves hidden namespaces. A public staging upload cannot
publish partial scores or bypass the final authority/revision check.

Automatic results are server-derived. Changed Dots/Wolf-v2 awards are persisted
as `dotAwardAudit` before/after snapshots on immutable private score receipts,
binding the game definition/version, game revision and input revision.
Owner correction receipts retain corresponding award changes without rewriting
raw cards. Public/tester acknowledgements omit this private audit payload.
Routine mobile and desktop game views omit verbose award evidence rather than
merely collapsing its markup. Existing immutable private score/correction audit
snapshots remain unchanged. A future requested desktop audit view must retain
its own permission boundary; this optimization grants no historical access.

Current scoring clients request `format=lean` on round reads and score/game/KP
save replies. The version-1 `round-scores-lean` wrapper omits Dots/Wolf award
evidence and Churchie special explanations, including nested duplicates.
Duplicate derived Dots/Wolf players and Wolf contexts are omitted. Computed
saved comeback receipts reference the identical canonical card receipt; absent
or forged references fail validation. Available pre-write proofs remain intact.
Captured cards, declaration/rotation/comeback receipts, transmitted totals,
per-hole points, progress, capabilities and authoritative money are retained.
The decoder restores only suppressed derived fields for the existing full coherence
checks; malformed or numerically changed replies are rejected. Private
`dotAwardAudit` is omitted from routine save acknowledgements, never deleted
from stored receipts. Legacy full reads and old API responses remain supported.
Page hashes/quotas, staged transports, conditional writes and host limits stay.
Typed public scoring reads and save replies select their negotiated full/lean
projection once before digest-bound paging. Do not send an already projected
round through recursive compatibility probing again. Untyped aggregate wrappers
retain their compatibility handling. This removes redundant computation, not
authority checks, fresh storage reads, quotas or numerical validation contracts;
no process-wide response cache is introduced.
The fictional 12-player, three-foursome heavy Wolf/Dots regression is 237,432
UTF-8 bytes versus 1,059,473 full, below the existing 256 KiB inline threshold.

The Games screen leads with one net amount per golfer, with source breakdowns
and an optional calculation. Explicit Wolf/Dots links offer combined standings;
unlinked games, independent groups and event-wide competitions remain separate.
Nassau shows net money once with individual bet details on demand. No payment
is transferred or marked paid. Provisional/unavailable/points-only states remain
visible, and incomplete combined progress is not presented as final.

Money uses exact minor units and the agreed per-opponent formula
`(4*d_i - sum(d)) * rateMinor`. Blank/zero is points-only; positive incomplete
amounts are projected, never final payments. New settlement is separate from
event purse sources. No environment setting, role,
infrastructure, identity provider, storage account or resource creation is
required by this release.

### Rotating Dots and first-hole order

Rotating Dots uses a version-2 definition with three- or six-hole partner blocks,
not a new Sixes base-match engine. The API advertises `dotsRulesVersions`.
Missing version-2 capability prevents new rotating writes, while known saved
definitions remain readable. Existing version-1 definitions are not converted.

The canonical group-first golfer card holds an optional rotation receipt in
that game's first-played-hole record. Four ordered distinct participants must
match the authoritative saved foursome. The receipt pins the cycle origin and
order; later raw corrections, clearing specials or raw-only writes cannot
replace/remove it. Missing order leaves sharing pending. Recovery after group
scores is server-marked late, not a claim of verified first-tee timing.
Other groups' activity alone does not author that late flag.

Initial order and specials share the existing conditional score transaction,
idempotency keys, input/game/card/event/grant checks, staged transport and
private award audit. No second write, new host ceiling, storage resource,
permission or identity is needed. Old raw clients preserve hidden metadata;
legacy tester projections still omit Dots and its controls.

New/changed source-golfer declarations reject Hogan/Seve, Poley with
Dime/Super Dime, Hogan with Chippy, and Hogan with a Murphy not called for
birdie. These are not config exclusions or restrictions on teammates receiving
shared awards. Hogan/Seve with Walk is an allowed warning. Historical version-1 declarations remain readable and
unchanged raw-only extras are preserved; never make old rounds unreadable to
enforce a newly introduced entry rule.

The compact setup and per-golfer scoring controls are presentation only:
Select all retains custom units and excludes mode-incompatible specials.
Automatic rule switches belong in setup, never disabled score-entry checkboxes.
Bulk Par is explicit, draft-only and preserves saved values, intentional
clears and other staged game edits. The same acknowledged Save & Next publishes
the intended score/special changes; no new browser score persistence is added.

Dots and Churchie Poley accepts a confirmed long putt for gross par or birdie.
Do not invalidate a birdie Poley or erase its saved declaration. A manually
qualified Hogan may stack with Birdie in Dots; gross score alone cannot prove
fairway/GIR. Called Dots Poley Murphy retains its separate long-par requirement.
Churchie Sandy, points and settlement math are unchanged.

Optional second KP/Blue Plate/Long Drive qualifiers are Assassin evidence
only in an actual partnered 2-v-2 context. The first golfer remains the sole
category winner. Missing seconds are not relevant, never a pending requirement.
Old records without seconds remain unchanged; each category can independently
derive one Assassin award for its current pair. No shot distances are inferred.

Wolf declaration appears before score fields without saving independently.
Solo Wolf/PIG reminders count acknowledged choices, never drafts; they do not
restrict declarations or change the final-two-hole comeback selection.
Missing prefix choices/scores remain blockers and identify the earlier holes
for review. Do not select a fabricated comeback Wolf to bypass missing data.

## Estimated round differentials

The approved differential feature is a derived 18-hole, PCC-zero estimate, not
GHIN integration or an official handicap result. Calculate from acknowledged
numeric cards and captured personal/default tee ratings, full Course Handicap
and stroke allocation. Apply net-double-bogey caps only to the derived adjusted
gross; never change raw cards, captures, game results or index observations.
Keep incomplete, pickup/DNF, missing inputs and unsafe arithmetic explicit.
Do not invent PCC, nine-hole expected scores, posting eligibility or completed
values. Public projections publish only the allowlisted derived result, never
raw Handicap Index observation metadata. This uses already-loaded round data,
with no external request, new secret, GHIN endpoint or infrastructure setting.

## Independent Dots and Wolf Sweep rules

New manual Dots Sweep uses the existing `sweep` selection and per-golfer
`counts.sweep`, with an explicit `sweepRule: 'manual-v1'` definition. Counts are
nonnegative safe integers and use configured whole units, current teammates
and the ordinary context multiplier. No gross/par or High/Low qualification is
inferred. Solo play remains points-only. Absent `sweepRule` preserves saved
legacy linked automatic Sweep; manual counts remain invalid for those games
and for Churchie.

Wolf v2 optionally enables `highLowSweep: true`, off by omission. When the same
partnered side wins both actual High and Low contests, each winning teammate
earns one additional dot, without carry, unit or stake multipliers. Blind/PIG
are ineligible. The bonus contributes to prefix comeback totals and their
proof, while saved final-hole receipts and choices stay immutable on corrections.
Reject a new/changed configuration combining this option with linked legacy
automatic Dots Sweep; invalid stored combinations are unavailable, never doubled.
Linked manual Sweep is independent and allowed. Churchie Sweep and the separate
automatic one-dot Long Drive/Blue Plate category bonus are unchanged.

New clients require `dotsManualSweep: true` / `wolfHighLowSweep: true` capability
and negotiate `sweepRules=2`. Affected round responses and immutable private
award snapshots carry `sweepRulesVersion: 2`. Old full/lean, aggregate, purse and
history transports return HTTP 426 `SWEEP_RULES_CLIENT_UPDATE_REQUIRED` rather
than alternative totals or rewritten configuration. Score/game/KP/purse writes
guard before mutation/publication, including staged commits and retries.
Duplicate or invalid query values are rejected. Existing unmarked definitions,
calculation context and immutable audits remain readable. Tester projections,
setup permissions, scoring locks, quotas and payload ceilings do not change;
publish the compatible API before the frontend.

Owner input-correction and manager roster-HI refresh acknowledgements retain
their allowlisted input/workspace shapes and do not expose Sweep configuration
or award audits. They need no new negotiation or blanket catalog guard.
Their private immutable correction snapshots retain explicit rule context;
later response paths exposing those snapshots must negotiate before returning them.

## Churchie versions, capability rollout and kill switch

The user-facing name is Churchie; internal `churchy` data and the existing
environment switch are unchanged. Every definition is version 3 and requires
explicit `churchyRulesVersions` support; the API advertises `[3]`.

Versions 1 and 2 were retired on 2026-12-13, after a read-only check found no
active round using either (archived events were out of scope). Their game
definitions and score extras no longer decode anywhere: a saved one fails
closed instead of loading, it is never converted, and the API refuses to save
one with a 400. There is no version 2 to 3 upgrade. Their default specials copy the
Churchie subset of the shared Dots catalog, with canonical Dime displayed Sticky.
Sandy is gross par-or-better. Units are positive safe integers; Murphy stages
multiply their configured units, while Sweep uses units times current stake.
Ordinary Dots independently supports explicit Murphy total-stakes 1×/2×/3×;
these multiply configured units, never Churchie's hole stake.

Game names are editable labels, including Churchie, without changing internal
`churchy` identity or rules version. New game drafts use the game type's
human-facing name; explicit custom names and all saved names survive other edits.
Group-scoped drafts use the first eligible saved round group (or an already
selected eligible group), preserving its identity and player order. Round-wide
games and competition-team assignments do not acquire playing-group scope.
`RoundGamesPanel` accepts an optional `defaultGroupNumber` from the caller's
selected saved group and `initialAdd` to open a local draft once on mount.
Neither option saves a game or replaces saved/manual selections on refresh.

Custom Churchie names require `churchyNames=1` negotiation and the response
capability `churchyCustomNames: true`. Without that capability, the name control
is read-only and explains the required API update. Preserve historical literal
names (`Churchie` or `Churcie`) and immutable receipts.
Affected old full/lean reads, private history and writes return HTTP 426
`CHURCHY_NAMES_CLIENT_UPDATE_REQUIRED`, never substituted names. Score, game,
KP and purse writes check compatibility before mutations/publication; inactive
game upload parts remain subject to complete-configuration checks at commit.
Unaffected old flows retain their existing contract. Publish the compatible API
before the frontend; this does not change scoring locks, permissions or setup
rules.

String calculations use `stringRules=2` and a received `stringRulesVersion: 2`
marker. Gross par-or-better sustains String; birdie-or-better sustains Birdie String.
Both start on the third qualifying hole and award on each later qualifier.
Only the configured, qualifying Birdie String wins when both streaks qualify;
the underlying ordinary streak survives a birdie so a later par resumes String.
Other automatic awards remain independent. Apply corrected derived results to
existing and future rounds without rewriting cards, captures or original receipts.
Absent response markers retain strict legacy decoding, never guessed current
math. Unnegotiated reads succeed only when their authoritative totals are exactly
legacy-representable; affected old writers fail with HTTP 426 before mutation.
Preserve pending drafts and request an app update, not a second set of successful
legacy totals. Immutable Wolf final-hole choices remain fixed; changed prefix
receipts and obsolete purse tie resolutions must stay explicitly stale.

Ordinary Dots called targets negotiate `dotsCalls=score-v1`, independently of
the Churchie Murphy/Paree flags, and advertise `dotsCallTargets: true`.
Use the shared called controls and existing canonical pending target markers for
Paree/par and Murphy/par-or-birdie, including repeated calls and explicit Murphy
press stages. Manual legacy calls remain manual until explicit opt-in; raw-only
or older-client echoes cannot erase saved markers/stages. Compatible legacy
reads may resolve target outcomes, but nonzero ordinary-Dots presses require
HTTP 426 instead of fabricated legacy units. Reject unsupported writes before
mutation or staged publication. Preserve actual individual/partner/opponent
attribution and all conditional, retry, audit and budget safeguards.

Special-award recipient lists represent a set of golfers, not the ordered
partnership receipt. Opponent awards (Walk, Pickup and failed Paree/Murphy/Poley
Murphy) may use roster order while the same pair appears reversed in the saved
approach rotation. Validate the same unique pair independently of recipient
order; keep the actual rotation, pair membership, raw cards and recomputed
points/settlement checks strict. This applies to full and lean reads, including
refresh after another scorer saves; it never rewrites an award or saved score.

Failed-call compatibility is a separate **write policy**. A source golfer's
acknowledged failed Paree/Murphy/Poley Murphy cannot coexist on that hole with
their par-or-better manual claims, made calls or actually earned automatic
Birdie/Eagle/String/Birdie String awards; the explicit Dime/Sticky/Super Dime family
is also excluded. Other teammates' source achievements remain independent.
Apply it to new/changed declarations and newly introduced score-derived conflicts,
not unchanged historical violations. UI controls must permit explicit clearing
or outcome correction without silently removing values. Structural/full/lean
reads and existing versioned calculations remain compatible so an old conflict
never makes the whole round unreadable or loses historical award evidence.

Target-aware Churchie v3 Murphy calls persist the explicit par/birdie target and
derive outcomes from captured personal gross par and current saved strokes.
Canonical outcome stays pending; it is not rewritten on subsequent raw saves.
Numeric par after a missed birdie target can still qualify for Hogan/Sandy/Poley and keep a Dime;
bogey/pickup cannot use that exception. Unplayed remains pending, not missed.
UI uses a called checkbox, optional For birdie and total-stakes 1×/2×/3× stepper.
Manual legacy calls require explicit opt-in and retain identities/stages.
Negotiate `murphy=score-v1` throughout scoring paging/acknowledgements; only
negotiated responses advertise `churchyMurphyTargets`. Unnegotiated reads
project compatible manual results without changing storage. Preserve retained
target-aware calls on old/raw-only writes; incompatible manual overrides must
fail explicitly, never silently downgrade the target or acknowledge an ignored
edit. Historical projections must not invent past results from current scores.

Paree uses an independent per-call `pareeTarget: "par"` opt-in with canonical
pending and score-derived gross-personal-par outcomes. The called checkbox does
not infer a call from par, and blanks remain pending. Preserve configured units,
repeated call IDs and current partner/opponent attribution. Legacy manual Paree
records remain unchanged until explicit opt-in. Negotiate `paree=score-v1`
independently of Murphy; only matching responses expose `churchyPareeTargets`.
Murphy-aware older clients must still receive compatible Paree projections.
Raw-only score corrections recalculate outcomes without rewriting declarations
or adding a second save; retained older-client echoes cannot erase the opt-in.

New Churchie defaults enable KP and Blue Plate at one unit each. KP carries
only to the next default-tee par 3; Blue Plate is closest qualifying GIR on
default-tee par 5s and carries only to the next par 5. Categories resolve
independently in actual playing order. Explicit No qualifier carries; omitted
input remains pending. Both members of the winning golfer's current pair
receive the full accumulated award, recorded once. Final unclaimed carries
stay unawarded. Preset/default changes do not modify saved definitions or
reinterpret historical Other records.

Tee order is an explicit saved definition. Approach order is an immutable
canonical group-first card receipt on the group's starting hole, saved through
the dedicated staged conditional score transaction. Both rotate partners in
three-played-hole blocks over the actual circuit: ranked 1+4, then 1+3, then 1+2.
High/Low retain relative captured handicaps, independent carries and exact
money. Category contests use the captured default tee, not the first golfer's
personal par. Missing order is pending, never inferred; raw scoring remains
available. Another group's setup lock does not prevent the approach receipt.
Late recovery is marked by the server, not trusted from a client. Raw-only
edits/clears preserve acknowledged order and historical receipts.

Version-1 and version-2 calculations remain unchanged. Version-2 setup can be
explicitly upgraded to v3 only before persisted scoring, with conditional
event/game revisions and audit history. Never auto-upgrade on reads or edits;
reject scored/legacy-v1 conversions. The UI presents this as a deliberate action.

Built-in and custom presets are copied into definitions, not referenced live.
Custom presets are browser/device-local: versioned named specials/units only,
no scores, identities, player/game IDs or money. The app injects the storage
adapter; failures/corruption/quota remain explicit without discarding drafts
or overwriting unread storage. This is not a public catalog or offline scoring.
Ordinary Dots advertises `dotsSpecialKinds` for Other; absent capability keeps
legacy-compatible choices. Lean responses retain strict numerical coherence,
omit verbose award evidence and preserve canonical order/audit inputs.

The scoring API (organizer and public runtime) evaluates
`CHURCHY_GAME_ENABLED` and publishes `churchyEnabled` on each round projection.
Absent configuration defaults **on** in the new implementation; exact `true`
enables explicitly, exact `false` disables, and any other configured value
fails closed. There is no frontend environment override or new infrastructure.
Clients require the explicit server capability; an older API without it is
treated as unsupported even though the new server defaults on.

Churchie version support is separately advertised through
`RoundScores.churchyRulesVersions`. A missing version capability must not enable
creation, definition edits or special writes. Churchie supports independent
configurations per saved foursome, with one Churchie game per group rather than
one per round. Duplicate-group definitions, cross-group declarations, changed
rules versions and disabled special claims are rejected. Existing whole-round
capture/setup locks and authority boundaries remain.

The server derives awards and a per-foursome settlement summary from saved
declarations, raw dispositions and captured inputs, not client-supplied awards.
Keep special edits in the existing conditional score/audit transaction, preserve
hidden extras on raw-only clients and retain acknowledged/retry/conflict behavior.
No new environment setting, transport ceiling or storage account is required.

Deploy the compatible API before the frontend through the existing approved
test deployment. No new application setting is required for default-on rollout;
read back an actual round response to confirm the deployed capability. An
existing explicit `false` must be deliberately changed to `true` to enable.
Do not modify production or create resources as part of this rollout.

To turn Churchie off, set `CHURCHY_GAME_ENABLED=false` on the existing Functions
app through the separately approved settings process. The platform may recycle
the worker on settings changes. Fresh reads hide Churchie creation, specials entry,
scorecard selections, results, leaderboards and planned money settlement.
Already-open clients may be stale until refresh, but the authoritative store
rejects changed Churchie definitions or specials. Ordinary stroke saves still
work, preserving any hidden specials; other game edits retain Churchie
definitions. Reads continue to carry known definitions and receipts for
lossless transport. Audits are retained and idempotent replay never publishes
a second change. No migration, deletion, payment, authentication or access
decision is part of disabling/re-enabling.

Churchie uses the existing same-partition conditional score/card/audit/grant
transaction, including public-event authority and legacy grant checks. A special
edit carries the saved game revision; group/order changes and stale proofs are
rejected. The per-player Save & Next workflow retains partial acknowledgements
and pending drafts for retry. Calls and presses are recorded, not proof of
advance declaration or verified team identity.

Saved earned-dot results derive from captured handicaps, personal layouts and
raw dispositions, never client awards or current catalog observations. Pending
carry chains and unresolved incomplete-pair comparisons cannot produce final
settlement. Churchie uses exact USD cents and `(4*d_i - sum(d)) * rateMinor`,
with source-aware earned dots, net due/owed and total positive balances to settle.
It is not a place-based purse source. Overflow yields unavailable
amounts, never a float approximation or silent zero. See the Churchie section
in the README for the approved golf rules and explicitly unresolved pickup
boundaries.

## Identity and application authority

### Current and frozen Handicap Index inputs

Active unstarted rounds resolve the catalog's current index observations during
workspace and scoring reads without writing data. Only already-authorized roster
IDs are resolved; public responses retain scalar HI/NH and derived handicaps,
never full catalog observations. Saved course versions, tees and groups do not
change. Setup saves also use current observations for unstarted rounds.

The first score transaction persists that round's exact index inputs and an
immutable `index-capture:<round-id>` receipt together with the card, score audit,
event/grant checks and scoring lock. An event revision conflict aborts all of
them. Later catalog updates affect other unstarted rounds only; started and
archived rounds retain their saved inputs, even if all scores are later cleared.
The existing optional organizer index-refresh action remains setup-only and
audited. Correcting a started round is a separately approved data repair, not
ordinary catalog propagation, and must preserve raw cards, score audits and locks.

The approved **The Group** shortcut is an explicit exception, not automatic
catalog propagation. `GET /api/catalog/players/<player-id>` reads one protected
profile. The client records a manual observation with local today/GHIN defaults,
then `POST /api/events/<event-id>/players/<player-id>/handicap-refresh` sends only
its acknowledged `observationId`, exact `If-Match` event revision and stable
`Idempotency-Key`. Both handler and store require catalog-manager authority;
event ownership alone is insufficient. Ready public Quick rounds do not need a
fabricated owner row. No anonymous correction or public observation/history
projection is introduced.

The server validates the selected event's roster, authoritative catalog
observation and saved score dispositions. It updates only unfinished started
rounds in that event, atomically with the conditional event revision and private
receipt. Every golfer must have every captured hole saved before a round is
considered complete; pickup/DNF count as dispositions. A racing last score
invalidates the event revision rather than letting a completed round be changed.
Completed and archived rounds stay untouched. Original capture receipts, raw
cards/ETags, tees/groups and locks remain; corrected input revisions reject stale
scoring drafts. Net outcomes are derived again without altering strokes.

Catalog and event writes cross partitions and are not represented as one atomic
transaction. The UI distinguishes confirmed catalog success from an unconfirmed
event refresh, retains retry identity/payload across midnight, and requires
review after a revision conflict. The optional `/me`
`playerHandicapUpdatesSupported` capability must be explicitly true before
showing the shortcut. GHIN is a manual source label, not external verification.

Organizer tools use MSAL authorization code with PKCE against a dedicated customer
tenant's hosted email one-time-passcode flow. Golfers require no account or
sign-in. Configure organizer OTP from the start; changing a password flow later does
not automatically migrate existing users. Use the default `ciamlogin.com`
login host initially; no custom mail relay/domain is implied.

Organizer calls use explicit bearer access tokens without cookies. Public calls
send neither Authorization nor cookies. The app does not rely on SWA custom OIDC,
`/.auth/me`, principal
headers or Functions keys. Server validation checks signature, allowed
algorithm, fixed issuer/JWKS, API audience, lifetime, tenant, delegated scope,
SPA client and user object ID. User identity is `(tid, oid)`, never display name,
email, an ID token or a client-supplied owner ID. CORS is not authentication.

Only the explicitly bootstrapped creator creates ordinary organizer events. The creator
can later appoint owners of specific events; those appointments must not grant
global creation or directory administration. Event membership is authoritative
for every private object operation, not a stale listing index or hidden button.
Public active-event reads and score writes are separately authorized by current
event state, not membership. Owner appointment remains separate; public actors
never acquire owner membership. New Quick rounds separately allow anonymous
creation and collaborative setup/game editing, as described below.

### Public scoring and short-visit recovery

The default app is public Events/rounds/groups/cards, score entry, leaderboards
and purse/winnings. Organizer tools live separately at `#organizer`; existing
protected setup/catalog routes remain private. Public startup does not initialize
identity or acquire a token. API URL configuration alone is sufficient for it.

The `/api/public` namespace exposes active event discovery, workspace,
round scores, per-player hole writes, overall leaderboard and purse reads.
Its Quick-round namespace additionally exposes allowlisted selection reads and
Quick-only creation/setup writes. Ordinary-event game writes have only the
separately approved pre-scoring internal-game scope; other public game changes
require the stored Quick-round policy. The create-only player and Quick round
HI fix exceptions below do not grant other public global catalog edits, purse/access
mutations, ordinary-event archive or audit history routes. Quick rounds have a
separate public archive operation; private endpoints remain JWT-only.

`POST /api/public/players` accepts exactly `displayName` (required, trimmed,
at most 100 characters) and `handicapIndexValue` (required, existing HI syntax,
including explicit plus and zero). It requires a UUID `Idempotency-Key`, no
conditional existing-player revision and no account token. The 4 KiB handler
ceiling and 12 KiB host ceiling are unchanged. Every attempt charges the existing
durable site `public-browse` / `catalog-write` quota; missing service configuration
or limit-store failure fails closed before mutation.

One same-partition create-only transaction writes a fresh server player ID,
fresh immutable observation ID, and digest-bound creation receipt. The server
stamps actual recording time and manual effective date (server local today),
source GHIN and distinct `{ kind: "public-player-creation", verified: false }`
attribution, never an account, owner, member or event identity. This is manual
entry, not GHIN lookup, verification or posting. Identical retries return the
original scalar acknowledgement even after organizer edits; changed payload
with the same key is 409. Responses contain only `id`, `displayName` and
`handicapIndexValue`; observations, receipts and history remain private.

Quick player selection pages advertise `publicPlayerCreation: true`. Missing
or false capability disables the new action. The injected client and two-field
form preserve entries and the exact attempt after unconfirmed creation; editing
is held until retry confirms it or the visitor explicitly discards with a warning.
A known pre-write rejection permits changes with a new identity only for a
changed payload. Confirmed creation selects the player in the in-memory round
draft, not a round save. Round failure retries only the conditional round write.

### Quick round HI fix

Decided 2026-12-15: anyone in a Quick round may fix a golfer's HI. The fix is
used for the rest of that round and for the golfer's future rounds.

`POST /api/public/quick-rounds/{id}/players/{playerId}/handicap-index` accepts
exactly `handicapIndexValue` (the new HI) and `expectedHandicapIndexValue` (the
HI the round showed, or null). It needs a UUID `Idempotency-Key`, the round's
exact `If-Match` event revision and the scoring game markers; no account token.
Each attempt charges the site `public-browse` / `catalog-write` quota and the
round's `public-score` / `setup-write` quota. Every check runs before any write:

- The event must be an active Quick round and the golfer on its round.
- The HI the round uses now must equal `expectedHandicapIndexValue` (409
  `HANDICAP_INDEX_CHANGED`), unless it already equals the new value.
- A completed round stays frozen (409 `QUICK_ROUND_COMPLETE`) and nothing is
  written, not even the saved HI.
- A client without every current scoring marker gets 426
  `QUICK_HANDICAP_FIX_CLIENT_UPDATE_REQUIRED`, whatever the round's games.

Then two separate acknowledgements, in order:

1. The golfer's saved HI. One catalog transaction makes a fresh server
   observation current, with `{ kind: "public-quick-round-fix", eventId,
   verified: false }` attribution and a `public-index-fix` receipt bound to the
   digest of the whole request, preconditions included. It is conditional on
   the saved observation read during the checks: a fix from another phone in
   between gets 409 `HANDICAP_INDEX_CHANGED`, never a silent overwrite. No
   observation is written when the saved HI already has the value.
2. The round. One event transaction, conditional on the event revision, writes
   an immutable `quick-index-fix` receipt for every acknowledged fix, so an
   identical retry always replays. For a started, unfinished round it also
   issues a corrected input revision (the request ID), keeps the original
   capture, cards and lock, and records the inputs before and after, review
   warnings and Dots award audit, attributed to the public-score actor. Score
   writes bound to the old revision get `SCORE_INPUTS_CHANGED`. An unstarted
   round reads the saved HI; its revision check makes a first score that lands
   mid-fix fail the fix with `EVENT_CHANGED` instead of confirming a fix that
   round does not use.

A changed payload under the same key is 409. After `EVENT_CHANGED` the saved HI
stays fixed; the visitor refreshes and repeats the fix, which then changes only
the round. The page then requires setup review if the course or golfers changed
meanwhile. Player selection pages add `quickHandicapFix: true` only for a
request with the `quickHandicapFix=1` marker, since older browsers reject
unknown page keys; without it the action stays hidden. An open fix form holds
setup saves, steps and archiving, and an unconfirmed fix stays locked until it
is confirmed, refused or explicitly discarded. A quota refusal (429) never
releases it. Responses carry only IDs, the new HI and `roundUpdated`.

Older organizer browsers reject the new attribution, so private responses that
carry observations are negotiated with `observationActors=2`. Without it, player
list, profile and history reads, the owner workspace, the correction model, the
owner purse and the full event leaderboard return 426 `OBSERVATION_ACTORS_CLIENT_UPDATE_REQUIRED` only when they hold a
Quick round fix. Writes that return observations or adopt current catalog HI
(workspace save, round HI refresh, player rename and new HI, archive, restore,
corrections, purse save) need the marker before any write.
Public creation never grants editing/deleting other profiles, private catalog
reads/history, ordinary-event setup or scored-round roster changes.

Public projections
exclude raw Handicap Index observations and audit identities. The approved scalar
display projection includes current roster HI and captured round HI (or explicit
null for NH), without observation IDs, sources, dates or histories. Legacy private
viewer/tester projections continue to omit these fields. Scoring projections publish
Course Handicap from captured HI and the golfer's captured tee, without applying
game allowances or requiring stroke allocation. Reads never refresh stored captures.
Score-entry names present CH and applicable existing off-low results as compact
`CH 4, SO 1` metadata. SO is the total relative handicap, never the current hole's
stroke allocation. Keep unknown values distinct from zero and use generic
labels without adding reads, recalculation or rules to other scoring formats.
The entry matchup likewise uses the acknowledged current-hole partnership
context; navigate the actual circuit, preserve pending/late states and never
reconstruct sides from displayed roster order or add reads for the label.

Scores use the same validated raw dispositions, conditional card/event revision,
UUID idempotency, immutable audit and first-score setup lock. Public authority
is the active event revision, not a fabricated member/grant row. A distinct
unverified public-event actor records these edits; no individually verified
identity is claimed. Shared durable quotas are site-scoped for discovery and
event-scoped for public reads/writes. They are safeguards, not per-person
authentication, tamper prevention or global ingress protection.

Anyone on the internet can intentionally or accidentally change an active
score. This exposure was explicitly approved, including public prize amounts.
Archived events, full catalogs, ordinary organizer configuration and audit
records remain
protected. A legacy link's expiry/revocation cannot prevent use of the separate
public website.

### Collaborative Quick-round policy

Quick-round creation reserves a UUID with an immutable input digest, then
conditionally publishes setup and a public-event audit receipt. Incomplete
creations are excluded from discovery until that setup transaction sets readiness.
An interrupted request retries the same UUID/payload, never another event.
Setup edits bind request ID, payload and expected event revision in immutable
receipts; conflicting payload reuse fails. Game saves retain the existing
revision/idempotency and event checks with a public-event audit actor, without
creating an owner/member row. Both setup and game publication conditionally update
the authoritative event row, preventing a concurrent archive or first-score
transaction from being bypassed.

Only events whose server-stored `quickRound` is exactly `true` allow public
management. The field is assigned by the dedicated creation endpoint, not
accepted through ordinary setup. Quick setup requires exactly one round, with
multiple explicit groups supported. It cannot configure an overall competition.
Shared game editing uses existing definitions/validation and the authoritative
Churchie capability, including its explicit planned per-dot game stake (not purse
management or payments). Public Quick projections still have role `viewer`/`public`,
never a fake owner. Ordinary event writes, global catalog mutations, raw
observations/history, audited corrections, purse management, KP administration,
ordinary-event archive/restore and deletion do not become public.

Any visitor can archive an active, fully published Quick round after UI
confirmation. `PUT /api/public/quick-rounds/<id>/archive` requires an empty body,
an exact event revision and UUID idempotency key. It consumes durable site and
event management budgets, atomically changes only event status and creates an
immutable public-event audit receipt. A concurrent setup, game, score or archive
write conflicts rather than overwriting the newer event. Matching retries return
only event ID/request ID/archived status, never archived data. Scores, captures,
receipts and other history remain untouched. No public read, restore or delete
endpoint is introduced for archived rounds. Ordinary organizer archive/restore
still checks both event and owner-grant revisions.

Selection reads are separately allowlisted: course ID/name/published version,
immutable course layout/tees, and player ID/name/scalar current HI or NH.
They never return catalog revisions, imports/provenance, private observations
or audit identities. Public writes consume shared durable site and event
budgets; selection pages consume shared read budgets. Limits are not protection
against all intentional vandalism or denial of service. Publicly editable setup
and games are an explicit initial product policy to revisit before broader
service adoption, not an authentication substitute.

For eighteen short course visits, only version/event ID/round ID/group/hole/view
are persisted under `perly-golf-max:last-score-location:v1`. Cold root/home-screen
launches restore this context, validate against fresh data and resume entry.
Saved cursor changes are independent of score data; no offline queue/cache is
introduced. Save & Next advances only after intended writes are acknowledged.
Failures/conflicts retain the hole and unconfirmed in-memory entries. The user
must wait for Saved before closing; mobile browsers cannot promise background
saving or a reliable unload prompt.

Foreground/bfcache return refreshes without resetting selection or overlapping
an active request. Dirty drafts remain protected. Storage errors are visible;
stale group/hole or unavailable round data requires explicit selection and never
falls back to fictional content. Internal hole/view URL updates do not refocus
the whole page, which would otherwise scroll mobile entry back to the top.
The manifest's `/` launch is now the public recovery entry. iOS standalone apps
may have storage separate from Safari, so their initial selection can differ.
WebKit tests emulate the iPhone 16 Pro viewport and eighteen cold launches;
physical Add to Home Screen remains manual.

### Legacy no-account tester protocol

The ordinary app no longer requires tester links. Old tester/admission URLs
discard their secret and open the public event or remembered scoring position.
The following protocol remains for old API clients and immutable audit continuity;
its checks do not restrict the newly public namespace.

An event owner can create a private seven-day tester link without appointing an
account or granting membership. Anyone holding it can read saved round setup/
scorecards and enter scores for any playing group in that one active event.
No account creation, sign-in or organizer approval is required for its holder.
The owner still signs in for creation/revocation and all management.

Owner endpoints `GET .../test-access`, `POST .../test-access/create`,
`POST .../test-access/renew` and `POST .../test-access/revoke` retain JWT,
event-owner checks, exact event/link
revisions and UUID idempotency receipts. Creation stores only a SHA-256 digest
of the browser-generated 32-byte secret, with a server-established seven-day
expiry. The raw secret cannot be recovered; explicitly revoke lost links and
create new ones. Revocation does not delete scores.

Existing one-day grants retain their persisted expiry. Explicit owner renewal
keeps the original creation time, link ID and digest, adds a server `renewedAt`
and sets expiry to exactly seven days from that instant. An expired unrevoked
grant may be renewed; a revoked or archived grant may not. Renewal atomically
checks event, owner and link revisions and records before/after expiry and actor
in the immutable request receipt. An identical request retry never extends the
expiry again. Listing/page refresh is read-only. Readers accept legacy one-day,
new seven-day and explicitly renewed seven-day records without rewriting data;
other lifetimes or renewal times before creation fail validation.

Dedicated guest routes live under `/api/tester/events/<event-id>`: workspace,
round scores and per-player hole writes only. They require
`Authorization: Tester <link-id>.<secret>`, never a secret query/path parameter.
The ordinary API remains JWT-only. Every guest request validates the event,
digest, expiry and current link grant; archived/revoked/expired links fail
closed. Conditional score publication checks the actual link grant, event/card
revisions and existing first-score lock/audit invariants. Durable request limits,
private paged reads, no-store responses and explicit failure semantics remain.
No new cloud identity, role, storage account or resource is required.

Guest projections never grant global event discovery, admission, catalogs, raw
index observations, history, purse or game/setup/access administration. Explicit
tester permissions permit all score targets in this event without making the
holder an owner. Audit actors distinguish a shared tester link from a verified
account; individual attribution is not implied. Existing owner/account-player
access is unchanged.

The legacy guest entry protocol bypasses identity initialization and global discovery.
It retains its secret in the fragment/in-memory adapter only; secrets must not
be logged, rendered as ordinary score-entry text or put into app storage.
Round/credential changes abort old requests and reset private state. Access
loss clears private views instead of sending the tester to account sign-in.
This remains online-only; unsaved drafts can be lost when leaving/reloading.

### Legacy account-based player admission

The event owner creates a private single-golfer link after saving the roster.
The browser generates a 32-byte random secret; the server stores its SHA-256
digest, not the secret. Links expire after 24 hours. An authenticated explicit
claim binds the pending request to verified tenant/object identity. The owner
verifies the person and matching request code before approving. No email
matching, email delivery, automatic approval or cloud-role grant occurs.

The owner management endpoints are `GET .../admissions` and
`POST .../admissions/invite`, `/approve` and `/revoke`. Owner mutations require
the current event ETag, request UUID and applicable invitation revision.
`POST .../admissions/claim` receives the secret in its body, never query/path.
`GET .../admissions/status?inviteId=...` returns only the caller-bound claim.
All endpoints use existing JWT validation, request limits and private responses.

Approval publishes matching event membership, unique roster/account binding
and approved invitation records plus an immutable actor-scoped index locator.
Only completed publication grants admission. Every read validates the current
counterparts and their revisions; the index alone is not authority. Revocation
invalidates that grant, including when a stale index remains. Another approved
admission may still authorize general viewing.

An admitted player can view every active event: rosters, groups, scorecards,
game/overall standings and saved prize results. A reader without a validated
binding in the target event is explicitly a viewer. Only the bound golfer's
saved playing group grants score-write targets; competition teams do not.
Owners retain organizer controls and corrections. Global catalogs, raw captured
Handicap Index observations and audit identities are not player projections.
Derived playing handicaps support identical net results without raw observations.
Archived target events remain owner-only.

The fragment link is stripped to a caller-bound claim reference after success.
During identity redirect only, validated invitation continuation lives in tab
session storage for at most 30 minutes, consumed once and cleared on claim,
logout or expiry. Do not log/share link secrets publicly. No real invitations,
claims or approvals are created by release verification.

### Event archiving

Events have `active` or `archived` status. Existing records without a status
are read as active; invalid stored values fail explicitly. The default list
contains active events for authoritative members. `GET /api/events?status=archived`
returns only archived events owned by the caller, with the same bounded paging.
Ordinary archive discovery never grants access based on the global creator
setting. A separate organizer-only Quick-round directory exposes allowlisted
active/archived summaries under the explicit recovery policy below.

An event owner can `PATCH /api/events/<event-id>/status` with JSON
`{"status":"archived"}` or `{"status":"active"}` and the event's exact `If-Match`
revision. Wildcard/missing revisions are rejected. The event status merge and
an unchanged owner membership merge are committed in one partition transaction,
each with its own ETag, so concurrent metadata or owner-grant changes prevent
the write. A stale revision returns `409 EVENT_CHANGED`; refresh before retrying.
Nonowners cannot manage events, and nonmembers receive no event-existence detail.

Archiving hides an event from active lists and from ordinary members; restoring
returns it to its existing members. Metadata, membership and other event data
are not deleted. Creation retries do not restore an already archived event.
There is no automatic expiry, retention schedule or new backup guarantee.
Detail, score and invitation endpoints enforce
these lifecycle rules independently of discovery.

### Organizer Quick-round recovery and permanent deletion

Organizer endpoints use `/api/organizer/...`. Azure Functions
`ScriptHost.ValidateHttpFunction` rejects custom routes beginning with `admin`
or `runtime` using a prefix check; `administration/...` is also rejected even
when deployment metadata lists it. The client/actual-registration workflow test
covers this host rule, and live verification must reach `401` on protected
organizer GETs, not accept an empty host `404` as authorization proof.
The TEST API readiness gate probes all eight organizer routes plus the targeted
player/HI routes without credentials and with fictional identifiers. It requires
the expected authentication response before allowing frontend publication; no
authenticated business mutation is performed by that gate.

The bootstrapped organizer may list authoritative, fully published Quick-round
headers in bounded pages, including legacy archives without an owner membership.
This is a separate protected directory; it does not fabricate an owner or expose
archived scorecards through public routes. The UI explicitly loads pages and
retains progress for retries rather than publishing an incomplete list as a
complete search. Ordinary owner discovery is unchanged.

Quick-round restore is authenticated, revision-conditional and idempotent.
It checks the stored Quick policy, retains all event data and records the real
organizer actor. Anonymous visitors may still archive a ready active Quick
round, but cannot list archives or restore. Ordinary event restore keeps its
conditional owner-grant check.

Permanent deletion is restricted to archived events and the global organizer;
ordinary events additionally require current owner authority. The UI requires
exact event-name confirmation. A conditional deletion claim fences reads,
writes, restore and delayed retries before paginated cleanup removes event-owned
rows, staged/private fragments, audit/capture data and external event locators.
Shared player/course catalogs, unrelated events and shared request budgets remain.
Partial failures are explicit and resumable, never acknowledged as completed.
Each delete or continue request runs bounded cleanup steps until the event is
gone or its budget is used (40 steps or about 4 seconds), re-reading the job
before every step. The job row keeps a count of deleted event rows, committed in
the same transaction as each delete page. Clients that add `?progress=1` receive
`progress: { stage, removed }` with stage `links`, `records` or `finished`;
other clients receive the original response shape, so the API can deploy first.
A minimal nonbusiness tombstone prevents identifier reuse/resurrection; platform
backup/log erasure is not claimed. No real event is deleted by deploying the
feature, and no migration or automatic retention policy is introduced.
Public discovery excludes both pending and completed deletion tombstones through
its normal `PUBLIC_EVENT_NOT_AVAILABLE` contract. A deleted event must remain
unavailable without turning unrelated active-event discovery into a `404`.
Storage failures and malformed active records still fail explicitly, and bounded
pages retain their continuation even when a page contains only tombstones.

### Organizer player archive, restore and deletion

`POST /api/organizer/players/{playerId}/archive`, `.../restore` and `.../delete`
are organizer-only (`canManageCatalog`) and charge the organizer `catalog-write`
budget. Each needs a UUID `Idempotency-Key` and the player's `If-Match` revision.
Archive and restore take an empty body; delete takes exactly `{ confirmation }`,
which must equal the player's display name. Every write is conditional on the
player row and commits with a receipt (`player-archive:`, `player-restore:`,
`player-deletion:` rows in `catalog:players`) in one transaction, so a retry
after a lost acknowledgement replays the outcome.

Archive state is the row's `archivedAt` column, not the stored profile content.
Organizer catalog reads return it as optional `archivedAt`; older clients ignore
it. Quick player pages omit archived and deleted players. Setup saves (Quick and
ordinary) refuse an archived player who is not already on that event's roster
with `409 PLAYER_ARCHIVED` and the archived `playerIds`, so the page can name
them; existing events keep saving. A first Quick save checks this before
creating the event header, so a refused draft does not bind the round.

Delete requires an archived player (`409 ARCHIVE_BEFORE_DELETION` otherwise).
The first request claims the row for its request ID; resend the identical request
to continue. Responses are `waiting` (with `checkAfterSeconds`, until two minutes
after the archive, longer than any Function HTTP request that read the player
before it), `checking`, `in-use` or `deleted`, each with a `checked` row count.
The check reads every row outside `catalog:` and `quota:` partitions in pages of
up to 1,000, ten pages or about four seconds per request, and saves its position
on the claim. It matches the player ID as text in every string property and in
base64 fragment/upload rows decoded in order, carrying the tail across part
boundaries. Staged `private-upload:` parts count only when their event header
exists; a refused first Quick save leaves parts without ever creating its event,
and publishing them would be a first save, which refuses archived players. Any
other match stops the check: the response lists up to five events
(name, status, Quick flag) and `moreMayExist`, and the player stays archived.
A newer delete request takes over an abandoned claim; restore cancels it. Only
an empty scan replaces the player row with a `player-deletion` marker and writes
the receipt in the same transaction. The two-minute wait narrows, but cannot
rule out, a setup save that read the player before the archive committing after
the scan. The marker therefore keeps the stored profile and `archivedAt`:
server-side roster reads still resolve the name and HI, while catalog routes
return 404 and setup saves refuse it for any event that does not already list
it. Index observations and public
creation receipts remain; a public creation retry for a deleted player returns
`409 PLAYER_DELETED`. Nothing merges players or rewrites captures, cards or
audits. Platform backup/log erasure is not claimed.

The current scoring slice is online: per-hole
gross strokes, unplayed holes and explicit pickup/DNF dispositions with audited
corrections. Pickup may include an organizer-entered reported stroke value:
`X7` records a pickup and contributes seven to the recorded total, while the
round remains incomplete. This is not a completed seven-stroke hole, automatic
maximum/penalty, handicap posting rule or invented Stableford treatment.
Public visitors can enter/correct any saved playing group in active events.
The legacy account namespace still restricts admitted players to their assigned
group. Neither path confers event administration.
Individual/team Stableford rules are configured per game;
configured prize plans derive individual winnings without payment operations.
Missing inputs never become zero.

### Overall competition configuration and reads

The optional competition is part of the existing conditional whole-event setup,
with unchanged owner plus catalog-manager write authority. It is not a new
membership grant. Legacy requests omitting the property retain saved settings;
explicit null disables them. Configured Stableford bindings must reference a
current event round and a saved game; incomplete configuration remains explicit.
The setup PUT alone has a 12 KiB UTF-8 request budget, alongside the separate
12 KiB game-configuration budget. Other ordinary writes remain bounded at 4 KiB.

`GET /api/public/events/<event-id>/leaderboard` permits unsigned active-event
reads. `GET /api/events/<event-id>/leaderboard` remains bearer-authenticated:
owners and
admitted players can read active events; only owners can read archives.
Disabled events do not fetch scorecards. Enabled reads
include every configured round with at most three parallel score reads and
charge the existing score-read quota for each round, in addition to the request.
The service checks the event and current authority revisions before returning the
aggregate; concurrent changes fail explicitly instead of returning mixed data.
It does not write cards, refresh handicap captures or manufacture missing scores.

The public app requests `?view=overall` for overall standings or
`?view=event-skins` for event skins on that endpoint. Each version-1 response
contains only that board's saved results and required heading/round labels.
Overall reads omit raw cards, setup/captured inputs, game definitions and skins;
skins reads omit overall standings, raw cards, unused contender IDs and net
stroke detail. Exact saved points/ranks/progress and per-hole skin outcomes
remain server-derived. Both views retain per-round quotas and revision/access
checks; the query-free full response and validated old-API fallback preserve
compatibility. Never create a partial fake workspace to satisfy the old model.

Public event-skins board/detail requests add `format=compact` to
`view=event-skins` or `view=event-skins-details`. Version-1 compact envelopes use
shared round/player dictionaries and fixed positional rows; detail disposition/
outcome ordinals are stable append-only values. The shared
`src/contracts/compact-event-skins.ts` codec validates row sizes, references and
the fully expanded allowlisted contract before display. No score math moves to
the client. Requests without that format retain expanded response shapes, and
new clients accept validated older expanded responses without an extra fallback
GET. Existing no-store, coherent reads, digest continuations, archive denial and
atomic per-round quota reservation remain in force.

The public details read uses the same bounded coherent source loader directly,
avoiding the unused overall board and duplicate skins summary calculation.
Disabled skins do not read round scores just because overall is configured.
Enabled details still reserve every round unit before reading any child round.
Public board initialization never prefetches comparison data; in-memory detail
round/hole filtering issues no additional API requests.

Stableford uses saved daily points unchanged; stroke play derives gross/net
relative-to-par from numeric holes using captured inputs. Pickup/DNF invalidates
a valid stroke total; unplayed holes stay pending. Neither mode provides
finalization, a final leaderboard tie-break or WHS posting.
Purse allocation is separate and never performs a payment.

### Scalable private values and transfers

There is no application golfer/team-count ceiling. Playing groups stay at most
four and competition teams exactly two/four; minimum saved event roster is one.
Individual rounds support one, two or three golfers without placeholder players.
Team game setup still requires complete teams covering every round golfer.
Requests, storage properties, transactions and finite runtime resources still
have safeguards. Large setup/game/purse/KP configuration writes use immutable
owner-bound parts
followed by conditional publication. Ordinary bodies remain 4 KiB; the part
parser is 12 KiB, logical staged writes 4 MiB and private values 32 MiB.
Oversized work fails explicitly, never as a partial active event.

Large JSON content uses digest-verified immutable fragments below the Table
UTF-16 property limit. Only the original logical row's pointer is published in
the event/owner-conditional transaction. Fragment staging is separate from the
bounded publication transaction, so golfer count does not become an oversized
batch. Existing inline JSON remains readable; no bulk migration is performed.
Staged/inactive fragments are retained, not public or active application data.
Automatic cleanup/retention is separate policy work, not an implicit deletion.

Coherent read projections up to 256 KiB of UTF-8 JSON return in one response.
This avoids repeating full-event scoring/purse calculations and per-round quota
charges for small transport fragments. There is no score cache or freshness
delay: each read still loads and verifies current source/access revisions.
Larger private reads use the existing 24 Ki-character digest-bound pages.
Explicit continuation requests retain that page size even below the new inline
threshold, so an old in-flight read can finish after an API update.
Each page reauthorizes and
rejects changed source data; clients reassemble and verify the whole value
before exposing a complete typed result. Cursor/digest values are not authority.
Quota waits retain the current part/page, honor Retry-After and can be aborted.
Catalogue setup loading also continues the exact throttled page without
publishing a partial directory as complete. No new cloud resources or grants.

### Personal tee captures

The organizer's event option permits sparse golfer/round overrides from the
selected immutable course version. Matching hole count/numbers are required;
each captured tee's own par, distance, rating, slope and allocation are used.
The common tee remains the default. Captures are event-local metadata; global
catalogue changes do not replace them, and ordinary member projections still
exclude Handicap Index observations.

First score locks personal choices along with existing inputs. Disabling the
option cannot reinterpret a scored mixed-tee round. Legacy request omission
preserves assignments; an unreviewed course-version change with old overrides
is rejected. New explicit incompatible/foreign assignments fail validation.
No self-selection permission, admission or score-history rewrite is introduced.

### Private purse plans and calculated winnings

`GET /api/public/events/<event-id>/purse` exposes active-event planned amounts
and calculated winnings without login, by explicit product choice.
`GET /api/events/<event-id>/purse` permits admitted active-event readers as well
as owners. PUT and staged configuration writes remain owner-only;
catalog management alone is insufficient and is not required of an event owner.
Archives are readable but never writable. Writes use exact configuration
preconditions and request identity, atomically checking event/owner revisions,
publishing settings plus immutable before/after/actor/time receipts and an
event registry marker. Missing settings with surviving evidence fail closed.
Retries confirm the original request independently of a later current plan.

Reads verify consistent saved workspace/round sources with bounded concurrency
and existing quotas. Prize calculations use exact minor units, actual selected
game/event rankings, explicit team/member units, pooled occupied-place ties or
organizer resolutions. Leaderboard positions are not rewritten. Stored stale
decisions remain readable as unavailable for repair, not fabricated valid awards.
Projection, reserves, rounding remainders and overcommitment are explicit.

The public app requests `/api/public/events/<event-id>/purse?view=summary`.
Its version-1 display contract contains event/currency, course/round selector
labels, saved pool prizes/statuses, roster names and exact calculated awards.
It omits raw scorecards, layouts, handicap captures, game results, owner editing
configuration, tie decisions, audits and projected shares. Source loading and
event-revision checks still run server-side; each configured round remains
quota-charged. The ordinary endpoint without the query retains its legacy
contract, and new clients can project an old API's validated public response
locally during rollout. No browser cache or score persistence is introduced.

The public selector filters pool details, not the event-wide player totals.
Only calculated pools contribute to winnings; each known non-winner remains
visible with 0.00 and no winning pools. Pending/unavailable pools are identified
without showing speculative money. An unavailable source or arithmetic
overflow is not silently treated as a complete zero total. Organizer tools
retain their full calculations, projections, reserves, reconciliation and
conditional editing. All amounts remain awards, never evidence of payment.

All totals are individual winnings calculations, not collected/paid balances.
There is no payment provider, transfer, banking data or ordinary round
finalization. KP round pots use the separate explicit policy below.
Real financial/trip data stays out of source.

### Event-wide skins configuration and aggregate reads

The existing workspace projection advertises optional
`eventSkinsSupported: true`; optional `eventSkins: { version: 1 }` means enabled.
Absence is unconfigured, and missing capability on older APIs is unsupported.
The organizer route is `#organizer?event=<id>&view=event-skins`; public active
readers use `#event-skins?event=<id>`. This does not use or persist a round score
cursor, scores or identities.

`PUT /api/events/<id>/event-skins` accepts exactly
`{ "configuration": { "version": 1 } }` or `{ "configuration": null }`, a current
event `If-Match` and UUID `Idempotency-Key`. It verifies JWT/event ownership,
including owners without global catalog rights. There is no public management
route. The existing 4 KiB handler ceiling applies. One existing-table transaction
conditionally checks event, owner grant and workspace header revisions and
creates an immutable `event-skins-change:<request-id>` receipt containing before,
after, base revision, actor and server time. Replays require the exact same
owner/base/selection; conflicting reuse and concurrent writes fail closed.
Ordinary setup writes preserve the setting and cannot enable it implicitly.
No new resources, settings, IAM or deployment changes are required.

Existing private/public `/events/<id>/leaderboard` aggregate routes return the
optional `eventSkins` result independently of primary overall standings. They
read every configured round, charge the existing shared scores-read/site/event
budgets per round, bound concurrency to three and recheck event/access revision
after aggregation. All score/configuration writes change that event revision.
Responses retain no-store and digest-bound private paging; adapters validate
whole workspace/round identities and recompute results from saved raw scores and
captured inputs. Quota waits retain transfer progress; source changes abort.
Legacy tester links cannot read this aggregate or discover the configuration.
Archived events remain owner-only and configuration is read-only.

The fixed rule is lowest net numeric strokes at 100% captured Course Handicap,
using personal tees/allocation. Only equal net results prefer an actual gross
birdie or better on personal par, then lower qualifying gross strokes; gross par
ties remain tied. Holes compare within their own round, with one skin or none
and no carryovers anywhere. Pending field dispositions do not award a skin;
pickup/X7/DNF are ineligible. Missing net inputs are unavailable. Existing
unstarted-current/first-save-captured index behavior is unchanged.

The separately explicit purse source is
`{ kind: "event-skins", version: 1 }` with `awardUnit: "pot"` and `amountMinor`.
Only one such pool may exist. Its amount is canonical in the saved event
currency; there is no assumed stake or automatic movement from existing budgets
or pools. Existing overcommitment accounting remains explicit and never scales
awards. Each skin earns `floor(potMinor / awardedSkins)` minor units. Leftover
cents remain unallocated; no skins reserves the entire pot for later decision.
Pending holes make the denominator unknown and all current shares projected.
Unavailable inputs or disabled configuration retain the saved pot for repair
and never fabricate zero winnings. Amounts are planned, not collected/paid.
No round finalization, real-time polling or offline score storage is added.

### KP competition lifecycle and planned awards

`PUT /api/events/<event-id>/rounds/<round-id>/kp` is JWT/event-owner-only,
independent of global catalog authority. There is deliberately no tester manager
route. The one public write is
`PUT /api/public/events/<event-id>/rounds/<round-id>/kp`, advertised by
`kpPublicEntryToggle: true`: on an active event it only flips saved KP between
open and closed with no decisions, and anything else is refused with
`KP_OWNER_REQUIRED` before any write. Both routes use `scores-write` budgets,
UUID idempotency, `If-Match`/`If-None-Match`, and conditional
event/configuration publication with immutable `kp-change:` receipts; owner
writes also check the owner grant revision, and public receipts record the
public link instead of a person. The 12 KiB game transport and existing staged
protocol handle larger configurations; ordinary score writes remain 4 KiB and
the Functions host ceiling remains 12288 bytes. No infrastructure
or environment flag is required. `kpEnabled: true` is the authoritative API
capability; older API omission means unsupported.

One version-1 configuration captures the saved round/default-tee identity,
complete layout and entrant set. `kpRoundIds` on the event detects a missing
configuration head. Changed context is visible but unavailable, never rebound
to another course version, tee, hole or golfer. Configuration can be added after
ordinary scoring starts without removing its setup/index-capture locks.
The public round projection includes KP configuration, distances and legitimate
planned winnings, never audit actors or protected index observations. Legacy
tester score projections do not include KP purse amounts.

Optional `HoleScore.kp` is either explicitly on-green integer inches with a
single-use measurement UUID, No measurement, or explicit null to clear.
Omission preserves saved KP for raw-only/legacy clients, just as Churchie extras
are preserved. Whole feet/inches are converted exactly; inches must be 0–11,
and arithmetic must remain within safe integer precision. Explicit zero means
hole-in-one, not a blank default. Sparse group contenders are sufficient:
absent/No measurement is unknown, not zero or missed green.

All KP score edits, including afterward/distance-only edits, use existing
conditional card/event/grant writes and immutable score audits. Measurement
identities are atomically single-use (`kp-measurement:`), preventing restoration
of an old tie proof after clearing. Existing public-any-group, approved-player
bound-group and tester-event scopes remain unchanged. First persistence still
locks/captures ordinary setup inputs. Entry/closure races conflict on the shared
event revision. Closure rejects changed KP authoritatively while allowing
unchanged/preserved KP with ordinary score or Churchie edits.

The organizer, or anyone with a public event link, closes and reopens KP.
Public links may only flip the saved KP between open and closed; setup and tie
decisions stay organizer-only. A public receipt records the public link, not a
person. Closure does not finalize ordinary golf.
Only closed KP can fully allocate its purse source. Its single canonical amount
is the KP pool in the existing event purse plan; no amount is copied into KP
configuration. The editor offers an unsaved 100.00 default in the plan currency,
without adding pools or changing a budget automatically. Divide the pot equally
per winning hole after excluding empty holes. All-empty remains reserved for
review, never rolled over. Remainder cents prioritize longest winning saved
default-tee par 3, then lower/harder stroke index. Unavailable or ambiguous
required priorities block allocation. Personal tees and handicaps never decide KP.

Closest-distance ties remain unresolved until the organizer selects a tied
winner or splits among all tied closest golfers, explicitly selecting exactly
the required number of extra-cent recipients. Decisions bind to the exact
measured entrant set/measurement identities and hole amount. Distance or purse
edits invalidate stale decisions; reads retain them for review without claiming
final/fully awarded money. Reopen preserves measurements/raw scores/history;
the UI clears award decisions for explicit review on the next closure.
Archives remain owner-only/read-only. No payment, retention, deletion, rollover,
score synchronization or live settings mutation is introduced.

### Scoring authority and persistence

Public scoring reads/writes require an active event, with all groups writable.
Legacy private scoring requires owner, approved account-player binding or
tester-link authority under that protocol's scope. History and game management
remain owner-only. Catalog-manager/global-creator status alone is not owner
scoring authority. No public actor becomes a member. Owner archive reads remain
private and read-only.

The round score read uses the saved course/tee/hole layout and roster, not the
live catalogs or fictional previews. New cards are virtual unplayed cards until
a saved operation creates their revision. A first-card write requires
`If-None-Match: *`; an existing-card write requires the exact `If-Match` revision.
Every write requires a UUID idempotency key and a validated explicit disposition.
The conditional event/member/card transaction also records immutable before/after,
actor/time and operation identity. Replays confirm the original audit, not a
potentially newer current projection.

First score persistence creates a per-round setup lock. Conditional event and
grant checks coordinate scoring against setup/index-refresh/archive/revocation
races. A started round cannot have its setup inputs or event roster silently
changed, and clearing scores does not unlock it. This conservative simulation
does not define finalization, score deletion, unlock or future handicap policy.
Audit/score rows use the existing application table and runtime data-plane role;
there is no new database, queue, role or infrastructure grant.
Score reads have a durable limit of 600 charged units per minute; score writes
remain separately limited to 60 requests per minute. Private reads are scoped
to identity, public reads/writes to the shared event, not to each visitor.
Aggregate reads still charge once per request plus once per configured round;
all round units are reserved atomically before score reads, using one counter
update instead of racing a separate update for every parallel round. A rejected
reservation starts no round reads and never partially consumes round units.
every transport page remains charged. With inline responses, twelve viewers
making four single-round polls and two five-round aggregate visits each
consume 192 read units, not an
unlimited allowance. The existing 4 KiB request cap is unchanged. Polling honors
bounded `Retry-After` seconds/dates and exponential backoff; explicit retries
do not bypass the server minimum. These are application controls, not global
ingress protection or new production quota approval.

The client distinguishes server-saved cards from local unsaved edits and
conflicts. Foreground polling is bounded, non-overlapping, paused when hidden
and backed off on failures; it must not overwrite local edits. No score or
token is put in IndexedDB/localStorage/Cache Storage in this increment. A
connection is required to save, background execution is not promised, and
reload/close may lose unsaved page drafts. This is not the offline-capable
Arizona pilot; private caching/logout/retention/update/sync design is still
pending, and paper backup remains necessary.

The primary interaction is one selected group/hole with shorthand input, not a
status dropdown and save form for every player/hole. Blank input is unplayed;
unchanged blanks need no fabricated write. Group save serializes the existing
per-player write contract; it is not an all-or-nothing group transaction.
Partial acknowledgements stay saved, pending/unattempted drafts retain their
intent/revision/request identity and a failure never advances the hole. A later
owner projection must not silently rebase another player's draft or be reported
as matching the user's intended value.
Compact accessible feedback distinguishes idle, unsaved, working, acknowledged
and attention states. Routine refresh/discard/success boxes are omitted, but failed
or partial writes and conflicts remain explicit. No-op blanks never claim Saved.
Foursome entry uses one compact card rather than four expanded player panels.
Routine polling has separate background semantics: no foreground busy/control
pulses and no replacement of unchanged projections. An edit that starts during
a pending poll keeps its original baseline; changed poll data is marked stale
rather than overwriting that draft. A foreground action waits behind the pending
read, preserving single-operation serialization and Retry-After minimums.
Authorization failures still clear private data and errors remain visible.

The round opens on a golfer-facing group scorecard, not the score editor or
an audit log. Its columns follow saved hole numbers, irrespective of entry or
storage order. Group and individual cards show front/back nines, Out/In/Total,
source par/yardage/stroke index and recorded values. Circle/square markings
compare only completed raw gross strokes with source par; they do not imply
handicap, net or Stableford rules. Pickup counts are not a separate column.
Normal entry omits disposition menus and explanatory shorthand boilerplate.
Conflict/error and online/first-save-lock warnings remain visible when needed.

Golfer screens do not call the audit-history endpoint or expose operation
identities, actor GUIDs, ETags or raw timestamps. Conditional requests,
immutable acknowledgements, audited corrections and owner-only backend history
are preserved. A separate organizer audit interface, including its access and
presentation choices, is deferred rather than hidden behind a device-width gate.
Saved-card summaries, repeated completion counts and long explanatory legends
are omitted from player cards. Incomplete totals retain a short indication;
administrative master edits and player reports remain future scope.

### Round game configuration and results

`PUT /api/events/<event-id>/rounds/<round-id>/games` saves the complete game
configuration for a round. It requires the active event's authoritative owner,
bounded JSON parts within the 12 KiB game request cap, an exact configuration
`If-Match` or
first-create `If-None-Match: *`, and a UUID `Idempotency-Key`. It shares the
existing durable `scores-write` quota. Catalog management is not required.

The same-event-partition transaction checks both event and owner-grant
revisions, creates/replaces `round-games:<round-id>`, updates the event's
additive `gameRoundIds` registry and writes an immutable before/after/actor/time
receipt under `game-change:<round-id>:<request-id>`. Lost-response retries match
the exact original settings, actor and base revision. Acknowledgements remain
separate from a later current projection, just as stroke receipts do.
Existing configured game IDs cannot be silently removed by a whole-set save.
There is no saved-game delete endpoint or new retention policy.

Game settings do not lock an unstarted round's course setup. The first
persisted stroke card retains that responsibility. Games can be applied to
existing saved strokes and their settings edited with audit while the event
is active; neither operation changes those strokes or captured course/index
inputs. Archived owners can read results but cannot change settings.

`GET .../scores` and confirmed stroke/game writes include an additive `games`
projection only when configuration exists. Results are computed server-side
from the current validated cards, captured player inputs, selected tee Total
rating and saved point rules. Nothing is written back as a replacement stroke.
Legacy rounds without games remain compatible. Missing/corrupt known settings
fail closed before reads or score writes; a missing registry/config pair also
probes for surviving round-specific audit evidence with a one-row bounded
query. A partial empty page is not proof of no configuration.

The game editor preserves its original configuration revision and request ID
until confirmation or explicit new intent. Conflicts require a real refresh
and explicit review; rebasing replaces only the edited game and preserves
other owners' additional games. Stroke and game requests share the existing
single-operation hook, and both kinds of local draft pause background polling.
No game configuration, points input or audit log is added to normal stroke
entry. Game controls never confer player admission or organizer authority.
Group and individual scorecards display the selected game's server-derived
hole points and Out/In/Total values below the raw strokes. The first configured
game is the default view; a compact selector switches games or shows strokes
only. This selection is local presentation state, not a game-setting write,
and is preserved when moving between score entry, cards and games.

MSAL manages tab-scoped sessionStorage. The callback and logout reply URI is
`https://<frontend-host>/?event-auth=1`; local development uses the exact local
origin instead. Register each approved origin explicitly. A callback goes to
Events before MSAL consumes its authorization response. Sign-out clears private
UI and invokes provider logout; interrupted provider logout is reported. It
does not guarantee instant bearer-token revocation or all-device sign-out.
Provider cookies/Stay signed in influence future code prompts; session policy
still needs approval.

### Saved game templates

Signed-in organizers keep reusable game settings on the server, replacing
device-only Dots presets for anyone signed in. Templates belong to one account;
they are not part of the global catalog and grant no catalog authority. A template holds configuration
only: game kind and rule version, basis, handicap rule, points, specials and
units, carries, presses and the planned stake. It never holds golfers, groups,
sides, partner order, scores, identities or balances. Only rules a new game can
still use are accepted (Dots version 1 individual or version 3 rotating,
Churchie version 3, Wolf version 2, version 1 of the rest). Applying a template
copies it into a new game form; nothing stays linked.

`/api/me` advertises `gameTemplatesSupported: true`; the UI hides template
actions without it. Every route needs a verified account token and the
`gameTemplates=1` marker; a missing or other marker gets 426
`GAME_TEMPLATES_CLIENT_UPDATE_REQUIRED` before sign-in checks or writes.

- `GET /api/organizer/game-templates` returns the caller's own templates (at most
  50), charged to the account's `catalog-read` budget.
- `POST /api/organizer/game-templates` creates one; `PUT` and `DELETE
  /api/organizer/game-templates/<id>` replace or delete one at its `If-Match`
  revision. Writes need a UUID `Idempotency-Key`, a 12 KiB body at most, and
  charge `catalog-write`. A missing limit configuration or limit-store failure
  fails closed.
- Writes need catalog-manager authority or a current, unrevoked owner row in
  the event named by `?event=<id>` (two point reads: the event and the caller's
  member row; admission indexes are never read). Ownership is checked before
  the write; it lives in the event's partition, so it is not part of the
  template transaction.
- The routes negotiate `gameTemplates=1`, not the round-game markers, with one
  exception: a template list or write holding a Nassau with the turn press
  needs `nassauTurnPress=1` too, or gets 426
  `NASSAU_TURN_PRESS_CLIENT_UPDATE_REQUIRED` before any write. Lists without
  one read as before.
  With `CHURCHY_GAME_ENABLED=false`, Churchie templates stay stored but are
  left out of lists, and creating, replacing or deleting one gets 403
  `CHURCHY_DISABLED`; other templates are unaffected.

All templates share the `game-templates` partition of the existing events
table, so no infrastructure or setting changes. Each accepted write is one
transaction: the template row, the owner's counter row (template count, changed
at its revision by every write, which serializes one owner's writes and keeps
deletes conditional), a case-insensitive name claim and an immutable receipt
(action, template ID, request digest, before and after digests, actor and
server time). Each template row carries a server-generated
revision, which is its `etag`. The receipt keeps the exact acknowledgement, so a
retry with the same key and payload always gets the same result, even after
later edits or a delete; another payload under that key gets 409. A write that
fails a precondition or loses a race rechecks its receipt first, so a retry
racing its own original write still gets that write's acknowledgement. A stale revision gets
409 `GAME_TEMPLATE_CHANGED` for review. Deleting removes the template and its
name claim; template IDs are server-assigned and never reused, so a late retry
finds its receipt instead of recreating the template. Logs keep only operation,
code and status, never template content.

An owner may mark a whole-game template "usable in Quick rounds". While it is
marked, the same transaction keeps a `quick:<template id>` row (name and settings
only) in the partition. Marking, unmarking, renaming, replacing or deleting
updates or removes that row atomically. A specials-only template is never
published, even when marked. A template marked before publishing began has no
row; the write reads whether the row exists, under the same owner-counter fence,
and deletes it only when it does. `GET
/api/public/quick-rounds/game-templates?gameTemplates=1` is anonymous. It reads
one page of at most 100 of those rows, charged to the shared `public-browse`
`setup-read` budget, and returns `{ templates: [{ id, name, content }] }` by
name, with no owner, revision or time. With `CHURCHY_GAME_ENABLED=false`, Churchie
templates are left out. A list holding a turn-press Nassau needs
`nassauTurnPress=1`, as on the organizer routes. Quick round score reads advertise
`quickRoundGameTemplates: true`, and the Games step reads the list once per page
view, only when that is advertised. A missing or other marker gets 426 before
anything else.

### Test custom domain

The approved `https://dev.perlygolf.com` alias uses the existing test SWA,
customer registration, API and data, not production. Keep the generated test
URL working. Register the exact additional SPA callback/logout return
`https://dev.perlygolf.com/?event-auth=1` and allow only the exact additional
HTTPS API origin. No new credentials, Graph grants or event permissions are
needed. Origin-derived MSAL settings require no rebuild, but sessions do not
transfer between origins.

Follow the [domain setup and rollback sequence](../infra/README.md#optional-dev-alias-for-the-existing-test-environment).
Preserve `enableDevDomain: true` in approved private redeployment parameters
after setup, or a later infrastructure deployment would remove dev from CORS.
The shared production DNS zone stays outside the test stack's ownership.
Actual dev email-code completion, authorized event read/create/reload and
logout remain manual verification boundaries; no automated form check
establishes those outcomes.

## Local configuration

### Local catalog/setup implementation and seed boundary

The next local slice reuses the existing application table and runtime identity;
it creates no storage resources, operator data-plane grants or directory roles.
Catalog partitions are distinct from event partitions and metadata row names.
Only the exact configured organizer `(tid, oid)` may use catalog APIs, via an
explicit `canManageCatalog` capability, not a browser-supplied role or inferred
event ownership. Private event reads still check authoritative membership;
public projections require active state and withhold catalog/audit/index fields.
Owner setup writes additionally require catalog authority
for selecting global data; other owners remain default-denied for that access.

Import accepts validated course metadata and complete per-profile records in
separate requests under the existing 4 KiB body limit. Incomplete staging is not
a selectable course. Publication creates a content-addressed immutable version
and conditionally advances the reusable catalog entry. Requests and publication
are retryable without duplicating courses or silently replacing newer data.
Source category, every profile's own holes and Total/Front/Back ratings, units,
season and source identifiers are preserved. Missing source numbers stay null;
they are not invented. Source provenance records the organizer's attribution
and optional known export date; import time is not source freshness.
Published and staged course previews show one explicitly selected tee profile.
Changing this preview changes no saved-round selection or immutable snapshot,
and does not omit any profile from import validation, staging or publication.

Player profiles, login identities, event roster membership and round entries
are separate. Dated, source-attributed manual index observations are audited.
An older effective date may add history without replacing the newer current
projection; a same-date correction requires the current revision. There is no
official GHIN fetch/post or automatic index calculation. Unknown remains null.
An optional initial manual index is created atomically with a new player and
its first audit observation. Creation retries compare the complete original
name/index/date/source payload; a failed write cannot leave a player without
the requested observation.
Only owner workspace data contains captured index observations; participant
projections omit them and their audit identities.

Round setup stores explicit course-version/tee and player input snapshots.
Later catalog/index changes do not silently update configured rounds. New
rounds/players capture selected/current inputs; changing a saved round's
handicap treatment is outside this increment. Existing configured rounds cannot
be silently removed by a whole-workspace save. Setup requires at least four
players, with no golfer/team/group-count ceiling. Playing groups contain at
most four golfers, with positive safe-integer group numbers and one assignment
per golfer per round. Separate eight-round/16-game/32-point-row budgets remain.

The organizer's workspace shows latest catalog values separately from captured
round inputs. `POST /api/events/<event-id>/workspace/rounds/<round-id>/indices/refresh`
is an explicit setup action with `If-Match` and a UUID `Idempotency-Key`.
It requires the active event's current owner grant plus catalog authority.
The conditional event/owner/round transaction records prior/new captures and
the actor/time in an immutable receipt; retry does not duplicate that history.
It leaves course, tee, roster groups and global player observations untouched.
This is not automatic refresh, net calculation or permission to revise future
scored/locked rounds; the scoring increment must define and enforce those rules.

No live source seed is performed by implementing or testing this workflow.
After a separately approved release/review, the organizer may select the
authorized private JSON in the import UI and publish through authenticated,
validated endpoints. Do not write to Azure Tables as a subscription Owner,
grant temporary data rights, submit Graph consent or embed exports in a
deployment package to bypass that workflow. Test fixtures must be fictional.
Local dry-run validation reads only the individually authorized file and
prints validation/payload summaries, never uploads it. Scoring, admission,
offline synchronization and production changes require later approval.

The local adapter uses separate durable quotas: catalog reads/writes are
60 per user/minute, workspace reads 60 and workspace writes 30. The original
event/identity quotas remain. Ordinary course/player/score bodies retain 4 KiB;
setup/game/purse parts use 12 KiB. Course profiles are
staged individually rather than raising the global body limit. Staged imports,
immutable course versions and index history have no automatic purge/expiry
in this increment; retention and cleanup are separate policy work.

The frontend demo and unconfigured Events screen work without an account or
environment values. For an approved test identity/API, copy `.env.example` to
an ignored `.env.local` and supply the five values. `VITE_ENTRA_API_SCOPE` is
the fully qualified `api://<API-client-ID>/Events.Access` scope, not the SPA ID.
`VITE_API_URL` includes the `/api` path. HTTPS is required except loopback HTTP.
Vite embeds these public application settings at build time; never put a
secret, private roster or storage credential in a `VITE_` variable.

`VITE_ENTRA_TENANT_ID` is the customer tenant GUID, not the hosting/deployment
tenant. The authority includes that explicit tenant path: current MSAL
validates CIAM discovery issuers strictly, and name-only discovery can return
a GUID-based issuer that it rejects. Do not disable issuer validation or trust
arbitrary authority hosts to work around that mismatch.

The API uses Functions Core Tools v4, installed separately through an approved
source. Run `npm run dev:api` after configuration. Missing Core Tools is an
explicit prerequisite failure, not a working local API. The production bundle
is `api/dist/`; its entry point is declared in `api/package.json`.

Create ignored `api/local.settings.json` locally with `IsEncrypted: false`,
`Values.FUNCTIONS_WORKER_RUNTIME: "node"` and these environment values:

| API setting | Meaning |
|-------------|---------|
| `ENTRA_TENANT_ID` | Approved customer directory ID |
| `ENTRA_ISSUER` | Exact issuer from that tenant's trusted discovery document |
| `ENTRA_JWKS_URL` | Trusted HTTPS signing-key URL from the same document |
| `ENTRA_API_CLIENT_ID` | API audience/client ID, using v2 tokens |
| `ENTRA_SPA_CLIENT_ID` | Only permitted browser client |
| `ENTRA_API_SCOPE` | Delegated scope claim value, e.g. `Events.Access` |
| `EVENT_CREATOR_OBJECT_ID` | Verified initial creator's customer object ID |
| `EVENTS_TABLE_ENDPOINT` | HTTPS application storage endpoint |
| `EVENTS_TABLE_NAME` | Precreated application table name |

Functions host storage settings depend on the approved hosting plan and local
host setup. The current data adapter requires HTTPS plus DefaultAzureCredential
and does not accept a browser token or a storage connection string. A local
developer needs separately approved data access; configuration does not create
a table or grant access. Azurite integration is not yet provided or verified.
Never use an emulated/local identity bypass in a production build.

## Threat model and enforced controls

Treat callers, browser state, token contents before verification, body fields,
pagination cursors and client ownership claims as untrusted. Protect private
management data, owner/creator grants, immutable audits, identity sessions and the
cloud bill. A directory administrator, application creator and event owner
are separate trust boundaries.

| Threat | Current control |
|--------|-----------------|
| Forged/wrong API token | Fixed JWT metadata/claims; negative tests |
| Management escalation | Owner grants; explicit Quick-only public setup/games |
| Anonymous score changes | Public edits allowed; unverified actor audit |
| Lost response/replay | UUID idempotency; atomic metadata/owner writes |
| Oversized writes/reads | Streaming body cap; bounded discovery pages |
| Request floods | Durable quotas; bounded conflict retries |
| Quota-store outage | Fail closed, no unlimited in-memory fallback |
| Secret/private-data leakage | Managed identity; safe diagnostic fields |
| Stale/logout UI | Abort reads; session expiry; provider logout; no-store |

Ordinary JSON writes are limited to 4 KiB, event names to 100 characters and authorization
headers to 8 KiB. Discovery scans at most 50 metadata rows/page and rechecks
active state (public) or membership (private) before returning each event.
Public counters are shared site/event budgets, not per-person limits.
Public discovery permits 240 reads per site/minute and public workspace reads
240 per event/minute; public score reads share the 600-unit event budget above.
Write, identity, private event/setup, catalog and legacy tester setup limits
are unchanged. ETag counters still enforce budgets across API instances and
quota-store failures fail closed. Conflicting counter writes use short bounded
exponential jitter between at most sixteen attempts, rather than retrying
in lockstep. Retry delays start at 25 ms with capped 500 ms jitter; the durable
counter never rolls a newer window backward after a slow read or clock skew.
`REQUEST_LIMIT_EXCEEDED` identifies a full budget;
`REQUEST_LIMIT_CONTENTION` identifies exhausted conflict retries. Both remain
429 responses with `Retry-After`, never permission to bypass the counter.
These application budgets are independent
of Functions memory, HTTP concurrency and scale-out ceilings: adding compute
does not increase them or remedy an exhausted shared quota.
Private quotas are 20 identity reads, 60 event
reads, 10 creates and 10 archive/restore requests per user/minute. Reusing an
idempotency key with changed
content or identity conflicts rather than overwriting. Real key rotation,
provider outages and storage transaction behavior still need integration tests.

Fixed-minute quotas allow bursts across minute boundaries. Counters are one
reused row per identity/endpoint, not an unbounded row per minute, and remain
application data subject to the eventual deletion policy. A valid but uninvited
directory identity can still consume authentication, quota/storage operations
and bounded event-discovery work; it cannot read event data.

Missing entity handling checks the exact Table Storage `ResourceNotFound`
service code, including the SDK's nested `details.odataError.code` shape.
A missing table, an unclassified 404 or a permission/outage error is not an
empty event list or an unlimited quota. A loopback HTTP test exercises actual
SDK error deserialization and first-counter creation without Azure credentials.
Service-failure logs contain bounded error type/code/status and network-cause
codes plus invocation IDs, never raw exception messages, bodies or tokens.

These are application limits, NOT a global ingress or volumetric DDoS defense.
Requests with bad tokens can reach Functions before authentication; request
bytes may reach the platform before the handler's streaming cap. Multi-account
signup, OTP email abuse, signature-verification load, cold starts, storage/JWKS
availability and invocation/logging costs remain material. Configure platform
body/concurrency/scale limits, narrow CORS, provider abuse controls and bounded
telemetry during the approved deployment design. Confirm actual multi-instance
behavior, rather than relying solely on mock counter tests.

An enforceable pre-authentication edge limit/WAF/APIM would change resources
and costs and is not included or approved. Accept that residual risk explicitly
or approve a scoped edge proposal before exposing production APIs. Do not call
direct Functions exposure fully abuse-proof. Budget alerts are not hard caps.

Provider-managed OTP delivery needs mailbox/spam/quarantine, resend/throttling
and expired-code verification. Core External ID has a shared first-50,000-MAU
free tier; default OTP email is not separately priced in the reviewed table,
which is not a promise of unlimited sending or guaranteed delivery. Branded
mail needs a provider extension and ACS/another relay with separate cost and
permissions. Automated invitation email is separate scope.

Run `npm run check:dependencies` for high/critical production dependency
advisories and `npm audit` for the whole toolchain. A production-only audit
does not clear development-tool advisories. Do not expose Vite/Vitest/test
servers publicly. CI runs all named tests; a clean type/lint run is not proof
of secure deployed identity or storage configuration.

Before production, review implemented auth/data flows and deployed settings.
Exercise missing/expired/forged/wrong-audience tokens, membership revocation,
cross-event requests, owner-vs-creator separation, idempotency races, actual
quota conflicts across instances and storage/JWKS failures. Add score-specific
bounds, object permission tests, concurrent edits and audit transactions before
shipping score endpoints.

Create operational alerts for authentication failures, authorization denials,
throttles, service failures, anomalous writes and cost. Current structured
diagnostics contain only code/status/invocation ID; dashboards, alert rules,
sampling/retention and diagnostic costs are not yet provisioned. Do not log
JWTs, OTPs, request bodies, emails or full exceptions containing private data.

## Reproducible infrastructure scaffold

The separately approved [test-only Bicep definitions](../infra/README.md) contain
pinned modules and an unconfigured environment parameter template. These were
used to provision the test foundation. Stateful retained storage is separated
from replaceable compute/host storage, with deterministic names and no real
credentials/account identifiers in this public repo.

The scoped design should cover standalone Functions/hosting/host storage,
application Table Storage, table-scoped managed-identity data roles, required
host-storage roles, minimal telemetry, CORS/settings and approved scale/cost
controls. An infrastructure operator needs reviewed provisioning/role-assignment
permissions. The application pipeline identity has only Website Contributor on
the test API; neither that identity nor runtime identity may grant roles or
administer the customer directory. Host-storage roles depend on the plan.
No wildcard Owner/Contributor data-runtime grant.

Inventory/adopt the existing SWA and DNS explicitly as existing/retained
resources; do not redeclare them as disposable defaults. Review a what-if before
any future deployment. Never use complete-mode resource-group deletion to
reconcile this app. Existing domain bindings, registrar records and the
frontend workflow remain intact until an approved replacement is ready.

### Provisioning and bootstrap approval checklist

1. Approve deployment subscription/resource scope, region/hosting plan,
   non-production isolation, scale limits, telemetry costs and residual edge
   risk. Recheck availability/pricing; no always-ready instances by default.
2. Approve a dedicated customer tenant's country/region (immutable), domain,
   billing link and directory admin/recovery ownership. Do not repurpose the
   corporate tenant or move the existing hosting subscription into this tenant.
3. Approve separate SPA/API registrations per environment, exact callback/
   logout origins, v2 API audience, OTP user flow and delegated API-only scope
   consent. Do not grant Graph directory-wide access or customer admin roles.
4. Approve the resource IaC scaffold, then review what-if before execution.
   Create application/host storage and narrowly scoped API managed identity;
   verify actual identity permissions and denied access outside its table.
5. After verified customer sign-in, independently verify the intended creator's
   tenant/object ID and set the one-time creator configuration. Record the
   private operational evidence outside source control. No first-user bootstrap.
6. Approve API deployment identity/workflow and environment settings separately;
   keep the existing frontend workflow. No browser/deployment secret in commits.
7. Prove real OTP, token/API isolation, Azure Table transactions/quotas and
   restore checks on the approved test target before production cutover.

### Recreation is not restoration

- **Code/compute:** rebuild pinned source/lockfile and approved IaC; verify
  artifacts and configuration.
- **Event/score/audit data:** restore a separately protected consistent backup,
  not an empty recreated table.
- **External ID:** retain tenant and customer object identities. A new tenant
  needs an approved identity remapping/migration, not just redeployed code.
- **Creator/owner grants:** restore trusted private mappings or repeat verified
  bootstrap. Never infer ownership from email.
- **DNS/domains/registrar/SWA:** retain/adopt existing assets and validate
  rebinding without losing domain control.
- **Secrets:** recreate/rotate privately and update the appropriate secret store.
  IaC output is not secret recovery.
- **GitHub:** restore approved environments/permissions and verify exact artifact
  deployment. Source files do not restore secret values or external trust.

Retention, deletion obligations, RPO (acceptable data loss) and RTO (time to
recover) remain user decisions. Do not invent a backup frequency or claim
Table Storage has built-in point-in-time recovery. Before real scores, approve
a consistent, encrypted export/backup with a schema version, snapshot boundary,
checksums, access separation, retention and deletion handling. The backup must
cover event/membership/round/score/revision relationships as implemented, not
just current totals. An audit log or LRS replication alone is not a backup.

Rehearse restore into isolated storage with a frozen write boundary or a
documented snapshot/change sequence. Verify counts/checksums, relationship
integrity, immutable audit ordering, identity mapping, memberships, revoked
access, idempotent retry behavior, required new ETags and real authorized/
unauthorized API calls. Do not restore old ETags as active concurrency tokens.
Keep backup data out of public CI artifacts, fixtures and this repository.

Any future teardown needs an explicit reviewed resource list and user approval.
Retain the external tenant/users, protected application data/backups, DNS/
registrar/domain ownership and GitHub recovery configuration by default.
First verify an independent usable backup, stop writes, document last-good
revision/configuration and confirm a tested restore path. Removing compute
does not authorize deleting data, identities, DNS, roles or the resource group.
Teardown scripts and restore automation are not implemented.
