export class ApiError extends Error {
  constructor(readonly status: number, readonly code: string) {
    super(code);
  }
}

/**
 * A setup save named golfers the organizer has archived since the page loaded. The IDs go back
 * to the client so it can say which golfers to remove; nothing else about them is exposed.
 */
export class ArchivedPlayersError extends ApiError {
  constructor(readonly playerIds: readonly string[]) {
    super(409, 'PLAYER_ARCHIVED');
  }
}

/** The JSON body for a failed request: the error code, plus the archived golfer IDs when there are any. */
export function errorBody(error: unknown, code: string): Record<string, unknown> {
  if (error instanceof ArchivedPlayersError) return { code, playerIds: error.playerIds };
  return { code };
}
