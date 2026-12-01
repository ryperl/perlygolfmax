import { describe, expect, it } from 'vitest';
import { churchieEnabled } from './config.js';

describe('optional Churchie experiment configuration', () => {
  it('defaults on independently of deployment-required identity and storage settings', () => {
    expect(churchieEnabled({})).toBe(true);
    expect(churchieEnabled({ CHURCHY_GAME_ENABLED: 'true' })).toBe(true);
  });
  it.each(['false', '', 'TRUE', 'FALSE', '0', 'typo'])('fails closed for configured value %j', (value) => {
    expect(churchieEnabled({ CHURCHY_GAME_ENABLED: value })).toBe(false);
  });
  it('re-evaluates an explicit kill switch when the runtime reads the environment again', () => {
    const env: NodeJS.ProcessEnv = {};
    expect(churchieEnabled(env)).toBe(true);
    env.CHURCHY_GAME_ENABLED = 'false';
    expect(churchieEnabled(env)).toBe(false);
    env.CHURCHY_GAME_ENABLED = 'true';
    expect(churchieEnabled(env)).toBe(true);
  });
});
