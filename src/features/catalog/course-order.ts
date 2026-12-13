/** The group's home course, always first in setup's course dropdowns (chosen by the user on 2026-12-13). */
export const homeCourseName = 'Bear Creek';

/**
 * Puts courses whose name contains the home course name first, keeping every other course in its
 * catalog order. The match ignores case, so "Bear Creek Country Club" counts.
 */
export function homeCourseFirst<T extends { readonly name: string }>(courses: readonly T[],
  home: string = homeCourseName): readonly T[] {
  const needle = home.trim().toLowerCase();
  if (!needle) return courses;
  const isHome = (course: T) => course.name.toLowerCase().includes(needle);
  return [...courses.filter(isHome), ...courses.filter((course) => !isHome(course))];
}
