import type { KpEntry } from '../../domain/kp';
import { kpDistance } from '../../domain/kp';

const inchesPerFoot = 12;

/** One golfer as the group KP sheet shows them. */
export interface KpSheetGolfer {
  readonly playerId: string;
  readonly name: string;
  /** The staged draft when there is one, otherwise the saved entry. */
  readonly value: KpEntry | null | undefined;
  /** True while the value is a draft that no score save has acknowledged yet. */
  readonly unsaved: boolean;
  /** The acknowledged saved entry, ignoring drafts. */
  readonly saved: KpEntry | null | undefined;
  readonly editable: boolean;
}

/** What the sheet holds while open: who is closest and the typed distance. */
export interface KpGroupDraft {
  readonly holderId: string | null;
  readonly feet: string;
  readonly inches: string;
  /** False until the user changes anything, so opening and saving stages nothing. */
  readonly dirty: boolean;
}

export type TypedKp =
  | { readonly kind: 'blank' }
  | { readonly kind: 'distance'; readonly inches: number }
  | { readonly kind: 'invalid' };

/** One entry the sheet stages when it saves; null removes the golfer's entry. */
export interface KpChange {
  readonly playerId: string;
  readonly entry: KpEntry | null;
}

export type KpSheetProblem = 'choose-golfer' | 'enter-distance' | 'invalid-distance';

export type KpSheetResult =
  | { readonly kind: 'changes'; readonly changes: readonly KpChange[] }
  | { readonly kind: 'problem'; readonly problem: KpSheetProblem };

/**
 * The golfer holding the group's KP: the closest measured entry. Older saves may hold more
 * than one measured entry per group; the closest one is shown and the rest are listed apart.
 */
export function groupKpHolder(golfers: readonly KpSheetGolfer[]): KpSheetGolfer | null {
  let holder: KpSheetGolfer | null = null;
  for (const golfer of golfers) {
    if (golfer.value?.kind !== 'measured') continue;
    if (holder?.value?.kind !== 'measured' || golfer.value.inches < holder.value.inches) holder = golfer;
  }
  return holder;
}

/** Golfers other than the holder who still have a measured entry, from older saves. */
export function extraMeasuredGolfers(golfers: readonly KpSheetGolfer[]): readonly KpSheetGolfer[] {
  const holder = groupKpHolder(golfers);
  return golfers.filter((golfer) => golfer !== holder && golfer.value?.kind === 'measured');
}

/**
 * How many measured KPs the group has saved on the hole, from acknowledged entries only: a draft
 * that would remove one does not hide it until the removal is saved.
 */
export function savedMeasuredCount(golfers: readonly KpSheetGolfer[]): number {
  return golfers.filter((golfer) => golfer.saved?.kind === 'measured').length;
}

export function initialGroupDraft(golfers: readonly KpSheetGolfer[]): KpGroupDraft {
  const holder = groupKpHolder(golfers);
  if (holder?.value?.kind !== 'measured') return { holderId: null, feet: '', inches: '', dirty: false };
  const feet = Math.floor(holder.value.inches / inchesPerFoot);
  const inches = holder.value.inches % inchesPerFoot;
  return { holderId: holder.playerId, feet: String(feet), inches: String(inches), dirty: false };
}

/**
 * Reads typed feet and inches. A blank part counts as zero once the other part is typed,
 * so "12" feet alone is 12 ft 0 in. Both blank means no distance.
 */
export function readKpFields(feet: string, inches: string): TypedKp {
  const typedFeet = feet.trim();
  const typedInches = inches.trim();
  if (typedFeet === '' && typedInches === '') return { kind: 'blank' };
  const total = kpDistance(typedFeet === '' ? '0' : typedFeet, typedInches === '' ? '0' : typedInches);
  if (total === null) return { kind: 'invalid' };
  return { kind: 'distance', inches: total };
}

/**
 * Works out what saving the sheet stages. The group keeps one KP: the chosen golfer gets the
 * distance and every other golfer's entry is removed. No golfer and no distance removes them all.
 */
export function groupKpChanges(golfers: readonly KpSheetGolfer[], draft: KpGroupDraft, newId: () => string): KpSheetResult {
  if (!draft.dirty) return { kind: 'changes', changes: [] };
  const read = readKpFields(draft.feet, draft.inches);
  if (read.kind === 'invalid') return { kind: 'problem', problem: 'invalid-distance' };
  if (draft.holderId === null) {
    if (read.kind === 'distance') return { kind: 'problem', problem: 'choose-golfer' };
    return { kind: 'changes', changes: removals(golfers, null) };
  }
  if (read.kind === 'blank') return { kind: 'problem', problem: 'enter-distance' };
  const holder = golfers.find((golfer) => golfer.playerId === draft.holderId);
  if (!holder?.editable) return { kind: 'problem', problem: 'choose-golfer' };
  return { kind: 'changes', changes: [...holderChange(holder, read.inches, newId), ...removals(golfers, holder.playerId)] };
}

function holderChange(holder: KpSheetGolfer, inches: number, newId: () => string): readonly KpChange[] {
  const unchanged = holder.value?.kind === 'measured' && holder.value.inches === inches;
  if (unchanged) return [];
  // Saving a distance is the on-green confirmation: off-green balls are left blank.
  const entry: KpEntry = { kind: 'measured', inches, onGreen: true, measurementId: newId() };
  return [{ playerId: holder.playerId, entry }];
}

function removals(golfers: readonly KpSheetGolfer[], keepId: string | null): readonly KpChange[] {
  const changes: KpChange[] = [];
  for (const golfer of golfers) {
    if (golfer.playerId === keepId || !golfer.editable || golfer.value == null) continue;
    changes.push({ playerId: golfer.playerId, entry: null });
  }
  return changes;
}
