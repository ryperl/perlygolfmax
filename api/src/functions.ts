import { app } from '@azure/functions';
import { TableClient } from '@azure/data-tables';
import { DefaultAzureCredential } from '@azure/identity';
import { readSettings } from './config.js';
import { withGameNegotiation } from './game-negotiation.js';
import { churchieEnabled } from './churchie/config.js';
import { createHandler } from './events/handlers.js';
import type { EventApi } from './events/handlers.js';
import { TableEventStore } from './events/store.js';
import { canCreateEvents, canManageCatalog, createIdentityVerifier } from './identity.js';
import { TableRequestLimiter } from './limits.js';
import { TableCourseCatalog } from './catalog/courses.js';
import { TablePlayerCatalog } from './catalog/players.js';
import { TableWorkspaceStore } from './setup/store.js';
import { createCatalogHandler } from './catalog/handlers.js';
import type { CatalogAction, CatalogSetupApi } from './catalog/handlers.js';
import { createScoringHandler } from './scoring/handlers.js';
import type { ScoringApi } from './scoring/handlers.js';
import { TableScoreStore } from './scoring/store.js';
import { TablePurseStore } from './purse/store.js';
import { createPurseHandler } from './purse/handlers.js';
import type { PurseApi } from './purse/handlers.js';
import { TableAdmissionStore } from './admission/store.js';
import type { AdmissionStore } from './admission/store.js';
import { createAdmissionHandler } from './admission/handlers.js';
import type { AdmissionAction, AdmissionApi } from './admission/handlers.js';
import { TableTesterAccessStore } from './test-access/store.js';
import { createTesterHandler } from './test-access/handlers.js';
import type { TesterAction } from './test-access/handlers.js';
import { createPublicHandler } from './public-access/handlers.js';
import type { PublicAction, PublicApi } from './public-access/handlers.js';
import { createPublicApi } from './public-access/runtime.js';
import { createCorrectionsHandler } from './corrections/handlers.js';
import { createQuickRoundHandler } from './quick-round/handlers.js';
import type { QuickRoundAction } from './quick-round/handlers.js';
import { TableEventAdministration } from './event-administration/store.js';
import { registerEventAdministration } from './event-administration/handlers.js';
import { TablePlayerRemoval } from './catalog/player-removal.js';
import { registerPlayerRemoval } from './catalog/player-removal-handlers.js';
import { TableCourseActivity } from './catalog/course-activity.js';
import { registerCourseActivity } from './catalog/course-activity-handlers.js';
import { TableGameTemplateStore, eventOwnerAuthor } from './game-templates/store.js';
import { createGameTemplateHandler } from './game-templates/handlers.js';
import type { GameTemplateApi } from './game-templates/handlers.js';

type RuntimeApi = EventApi & CatalogSetupApi & ScoringApi & PurseApi & GameTemplateApi & {
  readonly admissions: AdmissionStore;
  readonly testers: TableTesterAccessStore;
  readonly administration: TableEventAdministration;
  readonly playerRemoval: TablePlayerRemoval;
  readonly courseActivity: TableCourseActivity;
};
let api: RuntimeApi | undefined;

function resolveApi(): RuntimeApi {
  if (api) return api;
  const settings = readSettings(process.env);
  const table = new TableClient(settings.tableEndpoint, settings.tableName, new DefaultAzureCredential());
  const manager = (identity: Parameters<typeof canManageCatalog>[0]) => canManageCatalog(identity, settings);
  const courses = new TableCourseCatalog(table, manager);
  const players = new TablePlayerCatalog(table, manager);
  const workspace = new TableWorkspaceStore(table, courses, players, manager);
  const scores = new TableScoreStore(table, workspace, () => churchieEnabled(process.env));
  api = {
    verify: createIdentityVerifier(settings),
    store: new TableEventStore(table),
    limiter: new TableRequestLimiter(table),
    canCreate: (identity) => canCreateEvents(identity, settings),
    canManageCatalog: manager, courses, players,
    workspace, scores, purse: new TablePurseStore(table, workspace, scores),
    admissions: new TableAdmissionStore(table),
    testers: new TableTesterAccessStore(table),
    administration: new TableEventAdministration(table, manager),
    playerRemoval: new TablePlayerRemoval(table, manager),
    courseActivity: new TableCourseActivity(table, manager),
    gameTemplates: new TableGameTemplateStore(table, eventOwnerAuthor(table, manager),
      () => churchieEnabled(process.env)),
  };
  return api;
}

app.http('currentUser', { route: 'me', methods: ['GET'], authLevel: 'anonymous', handler: withGameNegotiation(createHandler(resolveApi, 'me')) });
app.http('events', { route: 'events', methods: ['GET', 'POST'], authLevel: 'anonymous', handler: withGameNegotiation(createHandler(resolveApi, 'events')) });
app.http('eventStatus', { route: 'events/{id}/status', methods: ['PATCH'], authLevel: 'anonymous', handler: withGameNegotiation(createHandler(resolveApi, 'event-status')) });
registerEventAdministration(resolveApi);
registerPlayerRemoval(resolveApi);
registerCourseActivity(resolveApi);

const catalogRoutes: readonly { readonly action: CatalogAction; readonly route: string; readonly methods: ('GET' | 'POST' | 'PUT' | 'PATCH')[] }[] = [
  { action: 'courses', route: 'catalog/courses', methods: ['GET'] },
  { action: 'course-version', route: 'catalog/courses/{courseId}/versions/{versionId}', methods: ['GET'] },
  { action: 'imports', route: 'catalog/courses/imports', methods: ['POST'] },
  { action: 'import', route: 'catalog/courses/imports/{importId}', methods: ['GET'] },
  { action: 'import-profile', route: 'catalog/courses/imports/{importId}/profiles/{profileId}', methods: ['PUT'] },
  { action: 'import-publish', route: 'catalog/courses/imports/{importId}/publish', methods: ['POST'] },
  { action: 'players', route: 'catalog/players', methods: ['GET', 'POST'] },
  { action: 'player', route: 'catalog/players/{playerId}', methods: ['GET', 'PATCH'] },
  { action: 'indices', route: 'catalog/players/{playerId}/indices', methods: ['GET', 'POST'] },
  { action: 'workspace', route: 'events/{id}/workspace', methods: ['GET', 'PUT'] },
  { action: 'round-indices-refresh', route: 'events/{id}/workspace/rounds/{roundId}/indices/refresh', methods: ['POST'] },
  { action: 'event-player-index-refresh', route: 'events/{id}/players/{playerId}/handicap-refresh', methods: ['POST'] },
];
for (const item of catalogRoutes) {
  app.http(`setup-${item.action}`, { route: item.route, methods: item.methods, authLevel: 'anonymous', handler: withGameNegotiation(createCatalogHandler(resolveApi, item.action)) });
}
app.http('gameTemplates', {
  route: 'organizer/game-templates', methods: ['GET', 'POST'], authLevel: 'anonymous',
  handler: createGameTemplateHandler(resolveApi, 'templates'),
});
app.http('gameTemplate', {
  route: 'organizer/game-templates/{templateId}', methods: ['PUT', 'DELETE'], authLevel: 'anonymous',
  handler: createGameTemplateHandler(resolveApi, 'template'),
});
app.http('roundKp', {
  methods: ['PUT'], authLevel: 'anonymous', route: 'events/{id}/rounds/{roundId}/kp',
  handler: withGameNegotiation(createScoringHandler(resolveApi, 'round-kp')),
});
app.http('roundScores', {
  route: 'events/{id}/rounds/{roundId}/scores', methods: ['GET'], authLevel: 'anonymous',
  handler: withGameNegotiation(createScoringHandler(resolveApi, 'scores')),
});
app.http('scoreHole', {
  route: 'events/{id}/rounds/{roundId}/players/{playerId}/holes/{holeNumber}', methods: ['PUT'], authLevel: 'anonymous',
  handler: withGameNegotiation(createScoringHandler(resolveApi, 'score-hole')),
});
app.http('scoreGameHole', {
  route: 'events/{id}/rounds/{roundId}/players/{playerId}/holes/{holeNumber}/games', methods: ['PUT'], authLevel: 'anonymous',
  handler: withGameNegotiation(createScoringHandler(resolveApi, 'score-game-hole')),
});
app.http('scoreHistory', {
  route: 'events/{id}/rounds/{roundId}/players/{playerId}/score-history', methods: ['GET'], authLevel: 'anonymous',
  handler: withGameNegotiation(createScoringHandler(resolveApi, 'score-history')),
});
app.http('roundGames', {
  route: 'events/{id}/rounds/{roundId}/games', methods: ['PUT'], authLevel: 'anonymous',
  handler: withGameNegotiation(createScoringHandler(resolveApi, 'round-games')),
});
app.http('eventLeaderboard', {
  route: 'events/{id}/leaderboard', methods: ['GET'], authLevel: 'anonymous',
  handler: withGameNegotiation(createScoringHandler(resolveApi, 'event-leaderboard')),
});
app.http('eventSkinsConfiguration', {
  route: 'events/{id}/event-skins', methods: ['PUT'], authLevel: 'anonymous',
  handler: withGameNegotiation(createScoringHandler(resolveApi, 'event-skins-config')),
});
app.http('roundCorrectionsModel', {
  route: 'events/{id}/rounds/{roundId}/corrections', methods: ['GET'], authLevel: 'anonymous',
  handler: withGameNegotiation(createCorrectionsHandler(resolveApi, 'model')),
});
app.http('roundCorrectionsWrite', {
  route: 'events/{id}/rounds/{roundId}/corrections', methods: ['PUT'], authLevel: 'anonymous',
  handler: withGameNegotiation(createCorrectionsHandler(resolveApi, 'write')),
});
app.http('eventPurse', {
  route: 'events/{id}/purse', methods: ['GET', 'PUT'], authLevel: 'anonymous',
  handler: withGameNegotiation(createPurseHandler(resolveApi)),
});

function resolveAdmissionApi(): AdmissionApi {
  const resolved = resolveApi();
  return { verify: resolved.verify, limiter: resolved.limiter, store: resolved.admissions };
}
const admissionRoutes: readonly { readonly action: AdmissionAction; readonly suffix: string; readonly method: 'GET' | 'POST' }[] = [
  { action: 'list', suffix: '', method: 'GET' },
  { action: 'status', suffix: '/status', method: 'GET' },
  { action: 'invite', suffix: '/invite', method: 'POST' },
  { action: 'claim', suffix: '/claim', method: 'POST' },
  { action: 'approve', suffix: '/approve', method: 'POST' },
  { action: 'revoke', suffix: '/revoke', method: 'POST' },
];
for (const item of admissionRoutes) app.http(`playerAdmission-${item.action}`, {
  route: `events/{id}/admissions${item.suffix}`, methods: [item.method], authLevel: 'anonymous',
  handler: withGameNegotiation(createAdmissionHandler(resolveAdmissionApi, item.action)),
});

const testerRoutes: readonly { readonly action: TesterAction; readonly route: string; readonly method: 'GET' | 'POST' | 'PUT' }[] = [
  { action: 'list', route: 'events/{id}/test-access', method: 'GET' },
  { action: 'create', route: 'events/{id}/test-access/create', method: 'POST' },
  { action: 'revoke', route: 'events/{id}/test-access/revoke', method: 'POST' },
  { action: 'renew', route: 'events/{id}/test-access/renew', method: 'POST' },
  { action: 'workspace', route: 'tester/events/{id}/workspace', method: 'GET' },
  { action: 'scores', route: 'tester/events/{id}/rounds/{roundId}/scores', method: 'GET' },
  { action: 'score-hole', route: 'tester/events/{id}/rounds/{roundId}/players/{playerId}/holes/{holeNumber}', method: 'PUT' },
];
for (const item of testerRoutes) app.http(`testerAccess-${item.action}`, {
  route: item.route, methods: [item.method], authLevel: 'anonymous', handler: withGameNegotiation(createTesterHandler(resolveApi, item.action)),
});

const publicRoutes: readonly { readonly action: PublicAction; readonly route: string; readonly method: 'GET' | 'PUT' }[] = [
  { action: 'events', route: 'public/events', method: 'GET' },
  { action: 'workspace', route: 'public/events/{id}/workspace', method: 'GET' },
  { action: 'scores', route: 'public/events/{id}/rounds/{roundId}/scores', method: 'GET' },
  { action: 'score-hole', route: 'public/events/{id}/rounds/{roundId}/players/{playerId}/holes/{holeNumber}', method: 'PUT' },
  { action: 'score-game-hole', route: 'public/events/{id}/rounds/{roundId}/players/{playerId}/holes/{holeNumber}/games', method: 'PUT' },
  { action: 'event-leaderboard', route: 'public/events/{id}/leaderboard', method: 'GET' },
  { action: 'purse', route: 'public/events/{id}/purse', method: 'GET' },
  { action: 'games', route: 'public/events/{id}/rounds/{roundId}/games', method: 'PUT' },
  { action: 'kp', route: 'public/events/{id}/rounds/{roundId}/kp', method: 'PUT' },
];
let publicApi: PublicApi | undefined;
function resolvePublicApi(): PublicApi {
  publicApi ??= createPublicApi(process.env);
  return publicApi;
}
for (const item of publicRoutes) app.http(`publicAccess-${item.action}`, {
  route: item.route, methods: [item.method], authLevel: 'anonymous', handler: withGameNegotiation(createPublicHandler(resolvePublicApi, item.action)),
});

const quickRoutes: readonly { readonly action: QuickRoundAction; readonly route: string; readonly methods: ('GET' | 'PUT' | 'POST')[] }[] = [
  { action: 'create-player', route: 'public/players', methods: ['POST'] },
  { action: 'courses', route: 'public/quick-rounds/courses', methods: ['GET'] },
  { action: 'players', route: 'public/quick-rounds/players', methods: ['GET'] },
  { action: 'version', route: 'public/quick-rounds/courses/{courseId}/versions/{versionId}', methods: ['GET'] },
  { action: 'create', route: 'public/quick-rounds/{id}', methods: ['PUT'] },
  { action: 'workspace', route: 'public/quick-rounds/{id}/workspace', methods: ['GET', 'PUT'] },
  { action: 'archive', route: 'public/quick-rounds/{id}/archive', methods: ['PUT'] },
  { action: 'fix-index', route: 'public/quick-rounds/{id}/players/{playerId}/handicap-index', methods: ['POST'] },
];
for (const item of quickRoutes) app.http(`quickRound-${item.action}`, {
  route: item.route, methods: item.methods, authLevel: 'anonymous', handler: withGameNegotiation(createQuickRoundHandler(resolvePublicApi, item.action)),
});
// Shared templates negotiate only `gameTemplates=1`, like the organizer template routes.
app.http('quickRound-game-templates', {
  route: 'public/quick-rounds/game-templates', methods: ['GET'], authLevel: 'anonymous',
  handler: createQuickRoundHandler(resolvePublicApi, 'game-templates'),
});
