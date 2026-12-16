import { HttpRequest, InvocationContext } from '@azure/functions';
import { describe, expect, it, vi } from 'vitest';
import { catalogFixture, identifier } from '../../test/catalog-fixtures.js';
import { creator, member } from '../../test/fixtures.js';
import { createCourseActivityHandler } from './course-activity-handlers.js';
import { TableCourseActivity } from './course-activity.js';
import type { CourseActivityAction } from './course-activity.js';

async function fixture(organizer = true) {
  const f = catalogFixture();
  const version = await f.publish();
  const isOrganizer = (identity: { readonly objectId: string }) => identity.objectId === creator.objectId;
  const api = {
    verify: vi.fn().mockResolvedValue(organizer ? creator : member),
    limiter: { check: vi.fn().mockResolvedValue(undefined) },
    canManageCatalog: isOrganizer,
    courseActivity: new TableCourseActivity(f.table, isOrganizer),
  };
  async function send(action: CourseActivityAction, body: unknown = {}, headers: Record<string, string> = {}) {
    const entry = (await f.courses.list(creator)).courses[0];
    if (!entry) throw new Error('Missing fictional course entry.');
    const courseId = encodeURIComponent(version.courseId);
    const request = new HttpRequest({
      method: 'POST', url: `https://fictional.example/api/organizer/courses/${courseId}/${action}`,
      params: { courseId: version.courseId },
      headers: { Authorization: 'Bearer fictional', 'Content-Type': 'application/json',
        'If-Match': entry.etag, 'Idempotency-Key': identifier(950), ...headers },
      body: { string: JSON.stringify(body) },
    });
    return createCourseActivityHandler(() => api, action)(request, new InvocationContext());
  }
  return { api, send };
}

describe('course activity API boundaries', () => {
  it('requires the organizer before spending the catalog write budget', async () => {
    const f = await fixture(false);
    expect((await f.send('deactivate')).status).toBe(403);
    expect(f.api.limiter.check).not.toHaveBeenCalled();
  });

  it('deactivates with an empty body and charges the organizer catalog write budget', async () => {
    const f = await fixture();
    const result = await f.send('deactivate');
    expect(result.status).toBe(200);
    expect(result.jsonBody).toMatchObject({ inactiveAt: expect.any(String) as unknown });
    expect(f.api.limiter.check).toHaveBeenCalledWith(creator, 'catalog-write');
  });

  it('rejects body fields, missing revisions and invalid request IDs', async () => {
    const f = await fixture();
    expect((await f.send('deactivate', { force: true })).status).toBe(400);
    expect((await f.send('deactivate', {}, { 'If-Match': '' })).status).toBe(400);
    expect((await f.send('reactivate', {}, { 'Idempotency-Key': 'invalid' })).status).toBe(400);
  });
});
