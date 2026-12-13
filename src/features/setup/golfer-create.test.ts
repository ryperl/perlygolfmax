import { describe, expect, it } from 'vitest';
import { SessionExpiredError } from '../../client/events';
import { PrivateRequestError } from '../../client/private-request';
import { golferAttempt, isExpiredSession, isTooManyRequests, provesNothingCreated } from './golfer-create';

describe('creating a golfer safely', () => {
  it('reuses the request id only while the name and index stay the same', () => {
    const first = golferAttempt('Fictional Newcomer', '8.4', undefined);
    expect(golferAttempt('Fictional Newcomer', '8.4', first)).toBe(first);
    expect(golferAttempt('Fictional Newcomer', '8.5', first).requestId).not.toBe(first.requestId);
    expect(first.initialIndex).toEqual(expect.objectContaining({ value: '8.4', source: 'GHIN' }));
    expect(golferAttempt('Fictional Newcomer', '', undefined)).not.toHaveProperty('initialIndex');
  });

  it('treats only a first refusal of a golfer without an HI as proof nothing was created', () => {
    const plain = golferAttempt('Fictional Newcomer', '', undefined);
    const withIndex = golferAttempt('Fictional Newcomer', '8.4', undefined);
    const refused = new PrivateRequestError(400, 'invalid');
    expect(provesNothingCreated(refused, plain, false)).toBe(true);
    expect(provesNothingCreated(new PrivateRequestError(413, 'too large'), plain, false)).toBe(true);
    expect(provesNothingCreated(refused, plain, true)).toBe(false);
    expect(provesNothingCreated(refused, withIndex, false)).toBe(false);
    expect(provesNothingCreated(new PrivateRequestError(429, 'slow down'), plain, false)).toBe(false);
    expect(provesNothingCreated(new Error('network'), plain, false)).toBe(false);
  });

  it('recognizes an expired session and a request limit', () => {
    expect(isExpiredSession(new SessionExpiredError('Sign in again.'))).toBe(true);
    expect(isExpiredSession(new PrivateRequestError(401, 'Sign in again.'))).toBe(true);
    expect(isExpiredSession(new PrivateRequestError(403, 'No access.'))).toBe(false);
    expect(isTooManyRequests(new PrivateRequestError(429, 'slow down'))).toBe(true);
    expect(isTooManyRequests(new Error('network'))).toBe(false);
  });
});
