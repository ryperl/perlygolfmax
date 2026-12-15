import type { PublicScoreIdentity } from '../../../src/domain/public-access.js';
import type { QuickHandicapFixResult } from '../../../src/domain/quick-round.js';
import type { DotAwardAudit } from '../../../src/domain/dot-audit.js';
import type { RoundCorrectionInput, RoundReviewWarning } from '../../../src/domain/round-corrections.js';
import { isHandicapIndex } from '../../../src/contracts/catalog.js';
import { isEventRevision, isRecord, isUuid } from '../../../src/contracts/events.js';
import { isRoundCorrectionInput } from '../../../src/contracts/round-corrections.js';

export const quickIndexFixKey = (requestId: string) => `quick-index-fix:${requestId}`;

/** What a retry must repeat exactly to replay a stored Quick round HI fix. */
export interface QuickIndexFixBinding {
  readonly eventId: string;
  readonly playerId: string;
  readonly handicapIndexValue: string;
  readonly expectedHandicapIndexValue: string | null;
  readonly expectedEtag: string;
}

/**
 * The immutable receipt of every acknowledged Quick round HI fix, so an identical retry always replays. When the fix
 * changed a started round (`roundUpdated`), it also holds the audit: like an organizer correction it keeps the
 * original capture and cards and records the inputs before and after, but the writer is the public round link.
 */
export interface QuickIndexFixReceipt {
  readonly id: string;
  readonly roundId: string;
  readonly binding: QuickIndexFixBinding;
  readonly observationId: string;
  readonly roundUpdated: boolean;
  readonly before?: RoundCorrectionInput;
  readonly after?: RoundCorrectionInput;
  readonly warnings?: readonly RoundReviewWarning[];
  readonly dotAwardAudit?: readonly DotAwardAudit[];
  readonly recordedAt: string;
  readonly recordedBy: PublicScoreIdentity;
}

function isBinding(value: unknown): value is QuickIndexFixBinding {
  if (!isRecord(value)) return false;
  const expected = value.expectedHandicapIndexValue;
  return isUuid(value.eventId) && isUuid(value.playerId) && isHandicapIndex(value.handicapIndexValue)
    && (expected === null || isHandicapIndex(expected)) && isEventRevision(value.expectedEtag);
}

export function isQuickIndexFixReceipt(value: unknown): value is QuickIndexFixReceipt {
  if (!isRecord(value) || !isUuid(value.id) || !isUuid(value.roundId) || !isUuid(value.observationId)) return false;
  if (!isBinding(value.binding) || typeof value.roundUpdated !== 'boolean') return false;
  if (value.roundUpdated && !isCorrectionAudit(value)) return false;
  if (typeof value.recordedAt !== 'string') return false;
  if (!Number.isFinite(Date.parse(value.recordedAt))) return false;
  const actor = value.recordedBy;
  return isRecord(actor) && actor.kind === 'public-score' && actor.eventId === value.binding.eventId;
}

/** A fix that changed the round must carry the inputs before and after and its review warnings. */
function isCorrectionAudit(value: Record<string, unknown>): boolean {
  return isRoundCorrectionInput(value.before) && isRoundCorrectionInput(value.after) && Array.isArray(value.warnings);
}

export function sameBinding(left: QuickIndexFixBinding, right: QuickIndexFixBinding): boolean {
  return left.eventId === right.eventId && left.playerId === right.playerId
    && left.handicapIndexValue === right.handicapIndexValue
    && left.expectedHandicapIndexValue === right.expectedHandicapIndexValue
    && left.expectedEtag === right.expectedEtag;
}

export function fixResult(
  binding: QuickIndexFixBinding, requestId: string, roundUpdated: boolean,
): QuickHandicapFixResult {
  return { eventId: binding.eventId, playerId: binding.playerId, requestId,
    handicapIndexValue: binding.handicapIndexValue, roundUpdated };
}
