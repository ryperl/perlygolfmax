import { HttpRequest, InvocationContext } from '@azure/functions';
import { describe, expect, it } from 'vitest';
import { withGameNegotiation } from './game-negotiation.js';
import { gameSettingsQuery } from '../../src/contracts/game-settings-negotiation.js';

const golfers = [
  '00000000-0000-4000-8000-000000037001', '00000000-0000-4000-8000-000000037002',
  '00000000-0000-4000-8000-000000037003', '00000000-0000-4000-8000-000000037004',
];
const gameId = '00000000-0000-4000-8000-000000037100';

/** A round read where golfer one claimed a Sandy, and the game now has only the specials given. */
function roundWith(kinds: readonly string[]) {
  const game = { id: gameId, name: 'Fictional Dots', kind: 'dots', version: 1, groupNumber: 1, playerIds: golfers,
    mode: 'individual', stakeMinor: 100, specials: kinds.map((kind) => ({ kind, units: 1 })) };
  const record = { number: 1, gameId, gameEtag: '"fictional-revision"', contests: [],
    players: [{ playerId: golfers[0], counts: { sandy: 1 }, calls: [] }] };
  return { games: { configuration: { games: [game] } }, cards: [{ holes: [{ score: { dots: [record] } }] }] };
}

const context = new InvocationContext({ invocationId: 'fictional-game-settings', logHandler: () => undefined });

function read(body: unknown, query: string) {
  const request = new HttpRequest({ method: 'GET', url: `https://fictional.example.test/api/fixture?${query}` });
  return withGameNegotiation(() => Promise.resolve({ status: 200, jsonBody: body }))(request, context);
}

describe('switched-off specials over HTTP', () => {
  it('tells an older browser to update instead of sending a claim it would still count', async () => {
    await expect(read(roundWith(['other']), '')).resolves.toMatchObject({
      status: 426, jsonBody: { code: 'GAME_SETTINGS_CLIENT_UPDATE_REQUIRED' },
    });
  });

  it('sends the round to a browser that leaves switched-off claims out', async () => {
    await expect(read(roundWith(['other']), gameSettingsQuery)).resolves.toMatchObject({ status: 200 });
  });

  it('leaves older browsers alone while every claimed special is still on', async () => {
    await expect(read(roundWith(['sandy']), '')).resolves.toMatchObject({ status: 200 });
  });
});
