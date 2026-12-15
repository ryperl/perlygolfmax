import { odata } from '@azure/data-tables';
import type { TableClient } from '@azure/data-tables';
import type { EventPage } from '../../../src/domain/events.js';
import type { PublicBrowseIdentity } from '../../../src/domain/public-access.js';
import { isPublicBrowseIdentity } from '../../../src/contracts/public-access.js';
import { isUuid } from '../../../src/contracts/events.js';
import { page } from '../catalog/entities.js';
import type { StoredRow } from '../catalog/entities.js';
import { assertEventAccessUnchanged } from '../event-access.js';
import type { EventAccess } from '../event-access.js';
import { ApiError } from '../errors.js';
import { readPublicAccess } from './authority.js';

/**
 * Event rows sit one per partition, so the directory query is a cross-partition scan. Table Storage ends a scan
 * page at partition-range boundaries, which made a phone fetch three nearly empty pages for six events. One
 * request now reads up to this many provider pages, so a small directory arrives in one response while a large
 * one still pages with a cursor.
 */
const PROVIDER_PAGES_PER_REQUEST = 5;

/** Charges the shared request budget for one more provider page read inside the same request. */
export type ChargeExtraPage = () => Promise<void>;

const noExtraCharge: ChargeExtraPage = () => Promise.resolve();

export class TablePublicEventStore {
  constructor(private readonly table: TableClient) {}

  async list(identity: PublicBrowseIdentity, continuationToken?: string,
    chargeExtraPage: ChargeExtraPage = noExtraCharge): Promise<EventPage> {
    if (!isPublicBrowseIdentity(identity)) throw new ApiError(403, 'PUBLIC_EVENT_NOT_AVAILABLE');
    const active: EventAccess[] = [];
    let cursor = continuationToken;
    for (let pagesRead = 0; pagesRead < PROVIDER_PAGES_PER_REQUEST; pagesRead++) {
      if (pagesRead > 0 && !await chargedWithinBudget(chargeExtraPage)) break;
      const result = await page(this.table, odata`RowKey eq ${'event'}`, cursor);
      active.push(...await this.activeEvents(result.rows));
      cursor = result.continuationToken;
      if (!cursor) break;
    }
    // Every event is rechecked after the whole response is read, so no summary published here is older than
    // a change that landed while later pages were being read.
    await Promise.all(active.map((access) => assertEventAccessUnchanged(this.table,
      { kind: 'public-score', eventId: access.summary.id }, access.summary.id, access)));
    return { events: active.map((access) => access.summary), ...(cursor ? { continuationToken: cursor } : {}) };
  }

  /** The publicly listed events among one provider page, read in parallel and kept in scan order. */
  private async activeEvents(rows: readonly StoredRow[]): Promise<EventAccess[]> {
    const eventIds: string[] = [];
    for (const row of rows) {
      if (!isUuid(row.partitionKey)) throw new ApiError(503, 'INVALID_STORED_EVENT');
      if (isListedQuickRoundState(row)) eventIds.push(row.partitionKey);
    }
    const accesses = await Promise.all(eventIds.map((eventId) => this.publicAccessOrHidden(eventId)));
    return accesses.filter((access) => access !== undefined);
  }

  /** An event that is archived, deleting or otherwise not public is left out rather than failing the list. */
  private async publicAccessOrHidden(eventId: string): Promise<EventAccess | undefined> {
    try {
      return await readPublicAccess(this.table, { kind: 'public-score', eventId }, eventId);
    } catch (error) {
      if (error instanceof ApiError && error.code === 'PUBLIC_EVENT_NOT_AVAILABLE') return undefined;
      throw error;
    }
  }
}

/**
 * Charges one more provider page. When the shared budget is spent, the response ends early with what it has
 * and its cursor, so pages already read and charged are not read and charged again on the retry.
 */
async function chargedWithinBudget(chargeExtraPage: ChargeExtraPage): Promise<boolean> {
  try {
    await chargeExtraPage();
    return true;
  } catch (error) {
    if (error instanceof ApiError && error.status === 429) return false;
    throw error;
  }
}

/** A Quick round stays out of the directory until its setup is ready to score. */
function isListedQuickRoundState(row: StoredRow): boolean {
  if (row.quickRound !== true) return true;
  return row.quickRoundReady === true;
}
