import type { PlayerProfile } from '../../domain/catalog';

/** Up to two letters for a golfer's avatar: first and last name initials, or the first two letters of one name. */
export function golferInitials(displayName: string): string {
  const words = displayName.trim().split(/\s+/).filter((word) => word !== '');
  const first = words[0] ?? '';
  const last = words.length > 1 ? words[words.length - 1] ?? '' : '';
  if (last) return `${first.charAt(0)}${last.charAt(0)}`.toUpperCase();
  return first.slice(0, 2).toUpperCase();
}

/** "HI 8.4", or "HI unknown" when the catalog has no observation. Unknown is never shown as zero. */
export function indexText(player: Pick<PlayerProfile, 'currentIndex'>): string {
  const value = player.currentIndex?.value;
  if (value === undefined) return 'HI unknown';
  return `HI ${value}`;
}
