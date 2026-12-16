import { describe, expect, it } from 'vitest';
import { catalogFixture, identifier, manifest, tee } from '../../test/catalog-fixtures.js';
import { creator, event, member } from '../../test/fixtures.js';
import { publicFixture } from '../public-access/test-support.js';
import { TableCourseCatalog } from './courses.js';
import { TablePlayerCatalog } from './players.js';
import { TableQuickRoundStore } from '../quick-round/store.js';
import { TableWorkspaceStore } from '../setup/store.js';
import { TableCourseActivity } from './course-activity.js';

const isOrganizer = (identity: { readonly objectId: string }) => identity.objectId === creator.objectId;
const deactivatedAt = '2026-12-16T12:00:00.000Z';

/** A catalog with one published course and the activity store under test, on a fixed clock. */
async function fixture() {
  const f = catalogFixture();
  const version = await f.publish();
  const activity = new TableCourseActivity(f.table, isOrganizer, () => Date.parse(deactivatedAt));
  const quick = new TableQuickRoundStore(f.table, f.workspace);
  const current = async () => {
    const entry = (await f.courses.list(creator)).courses.find((course) => course.id === version.courseId);
    if (!entry) throw new Error('Missing fictional course entry.');
    return entry;
  };
  const deactivate = async () => activity.deactivate(creator, version.courseId, (await current()).etag, identifier(900));
  return { ...f, version, activity, quick, current, deactivate };
}

describe('organizer course activity', () => {
  it('hides an inactive course from Quick round selection, keeps it for the organizer, and reactivates it', async () => {
    const f = await fixture();
    const inactive = await f.deactivate();
    expect(inactive.inactiveAt).toBe(deactivatedAt);
    expect((await f.quick.courses()).items).toEqual([]);
    expect(await f.current()).toMatchObject({ id: f.version.courseId, inactiveAt: deactivatedAt });
    expect(f.rows.get(`catalog:course:${f.version.courseId}|course-deactivate:${identifier(900)}`)?.kind)
      .toBe('course-deactivate');

    const active = await f.activity.reactivate(creator, f.version.courseId, inactive.etag, identifier(901));
    expect(active.inactiveAt).toBeUndefined();
    expect((await f.quick.courses()).items.map((course) => course.id)).toEqual([f.version.courseId]);
  });

  it('replays a lost acknowledgement and refuses a stale revision, a repeated change or a reused request ID', async () => {
    const f = await fixture();
    const before = await f.current();
    f.submit.mockImplementationOnce((actions) => {
      f.apply(actions);
      return Promise.reject(new Error('Fictional lost acknowledgement'));
    });
    await expect(f.activity.deactivate(creator, before.id, before.etag, identifier(902))).rejects.toThrow('lost');
    const replayed = await f.activity.deactivate(creator, before.id, before.etag, identifier(902));
    expect(replayed.inactiveAt).toBe(deactivatedAt);

    await expect(f.activity.reactivate(creator, before.id, before.etag, identifier(903)))
      .rejects.toMatchObject({ code: 'COURSE_CHANGED' });
    await expect(f.activity.deactivate(creator, before.id, replayed.etag, identifier(904)))
      .rejects.toMatchObject({ code: 'COURSE_ALREADY_INACTIVE' });
    // The same retry identity with a different revision is a different request, never a silent replay.
    await expect(f.activity.deactivate(creator, before.id, replayed.etag, identifier(902)))
      .rejects.toMatchObject({ code: 'COURSE_REQUEST_CONFLICT' });
  });

  it('refuses to reactivate an active course and reports an unknown course', async () => {
    const f = await fixture();
    const { etag } = await f.current();
    await expect(f.activity.reactivate(creator, f.version.courseId, etag, identifier(905)))
      .rejects.toMatchObject({ code: 'COURSE_ALREADY_ACTIVE' });
    await expect(f.activity.deactivate(creator, 'ghin:99:98', etag, identifier(906)))
      .rejects.toMatchObject({ status: 404, code: 'COURSE_NOT_FOUND' });
  });

  it('is organizer-only', async () => {
    const f = await fixture();
    const { etag } = await f.current();
    await expect(f.activity.deactivate(member, f.version.courseId, etag, identifier(907)))
      .rejects.toMatchObject({ status: 403 });
  });

  it('keeps a course inactive when the organizer publishes a new version of it', async () => {
    const f = await fixture();
    const inactive = await f.deactivate();
    const changedTee = { ...tee, name: 'Fictional Changed Tee' };
    const republished = await f.publish(identifier(908), manifest, [changedTee], inactive.etag);
    expect(republished.id).not.toBe(f.version.id);
    expect(await f.current()).toMatchObject({ currentVersionId: republished.id, inactiveAt: deactivatedAt });
  });
});

describe('rounds and inactive courses', () => {
  /** A saved organizer event on the fictional course, plus a second, unused course to switch to. */
  async function roundsFixture() {
    const f = await publicFixture();
    const courses = new TableCourseCatalog(f.table, isOrganizer);
    const activity = new TableCourseActivity(f.table, isOrganizer);
    const entry = async (courseId: string) => {
      const found = (await courses.list(creator)).courses.find((course) => course.id === courseId);
      if (!found) throw new Error('Missing fictional course entry.');
      return found;
    };
    const deactivate = async (courseId: string, requestId: string) =>
      activity.deactivate(creator, courseId, (await entry(courseId)).etag, requestId);
    const workspace = new TableWorkspaceStore(f.table, courses, new TablePlayerCatalog(f.table, () => false), isOrganizer);
    const quick = new TableQuickRoundStore(f.table, workspace);
    const savedCourseId = f.input.rounds[0]?.courseId ?? '';
    return { ...f, workspace, quick, deactivate, savedCourseId };
  }

  it('lets a saved round keep a course that became inactive', async () => {
    const f = await roundsFixture();
    await f.deactivate(f.savedCourseId, identifier(910));
    const saved = await f.workspace.get(creator, event.id);
    const renamed = { ...f.input, rounds: f.input.rounds.map((round) => ({ ...round, name: 'Fictional renamed round' })) };
    const result = await f.workspace.save(creator, event.id, renamed, saved.etag);
    expect(result.rounds[0]?.name).toBe('Fictional renamed round');
  });

  it('refuses a new event round on an inactive course', async () => {
    const f = await roundsFixture();
    await f.deactivate(f.savedCourseId, identifier(913));
    const saved = await f.workspace.get(creator, event.id);
    const first = f.input.rounds[0];
    if (!first) throw new Error('Missing fictional round.');
    const added = { ...first, id: identifier(914), name: 'Fictional added round' };
    const input = { ...f.input, rounds: [...f.input.rounds, added] };
    await expect(f.workspace.save(creator, event.id, input, saved.etag))
      .rejects.toMatchObject({ status: 409, code: 'COURSE_INACTIVE' });
  });

  it('finishes an admitted Quick round creation even if its course goes inactive before the retry', async () => {
    const f = await roundsFixture();
    const quickId = identifier(915);
    // The first attempt wrote the event header, then lost its connection before publishing setup.
    const publish = f.workspace.save.bind(f.workspace);
    let interrupted = false;
    f.workspace.save = (...args) => {
      if (!interrupted) {
        interrupted = true;
        return Promise.reject(new Error('Fictional interrupted creation'));
      }
      return publish(...args);
    };
    await expect(f.quick.create(quickId, f.input)).rejects.toThrow('interrupted');
    await f.deactivate(f.savedCourseId, identifier(916));
    const created = await f.quick.create(quickId, f.input);
    expect(created.rounds[0]?.courseId).toBe(f.savedCourseId);
  });

  it('refuses a new Quick round on an inactive course before anything is created', async () => {
    const f = await roundsFixture();
    await f.deactivate(f.savedCourseId, identifier(911));
    const quickId = identifier(912);
    await expect(f.quick.create(quickId, f.input)).rejects.toMatchObject({ status: 409, code: 'COURSE_INACTIVE' });
    await expect(f.table.getEntity(quickId, 'event')).rejects.toMatchObject({ statusCode: 404 });
  });
});
