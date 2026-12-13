import { dotsSpecialCatalog } from '../domain/dots.js';
import type { DotsSpecialSelection } from '../domain/dots.js';
import type { RoundGameDefinition } from '../domain/games.js';
import { teamSize } from '../domain/games.js';
import type {
  DeletedGameTemplate, GameTemplateContent, GameTemplateInput, GameTemplateList, QuickRoundGameTemplate,
  QuickRoundGameTemplateList, SavedGameTemplate, TemplateGameSettings,
} from '../domain/game-templates.js';
import {
  gameTemplateBlockReason, maximumGameTemplateNameLength, maximumGameTemplates, maximumQuickRoundGameTemplates,
  roundBoundGameFields,
} from '../domain/game-templates.js';
import { boundedText } from './catalog.js';
import { isEventRevision, isRecord, isUuid } from './events.js';
import { isRoundGameDefinition } from './games.js';

/**
 * Template routes need this request marker (`?gameTemplates=1`). A later template format raises the
 * version, and a client that sends an older one gets 426 before anything is written.
 */
export const gameTemplatesMarker = 'gameTemplates';
export const gameTemplatesVersion = '1';
export const gameTemplatesClientUpdateCode = 'GAME_TEMPLATES_CLIENT_UPDATE_REQUIRED';

/**
 * Stand-ins for the round-bound fields a template leaves out. The game validators need a group and golfers,
 * so a template is checked as if it were saved for one fictional foursome. They are never stored.
 */
const placeholderGolfers = [
  '00000000-0000-4000-8000-00000000a001', '00000000-0000-4000-8000-00000000a002',
  '00000000-0000-4000-8000-00000000a003', '00000000-0000-4000-8000-00000000a004',
] as const;
const placeholderGameId = '00000000-0000-4000-8000-00000000b001';
const placeholderTeamIds = [
  '00000000-0000-4000-8000-00000000c001', '00000000-0000-4000-8000-00000000c002',
  '00000000-0000-4000-8000-00000000c003',
] as const;
const placeholderName = 'Template';
const placeholderGroupNumber = 1;

const stablefordTeamFormats = ['two-net-better-ball', 'two-net-aggregate', 'four-two-net'] as const;

function isStablefordTeamFormat(value: unknown): value is (typeof stablefordTeamFormats)[number] {
  return stablefordTeamFormats.some((format) => format === value);
}

/** Golfer counts per Nassau or Match Play side, by variant. */
function matchSideSizes(variant: unknown): readonly number[] | null {
  if (variant === 'singles') return [1, 1];
  if (variant === 'three-way') return [1, 1, 1];
  if (variant === 'one-v-two') return [1, 2];
  if (variant === 'two-v-two-best-ball' || variant === 'two-v-two-aggregate') return [2, 2];
  return null;
}

function placeholderSides(sizes: readonly number[]) {
  const sides = [];
  let next = 0;
  for (const [index, size] of sizes.entries()) {
    sides.push({
      id: placeholderTeamIds[index], name: `Side ${String(index + 1)}`,
      playerIds: placeholderGolfers.slice(next, next + size),
    });
    next += size;
  }
  return sides;
}

function placeholderTeam(size: number) {
  return { id: placeholderTeamIds[0], name: 'Team 1', playerIds: placeholderGolfers.slice(0, size) };
}

/** The round-bound fields each kind needs, filled with stand-ins; null when the kind can't be checked. */
function roundPlaceholders(settings: Readonly<Record<string, unknown>>): Record<string, unknown> | null {
  const common = { id: placeholderGameId, name: placeholderName };
  const kind = settings.kind;
  if (kind === undefined || kind === 'stableford') {
    if (!Object.hasOwn(settings, 'format')) return common;
    if (!isStablefordTeamFormat(settings.format)) return null;
    return { ...common, teams: [placeholderTeam(teamSize(settings.format))] };
  }
  if (kind === 'skins' || kind === 'stroke-play') return common;
  if (kind === 'ball-drop') return { ...common, teams: [placeholderTeam(placeholderGolfers.length)] };
  const group = { ...common, groupNumber: placeholderGroupNumber };
  if (kind === 'nassau' || kind === 'match-play') {
    const sizes = matchSideSizes(settings.variant);
    if (sizes === null) return null;
    return { ...group, sides: placeholderSides(sizes) };
  }
  if (kind === 'nines') return { ...group, playerIds: placeholderGolfers.slice(0, 3) };
  // Fixed-partner Dots names a stand-in partner order too; like the golfers, it is never kept in the template.
  if (kind === 'dots' && settings.mode === 'fixed') {
    return { ...group, playerIds: [...placeholderGolfers], partnerIds: [...placeholderGolfers] };
  }
  if (kind === 'wolf' || kind === 'sixes' || kind === 'churchy' || kind === 'dots') {
    return { ...group, playerIds: [...placeholderGolfers] };
  }
  return null;
}

/**
 * The template's settings as a whole game for a fictional foursome, or null when that isn't a valid game.
 * Callers that fill a form from it must take only the settings, never its stand-in group or golfers.
 */
export function asPlaceholderGame(settings: Readonly<Record<string, unknown>>): RoundGameDefinition | null {
  const placeholders = roundPlaceholders(settings);
  if (placeholders === null) return null;
  const game: unknown = { ...settings, ...placeholders };
  if (!isRoundGameDefinition(game)) return null;
  return game;
}

/**
 * True when `value` is one game's settings with no round-bound field, valid under the same rules as a saved
 * game, and on rules a new game can still use.
 */
export function isTemplateGameSettings(value: unknown): value is TemplateGameSettings {
  if (!isRecord(value)) return false;
  if (Object.keys(value).some(isRoundBoundField)) return false;
  const game = asPlaceholderGame(value);
  return game !== null && gameTemplateBlockReason(game) === null;
}

function isRoundBoundField(field: string): boolean {
  return roundBoundGameFields.some((roundBound) => roundBound === field);
}

/** A plain copy of `value` without the fields that tie a game to one round. */
export function withoutRoundBoundFields(value: object): Record<string, unknown> {
  return Object.fromEntries(Object.entries(value).filter(([field]) => !isRoundBoundField(field)));
}

/**
 * A saved game's settings with every round-bound field left out, ready to store as a template. Null when the
 * game uses rules a new game can't (see `gameTemplateBlockReason`).
 */
export function templateGameSettings(game: RoundGameDefinition): TemplateGameSettings | null {
  const settings = withoutRoundBoundFields(game);
  if (!isTemplateGameSettings(settings)) return null;
  return settings;
}

function isSpecialSelection(value: unknown): value is DotsSpecialSelection {
  return isRecord(value) && Object.keys(value).length === 2
    && dotsSpecialCatalog.some((entry) => entry.kind === value.kind)
    && typeof value.units === 'number' && Number.isSafeInteger(value.units) && value.units >= 1;
}

/**
 * A specials-only template: each special listed once with positive whole-dot units. An empty list is valid, as
 * it is for device presets: applying it switches every special off.
 */
function isSpecialsList(value: unknown): value is readonly DotsSpecialSelection[] {
  if (!Array.isArray(value) || value.length > dotsSpecialCatalog.length) return false;
  if (!value.every(isSpecialSelection)) return false;
  const kinds = value.map((entry: DotsSpecialSelection) => entry.kind);
  return new Set(kinds).size === kinds.length;
}

function hasExactly(value: Readonly<Record<string, unknown>>, names: readonly string[]): boolean {
  return Object.keys(value).length === names.length && names.every((name) => Object.hasOwn(value, name));
}

export function isGameTemplateContent(value: unknown): value is GameTemplateContent {
  if (!isRecord(value)) return false;
  if (value.kind === 'game') return hasExactly(value, ['kind', 'game']) && isTemplateGameSettings(value.game);
  if (value.kind === 'specials') return hasExactly(value, ['kind', 'specials']) && isSpecialsList(value.specials);
  return false;
}

export function isGameTemplateName(value: unknown): value is string {
  return boundedText(value, maximumGameTemplateNameLength);
}

export function isGameTemplateInput(value: unknown): value is GameTemplateInput {
  return isRecord(value) && hasExactly(value, ['name', 'content', 'usableInQuickRounds'])
    && isGameTemplateName(value.name) && isGameTemplateContent(value.content)
    && typeof value.usableInQuickRounds === 'boolean';
}

function isTimestamp(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 40 && !Number.isNaN(Date.parse(value));
}

export function isSavedGameTemplate(value: unknown): value is SavedGameTemplate {
  if (!isRecord(value)) return false;
  const fields = ['id', 'name', 'content', 'usableInQuickRounds', 'createdAt', 'updatedAt', 'etag'];
  return hasExactly(value, fields) && isUuid(value.id) && isEventRevision(value.etag)
    && isTimestamp(value.createdAt) && isTimestamp(value.updatedAt)
    && isGameTemplateInput({ name: value.name, content: value.content, usableInQuickRounds: value.usableInQuickRounds });
}

export function isGameTemplateList(value: unknown): value is GameTemplateList {
  if (!isRecord(value) || !hasExactly(value, ['templates']) || !Array.isArray(value.templates)) return false;
  const templates: unknown[] = value.templates;
  if (templates.length > maximumGameTemplates || !templates.every(isSavedGameTemplate)) return false;
  const ids = templates.map((template: SavedGameTemplate) => template.id);
  return new Set(ids).size === ids.length;
}

export function isDeletedGameTemplate(value: unknown): value is DeletedGameTemplate {
  return isRecord(value) && hasExactly(value, ['id', 'deleted']) && isUuid(value.id) && value.deleted === true;
}

export function isQuickRoundGameTemplate(value: unknown): value is QuickRoundGameTemplate {
  return isRecord(value) && hasExactly(value, ['id', 'name', 'content']) && isUuid(value.id)
    && isGameTemplateName(value.name) && isGameTemplateContent(value.content);
}

/** The public Quick round list: shared templates, each once, within the read bound. */
export function isQuickRoundGameTemplateList(value: unknown): value is QuickRoundGameTemplateList {
  if (!isRecord(value) || !hasExactly(value, ['templates']) || !Array.isArray(value.templates)) return false;
  const templates: unknown[] = value.templates;
  if (templates.length > maximumQuickRoundGameTemplates || !templates.every(isQuickRoundGameTemplate)) return false;
  const ids = templates.map((template: QuickRoundGameTemplate) => template.id);
  return new Set(ids).size === ids.length;
}

/**
 * Names compare without case, so "Fall Dots" and "fall dots" can't both exist. JavaScript has no Unicode case
 * fold, so the key upper-cases then lower-cases a compatibility-normalized name: that folds letters with
 * several lower-case forms together, such as final and medial sigma ("ΟΣ", "οσ" and "ος").
 */
export function gameTemplateNameKey(name: string): string {
  return name.normalize('NFKC').toLocaleUpperCase('en-US').toLocaleLowerCase('en-US');
}
