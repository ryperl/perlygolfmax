import { app } from '@azure/functions';
import type { HttpRequest, HttpResponseInit, InvocationContext } from '@azure/functions';
import type { AccountIdentity } from '../../../src/domain/events.js';
import { isCourseId } from '../../../src/contracts/catalog.js';
import { isEventRevision, isRecord, isUuid } from '../../../src/contracts/events.js';
import { ApiError } from '../errors.js';
import { failureDiagnostics } from '../diagnostics.js';
import { readJson, response } from '../http.js';
import type { VerifyIdentity } from '../identity.js';
import type { RequestLimiter } from '../limits.js';
import { requireManager } from './courses.js';
import type { CourseActivityAction, TableCourseActivity } from './course-activity.js';

export interface CourseActivityApi {
  readonly verify: VerifyIdentity;
  readonly limiter: RequestLimiter;
  readonly canManageCatalog: (identity: AccountIdentity) => boolean;
  readonly courseActivity: TableCourseActivity;
}

interface ActivityRequest {
  readonly courseId: string;
  readonly requestId: string;
  readonly expected: string;
}

/** Both actions take an empty body, the course revision in If-Match and a retry identity in Idempotency-Key. */
async function readActivityRequest(request: HttpRequest): Promise<ActivityRequest> {
  const courseId = request.params.courseId;
  if (!isCourseId(courseId)) throw new ApiError(400, 'INVALID_COURSE_ID');
  const requestId = request.headers.get('Idempotency-Key');
  if (!isUuid(requestId)) throw new ApiError(400, 'INVALID_REQUEST_ID');
  const expected = request.headers.get('If-Match');
  if (!isEventRevision(expected) || expected.includes(',')) throw new ApiError(400, 'REVISION_REQUIRED');
  const body = await readJson(request);
  if (!isRecord(body) || Object.keys(body).length > 0) throw new ApiError(400, 'INVALID_COURSE_ACTIVITY');
  return { courseId, requestId, expected };
}

export function createCourseActivityHandler(resolve: () => CourseActivityApi, action: CourseActivityAction) {
  return async (request: HttpRequest, context: InvocationContext): Promise<HttpResponseInit> => {
    try {
      const api = resolve();
      const identity = await api.verify(request.headers.get('authorization'));
      requireManager(identity, api.canManageCatalog);
      await api.limiter.check(identity, 'catalog-write');
      if (request.method !== 'POST') return response(405, { code: 'METHOD_NOT_ALLOWED' });
      const { courseId, requestId, expected } = await readActivityRequest(request);
      const activity = api.courseActivity;
      if (action === 'deactivate') {
        return response(200, await activity.deactivate(identity, courseId, expected, requestId));
      }
      return response(200, await activity.reactivate(identity, courseId, expected, requestId));
    } catch (error) {
      const status = error instanceof ApiError ? error.status : 503;
      const code = error instanceof ApiError ? error.code : 'SERVICE_UNAVAILABLE';
      const details = { code, action, status, invocationId: context.invocationId };
      if (status >= 500) context.error('Course activity change failed', { ...details, ...failureDiagnostics(error) });
      else context.warn('Course activity change rejected', details);
      return response(status, { code });
    }
  };
}

export function registerCourseActivity(resolve: () => CourseActivityApi): void {
  const actions: readonly CourseActivityAction[] = ['deactivate', 'reactivate'];
  for (const action of actions) app.http(`course-activity-${action}`, {
    route: `organizer/courses/{courseId}/${action}`, methods: ['POST'], authLevel: 'anonymous',
    handler: createCourseActivityHandler(resolve, action),
  });
}
