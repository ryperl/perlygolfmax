import { describe, expect, it } from 'vitest';
import { homeCourseFirst } from './course-order';

describe('home course first', () => {
  const courses = [{ name: 'Fictional Links' }, { name: 'Fictional Meadows Country Club' }, { name: 'Fictional Pines' }];

  it('moves the home course to the top and keeps the rest in order', () => {
    expect(homeCourseFirst(courses, 'fictional meadows').map((course) => course.name))
      .toEqual(['Fictional Meadows Country Club', 'Fictional Links', 'Fictional Pines']);
  });

  it('leaves the list as it is when the home course is not saved', () => {
    expect(homeCourseFirst(courses, 'Fictional Dunes')).toEqual(courses);
  });
});
