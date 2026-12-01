import { describe, expect, it } from 'vitest';
import { churchieFixture } from '../domain/churchie.test-support.js';
import { churchieV2Fixture } from '../domain/churchie-v2.test-support.js';
import { churchieV3Fixture } from '../domain/churchie-v3.test-support.js';
import { isChurchieDefinition } from './churchie.js';
import { ChurchieNamesClientUpdateRequired, churchieNamesRoundScores, requireChurchieNames, requireChurchieNamesInValue } from './churchie-names.js';
import { decodeRoundScores, isRoundScores } from './scoring.js';
import { leanRoundScores } from './lean-round-scores.js';

describe('Churchie custom-name compatibility', () => {
  it('accepts bounded custom names in every unchanged rules version and retains all old literal names', () => {
    for (const game of [churchieFixture().game, churchieV2Fixture().game, churchieV3Fixture().game]) {
      expect(isChurchieDefinition(game)).toBe(true);
      expect(() => { requireChurchieNames([game], false); }).not.toThrow();
      const custom = { ...game, name: 'Fictional group challenge' };
      expect(isChurchieDefinition(custom)).toBe(true);
      expect(() => { requireChurchieNames([custom], false); }).toThrow(ChurchieNamesClientUpdateRequired);
      expect(() => { requireChurchieNames([custom], true); }).not.toThrow();
      for (const name of ['', ' ', 'x'.repeat(101), 'Fictional\nname']) {
        expect(isChurchieDefinition({ ...game, name })).toBe(false);
      }
    }
    expect(() => { requireChurchieNames([{ ...churchieV3Fixture().game, name: 'Churcie' }], false); }).not.toThrow();
  });

  it('round-trips marked full/lean custom names without loosening result coherence or guessing a missing capability', () => {
    const f = churchieV3Fixture();
    const base = f.round();
    if (!base.games) throw new Error('Missing fictional games.');
    const current = { ...base, churchyCustomNames: true as const, games: { ...base.games,
      configuration: { ...base.games.configuration, games: [{ ...f.game, name: 'Fictional custom Churchie' }] } } };
    expect(isRoundScores(current)).toBe(true);
    expect(decodeRoundScores(leanRoundScores(current, false, false, false, false, false, true))).toEqual(current);
    expect(() => churchieNamesRoundScores(current)).toThrow(ChurchieNamesClientUpdateRequired);
    expect(() => leanRoundScores(current, true, true, true, true, true)).toThrow(ChurchieNamesClientUpdateRequired);
    expect(isRoundScores({ ...current, churchyCustomNames: undefined })).toBe(false);
    for (const churchieCustomNames of [false, null, 1, 'true']) {
      expect(isRoundScores({ ...current, churchyCustomNames: churchieCustomNames })).toBe(false);
    }
    expect(isRoundScores({ ...current, games: { ...current.games,
      results: current.games.results.map((result) => ({ ...result, players: result.players.map((player) => ({ ...player, totalPoints: 999 })) })),
    } })).toBe(false);
    expect(churchieNamesRoundScores({ ...base, churchyCustomNames: true })).toEqual(base);
    expect(churchieNamesRoundScores(base, true)).toEqual({ ...base, churchyCustomNames: true });
  });

  it('fences custom names in nested immutable configurations and historical audit evidence without rewriting them', () => {
    const game = { ...churchieV3Fixture().game, name: 'Fictional historical game' };
    const history = { changes: [{ dotAwardAudit: [{ configuration: game }] }] };
    const original = JSON.stringify(history);
    expect(() => { requireChurchieNamesInValue(history); }).toThrow(ChurchieNamesClientUpdateRequired);
    expect(JSON.stringify(history)).toBe(original);
    expect(() => { requireChurchieNamesInValue({ before: [churchieFixture().game], after: [churchieV3Fixture().game] }); }).not.toThrow();
  });
});
