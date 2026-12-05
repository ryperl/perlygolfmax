import type { KpEntry } from '../../domain/kp';

const inchesPerFoot = 12;

/** A measured distance, with an explicit zero shown as a hole-in-one. */
export function kpDistanceLabel(inches: number): string {
  if (inches === 0) return 'Hole-in-one · 0 ft 0 in';
  const feet = Math.floor(inches / inchesPerFoot);
  const remainder = inches % inchesPerFoot;
  return `${String(feet)} ft ${String(remainder)} in`;
}

export function kpEntryLabel(value?: KpEntry | null): string {
  if (value?.kind === 'measured') return kpDistanceLabel(value.inches);
  if (value?.kind === 'no-measurement') return 'No measurement';
  return 'Not entered';
}
