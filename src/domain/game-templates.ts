import type { DotsSpecialSelection } from './dots.js';
import type { RoundGameDefinition } from './games.js';

/**
 * Saved game templates: an organizer's reusable game settings, stored with their account.
 *
 * A template is configuration only. It never holds scores, golfers, groups, sides, partner order,
 * identities or money balances, and nothing stays linked: applying one copies it into a new game form.
 */

/** Fields that tie a saved game to one round, its golfers or its history. Templates never keep them. */
export const roundBoundGameFields = [
  'id', 'name', 'groupNumber', 'playerIds', 'teams', 'sides', 'partnerIds', 'linkedGameId', 'earlierOrders',
  'sidesVersion',
] as const;
type RoundBoundGameField = (typeof roundBoundGameFields)[number];

/** `Omit` applied to each member of a union, so each game kind keeps its own fields. */
type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;

/** A game's settings without anything that belongs to one round. */
export type TemplateGameSettings = DistributiveOmit<RoundGameDefinition, RoundBoundGameField>;

/**
 * What a template holds: a whole game's settings, or only a specials list (what a device preset held),
 * which applies to Dots and Churchie games.
 */
export type GameTemplateContent =
  | { readonly kind: 'game'; readonly game: TemplateGameSettings }
  | { readonly kind: 'specials'; readonly specials: readonly DotsSpecialSelection[] };

/** What a client sends to create or replace a template. */
export interface GameTemplateInput {
  readonly name: string;
  readonly content: GameTemplateContent;
  /** The owner offers this template to anyone setting up a Quick round. */
  readonly usableInQuickRounds: boolean;
}

/** A template as its owner reads it. */
export interface SavedGameTemplate extends GameTemplateInput {
  readonly id: string;
  readonly createdAt: string;
  readonly updatedAt: string;
  /** The template's revision; a rename, replace or delete must name it. */
  readonly etag: string;
}

export interface GameTemplateList {
  readonly templates: readonly SavedGameTemplate[];
}

/** What a form needs to offer a template: its ID, name and settings. Saved and shared templates both have it. */
export interface GameTemplateSummary {
  readonly id: string;
  readonly name: string;
  readonly content: GameTemplateContent;
}

/**
 * A template its owner shares with Quick rounds, as any visitor reads it: its name and settings only, never
 * its owner, revision or times.
 */
export type QuickRoundGameTemplate = GameTemplateSummary;

export interface QuickRoundGameTemplateList {
  readonly templates: readonly QuickRoundGameTemplate[];
}

/** The public list reads at most this many shared templates, so one Quick round read stays bounded. */
export const maximumQuickRoundGameTemplates = 100;

/** The acknowledgement of a delete. */
export interface DeletedGameTemplate {
  readonly id: string;
  readonly deleted: true;
}

/** Each account keeps at most this many templates, so one list read always returns all of them. */
export const maximumGameTemplates = 50;

/** Same limit as device presets had. */
export const maximumGameTemplateNameLength = 60;

/** Template writes share the 12 KiB staging limit of game saves; one template always fits in one request. */
export const maximumGameTemplateBytes = 12_288;

/**
 * Why a saved game can't become a template, or null when it can. Only rules a new game can still use are
 * offered: older rule versions stay readable in their own games but are never copied into new ones.
 */
export function gameTemplateBlockReason(game: RoundGameDefinition): string | null {
  if (game.kind === 'dots') {
    // New Dots games may still be version 1 individual or fixed partners.
    if (game.version === 1 && (game.mode === 'individual' || game.mode === 'fixed')) return null;
    // Version 3 Dots is always rotating.
    if (game.version === 3) return null;
    // The only version 1 mode left is linked.
    if (game.version === 1) return 'Linked Dots belongs to its base game.';
    return 'This Dots game uses older rules.';
  }
  if (game.kind === 'wolf' && game.version !== 2) return 'This Wolf game uses older rules.';
  // New Wolf chooses its order on the first tee; a saved setup rotation belongs to its own round.
  if (game.kind === 'wolf' && game.orderMode !== 'first-tee-v1') return 'This Wolf game uses a setup order.';
  // New Nassau follows each group's playing circuit; printed-order presses are kept only in older games.
  if (game.kind === 'nassau' && game.playOrder !== 'shared-group-v1') {
    return 'This Nassau game presses in printed hole order, which new games no longer use.';
  }
  // Template routes do not negotiate the turn press yet, so older browsers would reject a whole template list.
  if (game.kind === 'nassau' && game.turnPress !== undefined) {
    return 'This Nassau game uses the turn press, which templates cannot save yet.';
  }
  // New Skins carries need an explicit carry order; the API refuses printed-order carries in new games.
  if (game.kind === 'skins' && game.carryovers && game.carryOrder === undefined) {
    return 'This Skins game carries in printed hole order, which new games no longer use.';
  }
  return null;
}
