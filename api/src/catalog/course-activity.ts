import type { TableClient } from '@azure/data-tables';
import type { CourseCatalogEntry } from '../../../src/domain/catalog.js';
import type { AccountIdentity } from '../../../src/domain/events.js';
import { ApiError } from '../errors.js';
import { canonical, digest, isConflict, optionalRow, revision } from './entities.js';
import type { StoredRow } from './entities.js';
import { courseEntryKey, courseInactiveAt, coursePartition, requireManager, storedCourseEntry } from './courses.js';
import type { CatalogPermission } from './courses.js';

/** Deactivate hides a course from course pickers; reactivate shows it again. */
export type CourseActivityAction = 'deactivate' | 'reactivate';

interface ActivityChange {
  readonly identity: AccountIdentity;
  readonly courseId: string;
  readonly expected: string;
  readonly requestId: string;
  readonly action: CourseActivityAction;
}

/**
 * Organizer-only switch that hides a catalog course from Quick round and event setup course pickers.
 *
 * Rounds that already use an inactive course keep it: their course version was captured when they were
 * saved. Every change is conditional on the course entry's revision and leaves an audit receipt. Retrying
 * a request with the same Idempotency-Key returns the same outcome.
 */
export class TableCourseActivity {
  constructor(
    private readonly table: TableClient,
    private readonly allowed: CatalogPermission,
    private readonly now: () => number = Date.now,
  ) {}

  async deactivate(identity: AccountIdentity, courseId: string, expected: string,
    requestId: string): Promise<CourseCatalogEntry> {
    requireManager(identity, this.allowed);
    return this.change({ identity, courseId, expected, requestId, action: 'deactivate' });
  }

  async reactivate(identity: AccountIdentity, courseId: string, expected: string,
    requestId: string): Promise<CourseCatalogEntry> {
    requireManager(identity, this.allowed);
    return this.change({ identity, courseId, expected, requestId, action: 'reactivate' });
  }

  private async change(binding: ActivityChange): Promise<CourseCatalogEntry> {
    const { courseId, expected, requestId, action } = binding;
    const partitionKey = coursePartition(courseId);
    const fingerprint = digest(binding);
    const receiptKey = `course-${action}:${requestId}`;
    if (await this.replayed(partitionKey, receiptKey, fingerprint)) return this.entry(courseId);

    const row = await this.courseRow(courseId);
    if (revision(row) !== expected) throw new ApiError(409, 'COURSE_CHANGED');
    const wasInactive = courseInactiveAt(row) !== undefined;
    if (action === 'deactivate' && wasInactive) throw new ApiError(409, 'COURSE_ALREADY_INACTIVE');
    if (action === 'reactivate' && !wasInactive) throw new ApiError(409, 'COURSE_ALREADY_ACTIVE');

    const recordedAt = new Date(this.now()).toISOString();
    const inactiveAt = action === 'deactivate' ? recordedAt : '';
    const receipt = {
      request: binding, recordedAt, recordedBy: binding.identity,
      before: wasInactive ? 'inactive' : 'active', after: wasInactive ? 'active' : 'inactive',
    };
    try {
      await this.table.submitTransaction([
        ['update', { partitionKey, rowKey: courseEntryKey, inactiveAt }, 'Merge', { etag: expected }],
        ['create', { partitionKey, rowKey: receiptKey, kind: `course-${action}`, fingerprint,
          content: canonical(receipt) }],
      ]);
    } catch (error) {
      if (!isConflict(error)) throw error;
      // A lost acknowledgement looks like a conflict on retry; the receipt says whether it landed.
      if (!await this.replayed(partitionKey, receiptKey, fingerprint)) throw new ApiError(409, 'COURSE_CHANGED');
    }
    return this.entry(courseId);
  }

  /** True when this exact request already landed; a reused key with a different request is a conflict. */
  private async replayed(partitionKey: string, receiptKey: string, fingerprint: string): Promise<boolean> {
    const receipt = await optionalRow(this.table, partitionKey, receiptKey);
    if (!receipt) return false;
    if (receipt.fingerprint !== fingerprint) throw new ApiError(409, 'COURSE_REQUEST_CONFLICT');
    return true;
  }

  private async courseRow(courseId: string): Promise<StoredRow> {
    const row = await optionalRow(this.table, coursePartition(courseId), courseEntryKey);
    if (!row) throw new ApiError(404, 'COURSE_NOT_FOUND');
    return row;
  }

  private async entry(courseId: string): Promise<CourseCatalogEntry> {
    return storedCourseEntry(await this.courseRow(courseId));
  }
}
