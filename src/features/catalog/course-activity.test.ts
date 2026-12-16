import { describe, expect, it } from 'vitest';
import { fictionalEntry } from '../../client/catalog.test-support';
import {
  activityButtonLabel, activityChangeFor, courseActivityRetries, selectableCourses, withUpdatedCourse,
} from './course-activity';

const inactive = { ...fictionalEntry, etag: 'course-v2', inactiveAt: '2026-12-16T12:00:00Z' };
const other = { ...fictionalEntry, id: 'ghin:902:999', name: 'Fictional Other Course' };

describe('course activity helpers', () => {
  it('offers the change that flips the course', () => {
    expect(activityChangeFor(fictionalEntry)).toBe('deactivate');
    expect(activityButtonLabel(fictionalEntry)).toBe('Make inactive');
    expect(activityChangeFor(inactive)).toBe('reactivate');
    expect(activityButtonLabel(inactive)).toBe('Make active');
  });

  it('keeps one retry ID until the change is confirmed, and a new one for another revision', () => {
    let next = 0;
    const retries = courseActivityRetries(() => `request-${String(++next)}`);
    expect(retries.requestIdFor(fictionalEntry, 'deactivate')).toBe('request-1');
    expect(retries.requestIdFor(fictionalEntry, 'deactivate')).toBe('request-1');
    expect(retries.requestIdFor(inactive, 'reactivate')).toBe('request-2');
    retries.confirmed(inactive.id);
    expect(retries.requestIdFor(inactive, 'reactivate')).toBe('request-3');
  });

  it('keeps an unconfirmed course change while another course is changed and confirmed', () => {
    let next = 0;
    const retries = courseActivityRetries(() => `request-${String(++next)}`);
    expect(retries.requestIdFor(fictionalEntry, 'deactivate')).toBe('request-1');
    expect(retries.requestIdFor(other, 'deactivate')).toBe('request-2');
    retries.confirmed(other.id);
    expect(retries.requestIdFor(fictionalEntry, 'deactivate')).toBe('request-1');
  });

  it('replaces only the acknowledged course', () => {
    expect(withUpdatedCourse([fictionalEntry, other], inactive)).toEqual([inactive, other]);
  });

  it('hides inactive courses unless the round already uses them', () => {
    const inactiveOther = { ...other, inactiveAt: inactive.inactiveAt };
    expect(selectableCourses([inactive, inactiveOther], [undefined])).toEqual([]);
    expect(selectableCourses([inactive, inactiveOther], [inactive.id, undefined])).toEqual([inactive]);
  });
});
