import { isUuid } from '../contracts/events';
import {
  gameTemplatesMarker, gameTemplatesVersion, isDeletedGameTemplate, isGameTemplateInput, isGameTemplateList,
  isSavedGameTemplate,
} from '../contracts/game-templates';
import type { GameTemplateInput, SavedGameTemplate } from '../domain/game-templates';
import { maximumGameTemplateBytes } from '../domain/game-templates';
import { nassauTurnPressMarker, nassauTurnPressVersion } from '../contracts/nassau-turn-press-negotiation';
import { createPrivateRequest } from './private-request';

/** The signed-in account's saved game templates (`/api/organizer/game-templates`). */
export interface GameTemplateClient {
  readonly list: (signal: AbortSignal) => Promise<readonly SavedGameTemplate[]>;
  /** `eventId` is the event the template is saved from; owning it is what lets an organizer save. */
  readonly create: (input: GameTemplateInput, eventId: string, requestId: string,
    signal: AbortSignal) => Promise<SavedGameTemplate>;
  readonly replace: (template: SavedGameTemplate, input: GameTemplateInput, eventId: string, requestId: string,
    signal: AbortSignal) => Promise<SavedGameTemplate>;
  readonly remove: (template: SavedGameTemplate, eventId: string, requestId: string, signal: AbortSignal) => Promise<void>;
}

const unreadable = 'The template response could not be read. Refresh your templates before retrying.';

function query(eventId?: string): string {
  const parameters = new URLSearchParams({
    [gameTemplatesMarker]: gameTemplatesVersion, [nassauTurnPressMarker]: nassauTurnPressVersion,
  });
  if (eventId !== undefined) parameters.set('event', eventId);
  return parameters.toString();
}

function templatePath(id: string, eventId: string): string {
  return `organizer/game-templates/${encodeURIComponent(id)}?${query(eventId)}`;
}

function requireValidWrite(valid: boolean): void {
  if (!valid) throw new Error('This template can\'t be saved. Check its name and settings.');
}

function savedResponse(value: unknown, id?: string): SavedGameTemplate {
  if (!isSavedGameTemplate(value) || id !== undefined && value.id !== id) throw new Error(unreadable);
  return value;
}

export function createGameTemplateClient(apiUrl: string, getToken: () => Promise<string>,
  send: typeof fetch = fetch): GameTemplateClient {
  const request = createPrivateRequest(apiUrl, getToken, send, maximumGameTemplateBytes);
  return {
    async list(signal) {
      const value = await request(`organizer/game-templates?${query()}`, signal);
      if (!isGameTemplateList(value)) throw new Error('Your templates could not be read. Try again.');
      return value.templates;
    },
    async create(input, eventId, requestId, signal) {
      requireValidWrite(isGameTemplateInput(input) && isUuid(eventId) && isUuid(requestId));
      const value = await request(`organizer/game-templates?${query(eventId)}`, signal,
        { method: 'POST', body: input, requestId });
      return savedResponse(value);
    },
    async replace(template, input, eventId, requestId, signal) {
      requireValidWrite(isGameTemplateInput(input) && isUuid(eventId) && isUuid(requestId));
      const value = await request(templatePath(template.id, eventId), signal,
        { method: 'PUT', body: input, etag: template.etag, requestId });
      return savedResponse(value, template.id);
    },
    async remove(template, eventId, requestId, signal) {
      requireValidWrite(isUuid(eventId) && isUuid(requestId));
      const value = await request(templatePath(template.id, eventId), signal,
        { method: 'DELETE', etag: template.etag, requestId });
      if (!isDeletedGameTemplate(value) || value.id !== template.id) throw new Error(unreadable);
    },
  };
}
