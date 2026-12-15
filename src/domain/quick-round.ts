import type { CourseData } from './catalog.js';

export interface QuickCourse {
  readonly id: string;
  readonly name: string;
  readonly latestVersionId: string;
}

export interface QuickPlayer {
  readonly id: string;
  readonly displayName: string;
  readonly handicapIndexValue: string | null;
}

export interface QuickCourseVersion {
  readonly courseId: string;
  readonly id: string;
  readonly data: CourseData;
}

export interface QuickPage<T> {
  readonly items: readonly T[];
  readonly continuationToken?: string;
}

export interface QuickPlayerPage extends QuickPage<QuickPlayer> {
  readonly publicPlayerCreation?: boolean;
  /** The API accepts a Quick round HI fix; older APIs leave it out and the action stays hidden. */
  readonly quickHandicapFix?: boolean;
}

export interface PublicPlayerInput {
  readonly displayName: string;
  readonly handicapIndexValue: string;
}


/**
 * Fixes one golfer's HI from a Quick round. `expectedHandicapIndexValue` is the HI the round showed, so a fix
 * made from a stale screen is refused instead of silently replacing someone else's fix.
 */
export interface QuickHandicapFixInput {
  readonly handicapIndexValue: string;
  readonly expectedHandicapIndexValue: string | null;
}

/**
 * The acknowledged fix. The golfer's saved HI always changes; `roundUpdated` says whether a started round
 * also took a corrected input revision. An unstarted round reads the saved HI on its own.
 */
export interface QuickHandicapFixResult {
  readonly eventId: string;
  readonly playerId: string;
  readonly requestId: string;
  readonly handicapIndexValue: string;
  readonly roundUpdated: boolean;
}
