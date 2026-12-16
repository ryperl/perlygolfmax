import type { CourseCatalogEntry } from '../../domain/catalog';

/** Making a course inactive hides it from course pickers; making it active shows it again. */
export type CourseActivityChange = 'deactivate' | 'reactivate';

interface PendingChange {
  readonly etag: string;
  readonly change: CourseActivityChange;
  readonly requestId: string;
}

export function activityChangeFor(course: CourseCatalogEntry): CourseActivityChange {
  if (course.inactiveAt === undefined) return 'deactivate';
  return 'reactivate';
}

export function activityButtonLabel(course: CourseCatalogEntry): string {
  if (activityChangeFor(course) === 'deactivate') return 'Make inactive';
  return 'Make active';
}

export function activityDoneNotice(course: CourseCatalogEntry): string {
  if (course.inactiveAt === undefined) return `${course.name} is active and shows in course lists again.`;
  return `${course.name} is inactive. It is hidden from course lists; rounds already using it are unchanged.`;
}

/**
 * Keeps one retry identity per course for its unconfirmed change, so retrying after a lost response
 * replays the same request instead of applying a second change. Changing another course meanwhile
 * keeps it. A new revision or the opposite change for the same course gets a fresh one.
 */
export function courseActivityRetries(newId: () => string = () => crypto.randomUUID()) {
  const pending = new Map<string, PendingChange>();
  return {
    requestIdFor(course: CourseCatalogEntry, change: CourseActivityChange): string {
      const existing = pending.get(course.id);
      if (existing?.etag === course.etag && existing.change === change) return existing.requestId;
      const fresh = { etag: course.etag, change, requestId: newId() };
      pending.set(course.id, fresh);
      return fresh.requestId;
    },
    confirmed(courseId: string): void {
      pending.delete(courseId);
    },
  };
}

/** Replaces one course in the loaded list with the server's acknowledged entry. */
export function withUpdatedCourse(courses: readonly CourseCatalogEntry[],
  updated: CourseCatalogEntry): readonly CourseCatalogEntry[] {
  return courses.map((course) => {
    if (course.id === updated.id) return updated;
    return course;
  });
}

/**
 * Courses a round may pick. Inactive courses are hidden, except ones the round already uses
 * (its draft or saved choice), so an existing round never loses its course.
 */
export function selectableCourses(courses: readonly CourseCatalogEntry[],
  keepCourseIds: readonly (string | undefined)[]): readonly CourseCatalogEntry[] {
  return courses.filter((course) => course.inactiveAt === undefined || keepCourseIds.includes(course.id));
}
