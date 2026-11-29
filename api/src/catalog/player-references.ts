import { odata } from '@azure/data-tables';
import type { TableClient } from '@azure/data-tables';
import type { StoredRow } from './entities.js';

/**
 * Finds every stored row that mentions a player ID, outside the player catalog itself.
 *
 * Events keep player IDs in many shapes: roster and round JSON, score-card row keys, game,
 * team and purse settings, audit receipts, and large values split into base64 fragments.
 * Table Storage cannot search inside values, so the check reads every row and looks for the
 * ID as text. It errs on the side of "in use": any mention at all blocks deletion.
 */

/**
 * Table ranges that can hold event data. Course and player catalogs (`catalog:…`) and request
 * quotas (`quota:…`) never reference a player from another place, so they are skipped. Each
 * range is one plain query because Table Storage ranges cannot be combined in one filter cheaply.
 */
const scanRanges: readonly string[] = [
  odata`PartitionKey lt ${'catalog:'}`,
  odata`PartitionKey ge ${'catalog;'} and PartitionKey lt ${'quota:'}`,
  odata`PartitionKey ge ${'quota;'}`,
];

/** Table Storage returns at most 1,000 rows per page. */
const scanPageSize = 1_000;

/** A UUID is 36 characters, so 35 trailing characters are enough to catch one split in two. */
const fragmentOverlap = 35;

/** Large values are split into numbered base64 parts: `private-fragment:<version>:000001`. */
const fragmentRowKey = /^((?:private-fragment|private-upload):[^:]+):(\d{6})$/;

/** Where the scan stopped, saved between requests so a large table can be checked in steps. */
export interface ReferenceScanPosition {
  readonly range: number;
  readonly cursor: string;
  /** The end of the previous fragment, in case the ID was split across two parts. */
  readonly carry: FragmentCarry | null;
}

export interface FragmentCarry {
  readonly series: string;
  readonly index: number;
  /** Latin-1 text of the previous part's last bytes. A UUID is plain ASCII, so this is safe. */
  readonly tail: string;
}

export function scanFinished(position: ReferenceScanPosition): boolean {
  return position.range >= scanRanges.length;
}

export interface ReferenceScanPage {
  readonly next: ReferenceScanPosition;
  /** Events whose rows mention the player; `null` for a mention outside any known event. */
  readonly matches: readonly (string | null)[];
  /**
   * Events where only staged upload parts mention the player. These count only if the event
   * exists: a refused first Quick save leaves parts behind without ever creating its event.
   */
  readonly stagedOnly: readonly string[];
  readonly rowsChecked: number;
}

const uuidPrefix = /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?::|$)/i;

/**
 * Events own their partition (the partition key is the event ID). Sign-in locators live in
 * `admitted:…` partitions with row keys that start with the event ID.
 */
function owningEvent(row: StoredRow): string | null {
  const own = typeof row.partitionKey === 'string' ? uuidPrefix.exec(row.partitionKey) : null;
  if (own?.[1] && own[1] === row.partitionKey) return own[1];
  const linked = typeof row.rowKey === 'string' ? uuidPrefix.exec(row.rowKey) : null;
  return linked?.[1] ?? null;
}

interface FragmentText {
  readonly text: string;
  readonly carry: FragmentCarry | null;
}

/** A part or manifest of a client upload that has not been published into the event yet. */
function isStagedUpload(row: StoredRow): boolean {
  return typeof row.rowKey === 'string' && row.rowKey.startsWith('private-upload:');
}

/** Text of one decoded fragment, joined to the end of the previous part of the same value. */
function fragmentText(row: StoredRow, carry: FragmentCarry | null): FragmentText {
  const parts = typeof row.rowKey === 'string' ? fragmentRowKey.exec(row.rowKey) : null;
  if (!parts || typeof row.content !== 'string') return { text: '', carry: null };
  const series = parts[1] ?? '';
  const index = Number(parts[2]);
  const decoded = Buffer.from(row.content, 'base64').toString('latin1');
  const continues = carry !== null && carry.series === series && carry.index === index - 1;
  const text = continues ? carry.tail + decoded : decoded;
  return { text, carry: { series, index, tail: text.slice(-fragmentOverlap) } };
}

/** True when any text property of the row mentions the ID. Case-insensitive, because IDs are UUIDs. */
function rowMentions(row: StoredRow, playerId: string, fragment: string): boolean {
  const needle = playerId.toLowerCase();
  if (fragment.toLowerCase().includes(needle)) return true;
  for (const value of Object.values(row)) {
    if (typeof value === 'string' && value.toLowerCase().includes(needle)) return true;
  }
  return false;
}

/** Checks one page of one range and returns where the next page starts. */
export async function scanReferencePage(table: TableClient, playerId: string,
  position: ReferenceScanPosition): Promise<ReferenceScanPage> {
  const filter = scanRanges[position.range];
  if (filter === undefined) return { next: position, matches: [], stagedOnly: [], rowsChecked: 0 };
  const pages = table.listEntities({ queryOptions: { filter } })
    .byPage({ maxPageSize: scanPageSize, ...(position.cursor ? { continuationToken: position.cursor } : {}) });
  const page = await pages.next();
  const rows: readonly StoredRow[] = page.done ? [] : page.value;
  const matches = new Set<string | null>();
  const staged = new Set<string>();
  let carry = position.carry;
  for (const row of rows) {
    const fragment = fragmentText(row, carry);
    carry = fragment.carry;
    if (!rowMentions(row, playerId, fragment.text)) continue;
    const eventId = owningEvent(row);
    if (eventId !== null && isStagedUpload(row)) staged.add(eventId);
    else matches.add(eventId);
  }
  const token = page.done ? undefined : page.value.continuationToken;
  const next: ReferenceScanPosition = token
    ? { range: position.range, cursor: token, carry }
    : { range: position.range + 1, cursor: '', carry: null };
  const stagedOnly = [...staged].filter((eventId) => !matches.has(eventId));
  return { next, matches: [...matches], stagedOnly, rowsChecked: rows.length };
}
