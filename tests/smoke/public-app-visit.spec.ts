import type { Page, TestInfo } from '@playwright/test';
import { expect, test } from './test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { build, preview } from 'vite';
import { isHoleScore } from '../../src/contracts/scoring';
import { isRecord } from '../../src/contracts/events';
import type { ScoreWriteResult } from '../../src/domain/scoring';
import type { EventWorkspace } from '../../src/domain/setup';
import { fictionalResumeRound } from './score-resume-fixture-data';
import { fictionalCapturedRound } from './games-fixture-data';
import { calculateCourseHandicap } from '../../src/domain/stableford';

const fixtureEntry = 'tests/smoke/public-app-fixture.tsx';

/** The built fixture's entry script and stylesheet, as served paths. */
interface FixtureAssets {
  readonly script: string;
  readonly styles: readonly string[];
}

/**
 * Bundles the public app fixture once and serves it like the deployed app.
 * Every visit in this test is a cold page load. Served from the dev server, each load fetched and evaluated
 * hundreds of unbundled modules, which made up most of the run time and on CI WebKit came close to the timeout.
 */
async function startBundledFixture(testInfo: TestInfo) {
  const outDir = testInfo.outputPath('public-app-bundle');
  await build({
    configFile: false, logLevel: 'error', esbuild: { jsx: 'automatic' },
    build: {
      outDir, emptyOutDir: true, manifest: true, minify: false, reportCompressedSize: false,
      rollupOptions: { input: fixtureEntry },
    },
  });
  const server = await preview({
    configFile: false, logLevel: 'error',
    build: { outDir }, preview: { host: '127.0.0.1', port: 0 },
  });
  const address = server.httpServer.address();
  if (!address || typeof address === 'string') throw new Error('Public app fixture server did not start.');
  return {
    origin: `http://127.0.0.1:${String(address.port)}`,
    assets: readFixtureAssets(outDir),
    close: () => server.close(),
  };
}

function readFixtureAssets(outDir: string): FixtureAssets {
  const manifest: unknown = JSON.parse(readFileSync(join(outDir, '.vite', 'manifest.json'), 'utf8'));
  if (!isRecord(manifest)) throw new Error('Missing public app fixture manifest.');
  const entry = manifest[fixtureEntry];
  if (!isRecord(entry) || typeof entry.file !== 'string') throw new Error('Missing public app fixture entry.');
  const styles = Array.isArray(entry.css) ? entry.css.filter((file): file is string => typeof file === 'string') : [];
  return { script: `/${entry.file}`, styles: styles.map((file) => `/${file}`) };
}

function fixturePage(assets: FixtureAssets) {
  const styleLinks = assets.styles.map((href) => `<link rel="stylesheet" href="${href}">`).join('');
  return '<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1">'
    + `<link rel="manifest" href="/manifest.webmanifest">${styleLinks}</head>`
    + `<body><div id="public-app-fixture"></div><script type="module" src="${assets.script}"></script></body></html>`;
}

/**
 * The scoring layout does not depend on the hole, so it is checked on the first visit (opened from a link), the
 * first resumed cold visit, and the last visit (Save Hole in place of Save & Next Hole). Every visit still checks
 * that it resumes on the right hole and saves.
 */
const layoutCheckVisits = new Set([1, 2, 18]);

/** Checks the compact mobile scoring screen: one row of round actions, round score buttons, Refresh below Save. */
async function expectCompactScoringLayout(page: Page, saveLabel: string) {
  await expect(page.getByRole('button', { name: /^Sign (in|out)$/ })).toHaveCount(0);
  const roundPicker = page.getByRole('combobox', { name: 'Round', exact: true });
  expect(await roundPicker.evaluate((element) => element.closest('details'))).toBeNull();
  await expect(page.locator('.score-round-tools')).toHaveCount(0);
  const toolbar = page.locator('.score-toolbar');
  for (const name of ['Scorecards', 'Enter scores', 'Games', 'Leaderboard']) {
    await expect(toolbar.getByRole('button', { name, exact: true })).toBeVisible();
  }
  const actionBounds = await Promise.all((await toolbar.getByRole('button').all()).map((button) => button.boundingBox()));
  const firstAction = actionBounds[0];
  if (!firstAction) throw new Error('Missing mobile round actions.');
  for (const bounds of actionBounds) {
    if (!bounds) throw new Error('Missing visible mobile action.');
    expect(bounds.y).toBeCloseTo(firstAction.y, 0);
    expect(bounds.width).toBeGreaterThanOrEqual(44);
    expect(bounds.height).toBeGreaterThanOrEqual(44);
  }
  // Refresh stays in the top row as on every scoring screen, and is repeated below Save & Next.
  await expect(toolbar.getByRole('button', { name: 'Refresh saved round', exact: true })).toHaveCount(1);
  await expect(page.getByRole('button', { name: 'Save changes', exact: true })).toHaveCount(0);
  // The -, + and X buttons are round: each must be as wide as it is tall, not stretched into an oval.
  for (const control of await page.locator('.entry-value button').all()) {
    const box = await control.boundingBox();
    if (!box) throw new Error('Missing score control.');
    expect(Math.abs(box.width - box.height)).toBeLessThanOrEqual(1);
    expect(box.width).toBeGreaterThanOrEqual(44);
  }
  const save = page.getByRole('button', { name: saveLabel, exact: true });
  const refresh = page.locator('.group-save-actions').getByRole('button', { name: 'Refresh saved round', exact: true });
  await expect(refresh.locator('svg')).toBeVisible();
  await expect(refresh.locator('.score-action-label')).toBeHidden();
  const saveBounds = await save.boundingBox();
  const refreshBounds = await refresh.boundingBox();
  if (!saveBounds || !refreshBounds) throw new Error('Missing scoring actions.');
  expect(refreshBounds.y).toBeGreaterThanOrEqual(saveBounds.y + saveBounds.height);
}

test('the full public app resumes the next hole across eighteen home-screen-style cold visits', async ({ page }, testInfo) => {
  test.setTimeout(90000);
  const fixture = await startBundledFixture(testInfo);
  let stored = structuredClone(fictionalResumeRound);
  const capturedIndices = new Map(stored.cards.map((card, index) => [
    card.playerId, index === 0 ? '18.9' : index === 1 ? '0' : index === 2 ? '+2.1' : null,
  ]));
  const capturedIndex = (playerId: string) => {
    const value = capturedIndices.get(playerId);
    if (value === undefined) throw new Error('Missing fictional captured index.');
    return value;
  };
  stored = { ...stored, courseHandicaps: stored.cards.map((card) => {
    const value = capturedIndex(card.playerId);
    const result = value == null ? 'missing-handicap-index' : calculateCourseHandicap(value, fictionalCapturedRound.teeProfile);
    return typeof result === 'number' ? { playerId: card.playerId, courseHandicap: result }
      : { playerId: card.playerId, courseHandicap: null, unavailableReason: result };
  }) };
  stored = { ...stored, groups: stored.groups.map((group) => ({ ...group, startingHole: group.number === 2 ? 10 : 1 })) };
  let writes = 0;
  let reads = 0;
  const errors: string[] = [];
  page.on('pageerror', (error) => { errors.push(error.message); });
  try {
    const origin = fixture.origin;
    await page.route(`${origin}/`, (route) => route.fulfill({ contentType: 'text/html', body: fixturePage(fixture.assets) }));
    await page.route(`${origin}/__public-api/**`, async (route) => {
      const request = route.request();
      expect(request.headers().authorization).toBeUndefined();
      const path = new URL(request.url()).pathname.replace('/__public-api/public/', '');
      if (request.method() === 'GET' && path === 'events') {
        await route.fulfill({ json: { events: [{ id: stored.eventId, name: stored.eventName,
          role: 'viewer', status: 'active', etag: 'public-event', createdAt: '2026-01-01T00:00:00Z' }] } }); return;
      }
      if (request.method() === 'GET' && path.endsWith('/workspace')) {
        const workspace: EventWorkspace = {
          event: { id: stored.eventId, name: stored.eventName, role: 'viewer', status: 'active',
            etag: 'public-event', createdAt: '2026-01-01T00:00:00Z' },
          etag: 'public-event', location: 'Fictional location', publicAccess: true, canViewScores: true,
          roster: stored.cards.map(({ playerId, displayName }, index) => ({
            playerId, displayName, handicapIndexValue: index === 0 ? '29.2' : capturedIndex(playerId),
          })),
          rounds: [{ ...fictionalCapturedRound, id: stored.roundId, name: stored.roundName,
            groups: stored.groups, scoringStarted: stored.setupLocked,
            players: stored.cards.map(({ playerId, displayName }) => ({
              playerId, displayName, handicapIndexValue: capturedIndex(playerId),
            })),
          }],
        };
        await route.fulfill({ json: workspace }); return;
      }
      if (request.method() === 'GET' && path.endsWith('/scores')) {
        reads++;
        await route.fulfill({ json: stored }); return;
      }
      if (request.method() !== 'PUT' || !path.includes('/holes/')) throw new Error(`Unexpected public fixture request: ${path}`);
      const parts = path.split('/');
      const playerId = parts[5];
      const holeNumber = Number(parts[7]);
      const payload: unknown = request.postDataJSON();
      if (!isRecord(payload) || !isHoleScore(payload.score)) throw new Error('Invalid fictional hole input.');
      const card = stored.cards.find((item) => item.playerId === playerId);
      const hole = card?.holes.find((item) => item.number === holeNumber);
      if (!card || !hole) throw new Error('Unknown fictional score target.');
      const headers = request.headers();
      const etag = headers['if-match'] ?? null;
      const requestId = headers['idempotency-key'];
      if (!requestId || card.etag !== etag || etag === null && headers['if-none-match'] !== '*') {
        await route.fulfill({ status: 409, json: { code: 'SCORE_CHANGED' } }); return;
      }
      const score = payload.score;
      const recordedAt = '2026-01-01T00:00:00Z';
      stored = { ...stored, setupLocked: true, lastUpdatedAt: recordedAt,
        cards: stored.cards.map((item) => item.playerId === playerId ? {
          ...item, etag: `fictional-card-${String(++writes)}`, updatedAt: recordedAt,
          holes: item.holes.map((entry) => entry.number === holeNumber ? { ...entry, score } : entry),
        } : item),
      };
      const result: ScoreWriteResult = { round: stored, change: { id: requestId,
        eventId: stored.eventId, roundId: stored.roundId, playerId: card.playerId, holeNumber,
        before: hole.score, after: score, expectedEtag: etag, recordedAt,
        recordedBy: { kind: 'public-score', eventId: stored.eventId },
      } };
      await route.fulfill({ json: result });
    });
    await page.setViewportSize({ width: 402, height: 874 });
    for (let visit = 1; visit <= 18; visit++) {
      const hole = (visit + 8) % 18 + 1;
      const nextHole = hole === 18 ? 1 : hole + 1;
      await page.goto(visit === 1 ? `${origin}/#events?event=${stored.eventId}&round=${stored.roundId}` : `${origin}/`);
      const form = page.getByRole('form', { name: `Group ${String(visit === 1 ? 1 : 2)} hole ${String(visit === 1 ? 1 : hole)} entry`, exact: true });
      await expect(form).toBeVisible();
      await expect(page.getByRole('region', { name: 'Round scores', exact: true })).toBeFocused();
      if (visit === 1) {
        const headings = page.locator('.entry-heading h3');
        await expect(headings.nth(1)).toContainText('CH 0');
        await page.setViewportSize({ width: 320, height: 874 });
        await page.evaluate(() => { document.documentElement.style.fontSize = '125%'; });
        for (const heading of await headings.all()) {
          expect(await heading.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
        }
        await expect(form.getByRole('status', { name: 'No unsaved scores', exact: true })).toHaveAttribute('data-state', 'idle');
        await expect(form.locator('.score-indicator-count')).toHaveCount(0);
        await page.evaluate(() => { document.documentElement.style.fontSize = ''; });
        await page.setViewportSize({ width: 402, height: 874 });
      }
      if (visit === 1) {
        await page.getByLabel('View group').selectOption('2');
        await expect(page.locator('.entry-heading h3').nth(0)).toContainText('CH +');
        await expect(page.locator('.entry-heading h3').nth(1)).toContainText('NH');
      }
      expect(await page.evaluate(() => window.innerWidth)).toBe(402);
      const roundPicker = page.getByRole('combobox', { name: 'Round', exact: true });
      await expect(roundPicker).toHaveValue(stored.roundId);
      await expect(roundPicker).toBeVisible();
      await expect(roundPicker).toBeEnabled();
      const saveLabel = visit === 18 ? 'Save Hole' : 'Save & Next Hole';
      if (layoutCheckVisits.has(visit)) await expectCompactScoringLayout(page, saveLabel);
      const field = page.getByLabel('Fictional golfer 3 score', { exact: true });
      await expect(field).toBeInViewport({ ratio: 1 });
      const before = await field.evaluate((element) => element.getBoundingClientRect().top + scrollY);
      const discard = page.getByRole('button', { name: 'Discard unsaved scores', exact: true });
      await expect(discard).toBeDisabled();
      await field.fill('4');
      await expect(discard).toBeEnabled();
      await expect(roundPicker).toBeDisabled();
      expect(await field.evaluate((element) => element.getBoundingClientRect().top + scrollY)).toBeCloseTo(before, 0);
      if (visit === 1) await page.screenshot({ path: testInfo.outputPath('focused-group-entry.png') });
      await page.getByRole('button', { name: saveLabel, exact: true }).click();
      await expect(page.getByRole('status', { name: 'Scores saved', exact: true })).toBeVisible();
      await expect(roundPicker).toBeEnabled();
      expect(stored.cards[2]?.holes[hole - 1]?.score).toEqual({ kind: 'strokes', strokes: 4 });
      if (visit < 18) {
        const heading = page.getByRole('heading', { name: `Hole ${String(nextHole)}`, exact: true });
        await expect(heading).toBeFocused();
        await expect(heading).toBeInViewport();
        await expect(page.getByRole('heading', { name: 'Round scorecard', exact: true })).toHaveCount(0);
      } else {
        await expect(page.getByRole('heading', { name: 'Round scorecard', exact: true })).toBeVisible();
      }
      const location = await page.evaluate(() => JSON.parse(localStorage.getItem('perly-golf-max:last-score-location:v1') ?? 'null') as unknown);
      expect(location).toEqual({ version: 1, eventId: stored.eventId, roundId: stored.roundId,
        groupNumber: 2, holeNumber: visit === 18 ? hole : nextHole, view: visit === 18 ? 'cards' : 'entry' });
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    }
    expect(writes).toBe(18);
    expect(reads).toBeGreaterThanOrEqual(18);
    await page.setViewportSize({ width: 320, height: 874 });
    await page.goto(`${origin}/#group?event=${stored.eventId}`);
    const roster = page.getByRole('region', { name: 'Event roster', exact: true });
    await expect(roster.getByLabel('Current Handicap Index: 29.2', { exact: true })).toHaveText('HI 29.2');
    await expect(page.getByLabel('Course handicap: 19', { exact: true })).toHaveText('19');
    await expect(page.getByLabel('Course handicap: +2', { exact: true })).toHaveText('+2');
    await expect(roster.getByLabel('No Handicap Index', { exact: true })).toHaveCount(1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    expect(errors).toEqual([]);
  } finally { await fixture.close(); }
});
