import type { EventsClient } from './events';
import type { SetupClient } from './setup';
import type { ScoresClient } from './scoring';
import { createScoresClient } from './scoring';
import type { PublicLeaderboardClient } from './public-leaderboard';
import type { PublicPurseClient } from './public-purse';
import { createPrivateRequest, PrivateRequestError, readPrivateValue } from './private-request';
import { isEventPage, isRecord, isUuid } from '../contracts/events';
import { isEventWorkspace } from '../contracts/setup';
import { isEventLeaderboardView } from '../contracts/event-leaderboard';
import { isEventPurseView } from '../contracts/purse-settings';
import { isPublicScoreIdentity } from '../contracts/public-access';
import { isPublicPurseSummary } from '../contracts/public-purse';
import { publicPurseSummary } from '../domain/public-purse';
import { publicLeaderboardSummary } from '../domain/public-leaderboard';
import { isPublicLeaderboardSummary } from '../contracts/public-leaderboard';
import { isEventSkinsDetails } from '../contracts/event-skins-details';
import { isPlayerWinningsBreakdown } from '../contracts/winnings-breakdown';
import { expandSkinsDetails, expandSkinsSummary } from '../contracts/compact-event-skins';
import { createQuickRoundClient } from './quick-round';
import type { QuickRoundClient } from './quick-round';
import { preservesProtectedGameDefinitions } from '../domain/internal-game-management';

export interface PublicServices {
  readonly quickRounds?: QuickRoundClient;
  readonly events: Pick<EventsClient, 'list'>;
  readonly setup: SetupClient;
  readonly scores: ScoresClient;
  readonly leaderboard: PublicLeaderboardClient;
  readonly purse: PublicPurseClient;
}

export function createPublicServices(apiUrl: string, send: typeof fetch = fetch): PublicServices {
  const noToken = () => Promise.reject(new Error('Public scoring must not acquire an account token.'));
  const root = `${apiUrl}/public`;
  const request = createPrivateRequest(root, noToken, send, 4096, 'None');
  const rawScores = createScoresClient(root, noToken, send, 'None');
  const denied = () => Promise.reject(new PrivateRequestError(403, 'Organizer sign-in is required for management and audit history.'));
  function path(eventId: string): string {
    if (!isUuid(eventId)) throw new Error('Invalid event identifier.');
    return `events/${eventId}`;
  }
  const setup: SetupClient = {
    async load(eventId, signal) {
      const value = await readPrivateValue(request, `${path(eventId)}/workspace`, signal);
      if (!isEventWorkspace(value) || value.event.id !== eventId || value.event.role !== 'viewer'
        || value.publicAccess !== true || value.canViewScores !== true || value.viewerPlayerId !== undefined) {
        throw new Error('Invalid public event workspace. Nothing was loaded.');
      }
      return value;
    },
    save: denied, refreshIndices: denied,
  };
  const scores: ScoresClient = {
    async load(eventId, roundId, signal) {
      const value = await rawScores.load(eventId, roundId, signal);
      if (value.permissions?.role !== 'public') throw new Error('Invalid public score permissions. Nothing was loaded.');
      return value;
    },
    async save(eventId, roundId, playerId, holeNumber, score, etag, requestId, signal, inputRevision) {
      const value = await rawScores.save(eventId, roundId, playerId, holeNumber, score, etag, requestId, signal, inputRevision);
      if (value.round.permissions?.role !== 'public' || !isPublicScoreIdentity(value.change.recordedBy)
        || value.change.recordedBy.eventId !== eventId) {
        throw new Error('Invalid public save acknowledgement. The outcome is uncertain; keep your changes and refresh saved data before retrying.');
      }
      return value;
    },
    history: denied,
    async saveKp(eventId, roundId, selection, etag, requestId, signal) {
      // The shared client already checks the exact request, selection and public role. The returned round may
      // be newer than this change (another golfer reopened KP before a lost response was retried), so its
      // status is not compared with the request.
      if (!rawScores.saveKp) throw new Error('KP management unavailable.');
      return rawScores.saveKp(eventId, roundId, selection, etag, requestId, signal);
    },
    async saveGames(eventId, roundId, games, etag, requestId, signal) {
      const value = await rawScores.saveGames(eventId, roundId, games, etag, requestId, signal);
      const authorized = value.round.quickRound === true && value.round.permissions?.canManageGames === true
        || value.round.internalGamesSupported === true && preservesProtectedGameDefinitions(value.change.before, value.change.after);
      if (!authorized || value.round.permissions?.role !== 'public' || !isPublicScoreIdentity(value.change.recordedBy)
        || value.change.recordedBy.eventId !== eventId) {
        throw new Error('Public game save is uncertain. Your changes are kept. Retry or refresh saved data.');
      }
      return value;
    },
  };
  return {
    quickRounds: createQuickRoundClient(apiUrl, send),
    setup, scores,
    events: {
      async list(signal, cursor, status = 'active') {
        if (status !== 'active' || cursor !== undefined && (!cursor || cursor.length > 2048)) throw new Error('Only active events are publicly available.');
        const query = new URLSearchParams();
        if (cursor) query.set('continuationToken', cursor);
        const value = await request(`events${query.size ? `?${query.toString()}` : ''}`, signal);
        if (!isEventPage(value) || value.events.some((event) => event.status !== 'active' || event.role !== 'viewer')) {
          throw new Error('Invalid public event list. Nothing was loaded.');
        }
        return value;
      },
    },
    leaderboard: {
      async details(eventId, signal) {
        const value = await readPrivateValue(request, `${path(eventId)}/leaderboard?view=event-skins-details&format=compact`, signal);
        const detail = expandSkinsDetails(value) ?? (isEventSkinsDetails(value) ? value : null);
        if (!detail || detail.eventId !== eventId) throw new Error('Skins details are unavailable right now. Refresh to retry.');
        return detail;
      },
      async load(eventId, signal, kind = 'overall') {
        const value = await readPrivateValue(request, `${path(eventId)}/leaderboard?view=${kind}${kind === 'event-skins' ? '&format=compact' : ''}`, signal);
        if (kind === 'event-skins') {
          const expanded = expandSkinsSummary(value);
          if (expanded?.workspace.event.id === eventId) return expanded;
          if (isRecord(value) && value.kind === 'event-skins-summary-compact') throw new Error('Invalid public leaderboard.');
        }
        if (isPublicLeaderboardSummary(value) && value.kind === kind && value.workspace.event.id === eventId) return value;
        if (isEventLeaderboardView(value) && value.workspace.event.id === eventId
          && value.workspace.publicAccess === true && value.workspace.event.role === 'viewer') return publicLeaderboardSummary(value, kind);
        throw new Error('Invalid public leaderboard.');
      },
    },
    purse: {
      async player(eventId, playerId, signal) {
        if (!isUuid(playerId)) throw new Error('Invalid player identifier.');
        const value = await readPrivateValue(request, `${path(eventId)}/purse?view=player&playerId=${encodeURIComponent(playerId)}`, signal);
        if (!isPlayerWinningsBreakdown(value) || value.eventId !== eventId || value.playerId !== playerId) throw new Error('Player winnings are unavailable right now. Refresh to retry.');
        return value;
      },
      async load(eventId, signal) {
        const value = await readPrivateValue(request, `${path(eventId)}/purse?view=summary`, signal);
        if (isPublicPurseSummary(value) && value.eventId === eventId) return value;
        if (isEventPurseView(value) && value.workspace.event.id === eventId
          && value.workspace.publicAccess === true && value.workspace.event.role === 'viewer') return publicPurseSummary(value);
        throw new Error('Invalid public winnings response.');
      },
      save: denied,
    },
  };
}
