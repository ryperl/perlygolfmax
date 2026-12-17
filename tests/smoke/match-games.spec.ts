import { createServer } from 'vite';
import type { Locator, Page, TestInfo } from '@playwright/test';
import { expect, test } from './test';
import { isHoleScore, isRoundScores } from '../../src/contracts/scoring';
import { isRecord } from '../../src/contracts/events';
import { isRoundGameDefinitions } from '../../src/contracts/games';
import { isEventWorkspace } from '../../src/contracts/setup';
import type { RoundGameDefinition } from '../../src/domain/games';
import type { GameWriteResult, HoleScore, RoundScores, ScoreWriteResult } from '../../src/domain/scoring';
import { mergeNassauRecords, mergeWolfRecords } from '../../src/domain/game-declarations';
import { contrastRatio } from './contrast';
import { backToScores, openSpecialsStep } from './specials-support';
import {
  matchFixture, matchRound, matchWorkspace, setupNassau, setupWolf, turnPressNassau, turnPressRound, withMatchResults, wolf,
} from './match-games-fixture-data';
import { namesOf, tapGolfers } from './tap-order-support';
import { declarationChip, pickedDeclarationChip } from './wolf-declaration-support';

/**
 * With setupGames, the round starts with the Wolf and Nassau the setup test saves, and no scores. `initial` replaces
 * the starting round altogether.
 */
async function openFixture(page: Page, testInfo: TestInfo, late = false, count: 9 | 18 = 18, setupGames = false,
  initial?: RoundScores) {
  const server = await createServer({
    configFile: false, cacheDir: testInfo.outputPath('vite-cache'),
    server: { host: '127.0.0.1', port: 0, hmr: false }, esbuild: { jsx: 'automatic' },
    optimizeDeps: { noDiscovery: true, include: ['react', 'react-dom', 'react-dom/client', 'react/jsx-runtime', 'react/jsx-dev-runtime'] },
    logLevel: 'error',
  });
  let stored = initial ?? (setupGames ? withMatchResults(matchRound(false, count), [setupWolf, setupNassau])
    : matchRound(late, count));
  let writes = 0, reads = 0, configWrites = 0;
  const targets: string[] = [];
  expect(isRoundScores(stored)).toBe(true);
  expect(isEventWorkspace(matchWorkspace(stored))).toBe(true);
  try {
    await server.listen();
    const address = server.httpServer?.address();
    if (!address || typeof address === 'string') throw new Error('Fictional match-game server unavailable');
    const origin = `http://127.0.0.1:${String(address.port)}`;
    await page.route(`${origin}/`, (route) => route.fulfill({ contentType: 'text/html',
      body: '<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"></head><body><div id="public-app-fixture"></div><script type="module" src="/tests/smoke/public-app-fixture.tsx"></script></body></html>' }));
    await page.route(`${origin}/__public-api/**`, async (route) => {
      const request = route.request(), headers = request.headers();
      expect(headers.authorization).toBeUndefined();
      const path = new URL(request.url()).pathname.replace('/__public-api/public/', '');
      if (request.method() === 'GET') {
        if (path === 'events') return route.fulfill({ json: { events: [matchWorkspace(stored).event] } });
        if (path.endsWith('/workspace')) return route.fulfill({ json: matchWorkspace(stored) });
        if (path.endsWith('/scores')) { reads++; return route.fulfill({ json: stored }); }
        // The Quick round Games step loads the course and player choices it shares with the other steps.
        if (path === 'quick-rounds/courses' || path === 'quick-rounds/players') return route.fulfill({ json: { items: [] } });
        if (path.startsWith('quick-rounds/courses/')) return route.fulfill({ status: 404, json: { error: 'NOT_FOUND' } });
        throw new Error(`Unexpected fictional match read: ${path}`);
      }
      const payload: unknown = request.postDataJSON();
      const requestId = headers['idempotency-key'], expectedEtag = headers['if-match'] ?? null;
      if (!requestId || request.method() !== 'PUT' || !isRecord(payload)) throw new Error('Missing conditional fictional request');
      if (!path.includes('/holes/') && path.endsWith('/games')) {
        if (!isRoundGameDefinitions(payload.games) || !stored.games) throw new Error('Invalid fictional game setup');
        expect(expectedEtag).toBe(stored.games.configuration.etag);
        const before = stored.games.configuration.games;
        stored = withMatchResults({ ...stored, games: { ...stored.games,
          configuration: { ...stored.games.configuration, etag: `fictional-games-v${String(++configWrites + 1)}` } } }, payload.games);
        const result: GameWriteResult = { round: stored, change: { id: requestId, eventId: stored.eventId,
          roundId: stored.roundId, expectedEtag, before, after: payload.games, recordedAt: '2026-01-01T00:00:00Z',
          recordedBy: { kind: 'public-score', eventId: stored.eventId } } };
        expect(isRoundScores(stored)).toBe(true);
        return route.fulfill({ json: result });
      }
      if (!isHoleScore(payload.score)) throw new Error('Invalid fictional score write');
      const parts = path.split('/'), playerId = parts[5], holeNumber = Number(parts[7]);
      const card = stored.cards.find((entry) => entry.playerId === playerId);
      const before = card?.holes.find((hole) => hole.number === holeNumber)?.score;
      if (!card || !before) throw new Error('Unknown fictional score target');
      expect(expectedEtag).toBe(card.etag);
      if (card.etag === null) expect(headers['if-none-match']).toBe('*');
      if (payload.score.wolf?.length) expect(payload.score.wolf[0]?.choice.gameEtag).toBe(stored.games?.configuration.etag);
      const after: HoleScore = { ...payload.score,
        ...(payload.score.wolf || before.wolf ? { wolf: mergeWolfRecords(payload.score.wolf ?? [], before.wolf) } : {}),
        ...(payload.score.nassau || before.nassau ? { nassau: mergeNassauRecords(payload.score.nassau ?? [], before.nassau) } : {}),
      };
      targets.push(path);
      const recordedAt = '2026-01-01T00:00:00Z';
      stored = withMatchResults({ ...stored, setupLocked: true, lastUpdatedAt: recordedAt,
        cards: stored.cards.map((entry) => entry.playerId === playerId ? { ...entry,
          etag: `fictional-card-v${String(++writes + 1)}`, updatedAt: recordedAt,
          holes: entry.holes.map((hole) => hole.number === holeNumber ? { ...hole, score: after } : hole),
        } : entry) });
      const result: ScoreWriteResult = { round: stored, change: { id: requestId, eventId: stored.eventId,
        roundId: stored.roundId, playerId: card.playerId, holeNumber, before, after, expectedEtag, recordedAt,
        recordedBy: { kind: 'public-score', eventId: stored.eventId } } };
      expect(isRoundScores(stored)).toBe(true);
      return route.fulfill({ json: result });
    });
    await page.goto(`${origin}/#events?event=${stored.eventId}&round=${stored.roundId}`);
    await expect(page.getByRole('form', { name: `Group 1 hole ${count === 9 ? '17' : '1'} entry`, exact: true })).toBeVisible();
    return {
      close: () => server.close(),
      counters: () => ({ writes, reads, configWrites, targets }),
      /** The saved hole score the fictional server holds now. */
      savedHole: (playerId: string, holeNumber: number) => stored.cards.find((card) => card.playerId === playerId)
        ?.holes.find((hole) => hole.number === holeNumber)?.score,
      /** The game definitions the fictional server holds now. */
      games: () => stored.games?.configuration.games ?? [],
      peerRevision() {
        if (!stored.games) throw new Error('Missing fictional games');
        stored = withMatchResults({ ...stored, games: { ...stored.games,
          configuration: { ...stored.games.configuration, etag: 'fictional-peer-revision' } } });
      },
      unsupported() {
        const { supportedGameKinds: _support, ...legacy } = stored;
        expect(_support).toBeDefined();
        stored = legacy;
      },
      resolveSavedHole() {
        stored = withMatchResults({ ...stored, cards: stored.cards.map((card) => ({ ...card,
          holes: card.holes.map((hole) => hole.number === 1
            ? { ...hole, score: { ...hole.score, kind: 'strokes' as const, strokes: card.playerId === wolf.playerIds[0] ? 3 : 4 } } : hole),
        })) });
      },
    };
  } catch (error) { await server.close(); throw error; }
}

/** Scoring lists a Quick round's games read-only; Edit games opens the Quick round Games step. */
async function openGamesStep(page: Page) {
  await page.getByRole('button', { name: 'Games', exact: true }).click();
  await page.getByRole('link', { name: 'Edit games', exact: true }).click();
  await expect(page.getByRole('button', { name: /^3\. Games/ })).toHaveAttribute('aria-current', 'step');
}

/** The Games step opens the editor straight away when the round has no games yet. */
async function addGame(page: Page) {
  const editor = page.getByRole('form', { name: 'Game settings', exact: true });
  if (await editor.isVisible()) return;
  await page.getByRole('button', { name: 'Add game', exact: true }).click();
}

async function backToScoring(page: Page) {
  await page.getByRole('button', { name: 'Start scoring', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Enter scores', exact: true })).toBeVisible();
}

for (const count of [9, 18] as const) {
  test(`separate ${String(count)}-hole Match Play saves one stake and a two-down press without Nassau bets`, async ({ page }, testInfo) => {
    const fixture = await openFixture(page, testInfo, false, count);
    try {
      await page.setViewportSize({ width: 390, height: 900 });
      await openGamesStep(page);
      await addGame(page);
      const editor = page.getByRole('form', { name: 'Game settings' });
      await editor.getByRole('combobox', { name: 'Game type', exact: true }).selectOption('match-play');
      await editor.getByRole('combobox', { name: 'Playing group', exact: true }).selectOption('1');
      await editor.getByRole('radio', { name: 'Gross', exact: true }).check();
      await editor.getByRole('combobox', { name: 'Golfer', exact: true }).selectOption('00000000-0000-4000-8000-000000000001');
      await editor.getByRole('combobox', { name: 'Opponent', exact: true }).selectOption('00000000-0000-4000-8000-000000000002');
      await expect(editor.getByText('Fictional golfer 1 vs Fictional golfer 2', { exact: true })).toBeVisible();
      await editor.getByRole('textbox', { name: 'Match stake per side · $', exact: true }).fill('1.01');
      await expect(editor.getByRole('textbox', { name: 'Front stake per side · $' })).toHaveCount(0);
      await editor.getByRole('button', { name: 'Save game', exact: true }).click();
      await expect(page.getByText('Game settings saved.', { exact: true })).toBeVisible();
      await backToScoring(page);
      await page.getByRole('button', { name: 'Enter scores', exact: true }).click();
      const start = count === 9 ? 17 : 1;
      for (const hole of [start, start + 1]) {
        const form = page.getByRole('form', { name: `Group 1 hole ${String(hole)} entry`, exact: true });
        await openSpecialsStep(form, 'game choices');
        const actions = form.getByRole('group', { name: 'Match Play · Match actions', exact: true });
        const summary = actions.locator('summary');
        await expect(actions.getByRole('button', { name: /Concede/ })).toHaveCount(0);
        await summary.focus();
        await summary.press('Enter');
        await expect(summary.locator('..')).toHaveJSProperty('open', true);
        const concede = actions.getByRole('button', { name: 'Concede to Fictional golfer 1', exact: true });
        expect((await concede.boundingBox())?.height).toBeGreaterThanOrEqual(44);
        await concede.click();
        await expect(summary).toContainText('Conceded to Fictional golfer 1 · Not saved');
        await backToScores(form);
        for (const input of await form.locator('input[inputmode="numeric"]').all()) await input.fill('4');
        await form.getByRole('button', { name: 'Save & Next Hole', exact: true }).click();
      }
      const next = count === 9 ? 10 : 3;
      const form = page.getByRole('form', { name: `Group 1 hole ${String(next)} entry`, exact: true });
      await openSpecialsStep(form, 'game choices');
      await form.getByRole('button', { name: 'Stage manual press', exact: true }).click();
      await backToScores(form);
      for (const input of await form.locator('input[inputmode="numeric"]').all()) await input.fill('4');
      await form.getByRole('button', { name: 'Save & Next Hole', exact: true }).click();
      await expect(page.getByRole('heading', { name: `Hole ${String(next + 1)}`, exact: true })).toBeVisible();
      await page.getByRole('button', { name: 'Games', exact: true }).click();
      const board = page.getByRole('region', { name: 'Match Play matchboard', exact: true });
      await expect(board.getByText('Match', { exact: true })).toBeVisible();
      await expect(board.getByText('Press', { exact: true })).toBeVisible();
      await expect(board.getByText('Front', { exact: true })).toHaveCount(0);
      await expect(board.getByText('Back', { exact: true })).toHaveCount(0);
      // After scoring, the format locks but the sides, stake and handicap rules stay editable.
      await openGamesStep(page);
      await page.getByRole('button', { name: 'Edit Match Play', exact: true }).click();
      await expect(page.getByLabel('Game name', { exact: true })).toBeDisabled();
      const sides = page.getByRole('group', { name: 'Sides', exact: true });
      await expect(sides.getByRole('combobox', { name: 'Golfer', exact: true })).toBeEnabled();
      await expect(page.getByLabel('Match stake per side ($)', { exact: true })).toBeEnabled();
      const rules = page.getByRole('group', { name: 'Rules', exact: true });
      const basis = rules.getByRole('radiogroup', { name: 'Score basis', exact: true });
      await expect(basis.getByRole('radio', { name: 'Gross', exact: true })).toBeEnabled();
      await expect(rules.getByText(/A game with a manual press keeps its score basis and handicap rule/)).toBeVisible();
      await page.getByRole('button', { name: 'Cancel editing', exact: true }).click();
      await expect(page.getByRole('button', { name: 'Edit Match Play', exact: true })).toBeEnabled();
      await backToScoring(page);
      expect(fixture.counters().configWrites).toBe(1);
      expect(fixture.counters().targets.filter((path) => path.endsWith('/games'))).toHaveLength(3);
      const savedReads = fixture.counters().reads;
      await page.getByRole('button', { name: 'Scorecards', exact: true }).click();
      await page.setViewportSize({ width: 320, height: 900 });
      await page.evaluate((theme) => {
        document.documentElement.dataset.theme = theme;
        document.documentElement.style.fontSize = '125%';
      }, count === 9 ? 'dark' : 'light');
      const positions = page.getByRole('region', { name: 'Match Play match positions', exact: true });
      await expect(positions.getByText('Fictional golfer 1 2 UP', { exact: true })).toBeVisible();
      await expect(positions.getByText(`Thru 3 · ${String(count - 3)} holes to play`, { exact: true })).toBeVisible();
      await expect(page.getByRole('cell', { name: `Fictional golfer 1, after hole ${String(start)} match position vs Fictional golfer 2: 1 up`, exact: true })).toHaveText('1 UP');
      await expect(page.getByRole('cell', { name: `Fictional golfer 2, after hole ${String(next)} match position vs Fictional golfer 1: 2 down`, exact: true })).toHaveText('2 DN');
      await expect(page.getByRole('cell', { name: `Fictional golfer 1, after hole ${String(next + 1)} match position vs Fictional golfer 2: pending`, exact: true })).toHaveText('—');
      const table = page.getByRole('table', { name: count === 9 ? 'Back nine scorecard' : 'Front nine scorecard', exact: true });
      if (count === 9) await expect(page.getByRole('table', { name: 'Front nine scorecard' })).toHaveCount(0);
      await table.getByRole('button', { name: 'Open scorecard for Fictional golfer 2', exact: true }).click();
      await expect(positions.getByText('2 DN', { exact: true })).toBeVisible();
      await expect(page.getByRole('row', { name: /Fictional golfer 1 · Match Play match position/ })).toHaveCount(0);
      expect(fixture.counters().reads).toBe(savedReads);
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await page.screenshot({ path: testInfo.outputPath('match-play-scorecard.png'), fullPage: true });
      await page.getByRole('combobox', { name: 'Game', exact: true }).selectOption('');
      await expect(positions).toHaveCount(0);
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      // Swapping golfer and opponent recalculates the match; the earlier concessions and press need review.
      await openGamesStep(page);
      await page.getByRole('button', { name: 'Edit Match Play', exact: true }).click();
      await sides.getByRole('combobox', { name: 'Opponent', exact: true }).selectOption('');
      await sides.getByRole('combobox', { name: 'Golfer', exact: true }).selectOption('00000000-0000-4000-8000-000000000002');
      await sides.getByRole('combobox', { name: 'Opponent', exact: true }).selectOption('00000000-0000-4000-8000-000000000001');
      await page.getByRole('button', { name: 'Save game', exact: true }).click();
      await expect(page.getByText('Game settings saved.', { exact: true })).toBeVisible();
      await expect(board.getByText('Needs review: 2 holes with concessions or halves and 1 manual press saved for earlier sides. '
        + 'Kept on the cards, not counted.', { exact: true })).toBeVisible();
      await expect(board.getByText('Fictional golfer 2 vs Fictional golfer 1', { exact: true })).toBeVisible();
      await expect(board.getByText('Match · manual press', { exact: true })).toHaveCount(0);
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await page.screenshot({ path: testInfo.outputPath('match-play-changed-sides.png'), fullPage: true });
    } finally { await fixture.close(); }
  });
}

async function narrowControls(page: Page, scope: Locator) {
  for (const select of await scope.getByRole('combobox').all()) {
    const style = await select.evaluate((element) => {
      const computed = getComputedStyle(element);
      const label = element.closest('label');
      return { height: element.getBoundingClientRect().height, color: computed.color, background: computed.backgroundColor,
        fits: label !== null && label.scrollWidth <= label.clientWidth, tag: element.tagName,
        label: label?.firstChild?.textContent, labelWidth: label?.clientWidth, labelScrollWidth: label?.scrollWidth };
    });
    expect(style.tag).toBe('SELECT');
    expect(style.height).toBeGreaterThanOrEqual(44);
    expect(style.fits, JSON.stringify(style)).toBe(true);
    expect(contrastRatio(style.color, style.background)).toBeGreaterThanOrEqual(4.5);
  }
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
}

for (const theme of ['light', 'dark']) {
  test(`Nassau and Wolf setup, declaration placement and staged choices at narrow ${theme}`, async ({ page }, testInfo) => {
    test.setTimeout(30000);
    const fixture = await openFixture(page, testInfo);
    try {
      await page.setViewportSize({ width: 320, height: 900 });
      await page.evaluate((value) => { document.documentElement.dataset.theme = value; document.documentElement.style.fontSize = '125%'; }, theme);
      await openGamesStep(page);
      await addGame(page);
      const editor = page.getByRole('form', { name: 'Game settings', exact: true });
      await editor.getByRole('combobox', { name: 'Game type', exact: true }).selectOption('wolf');
      await editor.getByRole('combobox', { name: 'Playing group', exact: true }).selectOption('1');
      await expect(editor.getByRole('combobox', { name: 'Wolf P1', exact: true })).toHaveCount(0);
      await editor.getByRole('radio', { name: 'Gross', exact: true }).check();
      await editor.getByLabel('Allow PIG', { exact: true }).check();
      await narrowControls(page, editor);
      await editor.getByRole('button', { name: 'Save game', exact: true }).click();
      await expect(page.getByText('Game settings saved.', { exact: true })).toBeVisible();
      await page.getByRole('button', { name: 'Add game', exact: true }).click();
      await editor.getByRole('combobox', { name: 'Game type', exact: true }).selectOption('nassau');
      await editor.getByRole('combobox', { name: 'Playing group', exact: true }).selectOption('1');
      await editor.getByRole('radio', { name: 'Gross', exact: true }).check();
      await editor.getByRole('combobox', { name: 'Nassau format', exact: true }).selectOption('two-v-two-best-ball');
      for (const [index, playerId] of wolf.playerIds.entries()) {
        await editor.getByRole('combobox', { name: `Team ${index < 2 ? '1' : '2'} golfer ${String(index % 2 + 1)}`, exact: true }).selectOption(playerId);
      }
      await editor.getByRole('button', { name: 'No planned money', exact: true }).click();
      await editor.getByLabel('Front stake per side · $', { exact: true }).fill('1.01');
      await narrowControls(page, editor);
      await editor.getByRole('button', { name: 'Save game', exact: true }).click();
      await expect(page.getByText('Game settings saved.', { exact: true })).toBeVisible();
      expect(fixture.counters().configWrites).toBe(2);
      // The saved-results test below starts from these games, so setup must save exactly them, ids aside.
      const withoutIds = (games: readonly RoundGameDefinition[]) => JSON.parse(JSON.stringify(games,
        (key, value: unknown) => key === 'id' ? undefined : value)) as unknown;
      expect(withoutIds(fixture.games())).toEqual(withoutIds([setupWolf, setupNassau]));
      await backToScoring(page);
      await page.getByRole('button', { name: 'Enter scores', exact: true }).click();
      const form = page.getByRole('form', { name: 'Group 1 hole 1 entry', exact: true });
      await tapGolfers(form, namesOf(matchFixture.cards, wolf.playerIds.slice(0, 3)));
      const controls = form.locator('.round-game-hole-controls');
      expect(await form.evaluate((element) => element.querySelector('form'))).toBeNull();
      const wolfControls = form.getByRole('group', { name: 'Wolf · Hole 1', exact: true });
      const nassauControls = form.getByRole('group', { name: 'Nassau · Match actions', exact: true });
      expect(await wolfControls.evaluate((element) => {
        const scores = element.closest('form')?.querySelector('.group-entry-rows');
        return !!scores && (element.compareDocumentPosition(scores) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
      })).toBe(true);
      // One-tap declaration chips are taller than the old dropdown. At 320px with 125% text the partner chips
      // wrap to two columns, so the card gets about 490px; the budget still catches a card that grows further.
      expect((await wolfControls.boundingBox())?.height).toBeLessThanOrEqual(500);
      // Partner names wrap instead of ending in "…", so golfers whose names share a long start stay distinct.
      const clippedNames = await wolfControls.locator('.wolf-declaration-label').evaluateAll((labels) =>
        labels.filter((label) => label.scrollHeight > label.clientHeight + 1 || label.scrollWidth > label.clientWidth + 1)
          .map((label) => label.textContent));
      expect(clippedNames).toEqual([]);
      // Wolf choices come before the scores; Nassau presses wait for the game choices step.
      await expect(nassauControls).toHaveCount(0);
      await narrowControls(page, controls);
      if (testInfo.project.name === 'iphone-16-pro-webkit') {
        const pig = declarationChip(form, 'PIG ×3');
        await pig.evaluate((element) => { element.scrollIntoView({ block: 'center' }); });
        await expect.poll(() => pig.evaluate((element) => {
          const box = element.getBoundingClientRect();
          // The center can land on the chip's label span, which still belongs to the chip.
          const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
          return hit !== null && element.contains(hit);
        })).toBe(true);
        await wolfControls.screenshot({ path: `coverage/wolf-declaration-${theme}-phone.png` });
      }
      await expect(form.locator('button[type="submit"], button:not([type])')).toHaveCount(1);
      await declarationChip(form, 'PIG ×3').click();
      await openSpecialsStep(form, 'game choices');
      await narrowControls(page, controls);
      await expect(nassauControls.getByRole('combobox')).toHaveCount(0);
      await nassauControls.locator('summary').click();
      const concede = nassauControls.getByRole('button', { name: 'Concede to Fictional golfer 4 + Fictional golfer 3', exact: true });
      expect((await concede.boundingBox())?.height).toBeGreaterThanOrEqual(44);
      await concede.click();
      await expect(nassauControls.locator('summary')).toContainText('Not saved');
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      expect(fixture.counters().writes).toBe(0);
    } finally { await fixture.close(); }
  });

  test(`Nassau and Wolf saved-only results, hole save and Wolf order review at narrow ${theme}`, async ({ page }, testInfo) => {
    // Starts from the games the setup test above saves, with hole 1's PIG and Nassau concession staged again.
    const fixture = await openFixture(page, testInfo, false, 18, true);
    try {
      await page.setViewportSize({ width: 320, height: 900 });
      await page.evaluate((value) => { document.documentElement.dataset.theme = value; document.documentElement.style.fontSize = '125%'; }, theme);
      const form = page.getByRole('form', { name: 'Group 1 hole 1 entry', exact: true });
      await tapGolfers(form, namesOf(matchFixture.cards, wolf.playerIds.slice(0, 3)));
      const wolfControls = form.getByRole('group', { name: 'Wolf · Hole 1', exact: true });
      const nassauControls = form.getByRole('group', { name: 'Nassau · Match actions', exact: true });
      await declarationChip(form, 'PIG ×3').click();
      await openSpecialsStep(form, 'game choices');
      await nassauControls.locator('summary').click();
      await nassauControls.getByRole('button', { name: 'Concede to Fictional golfer 4 + Fictional golfer 3', exact: true }).click();
      await expect(nassauControls.locator('summary')).toContainText('Not saved');
      await page.getByRole('button', { name: 'Games', exact: true }).click();
      const openWolf = async () => {
        const summary = page.getByText('Wolf · Game standings', { exact: true });
        if (!await summary.evaluate((element) => {
          const details = element.closest('details');
          if (!details) throw new Error('Missing Wolf standings disclosure');
          return details.open;
        })) await summary.click();
      };
      await openWolf();
      const wolfResults = page.getByRole('region', { name: 'Wolf results', exact: true });
      await expect(wolfResults.getByRole('cell', { name: '3', exact: true })).toHaveCount(0);
      await expect(page.getByRole('region', { name: 'Nassau matchboard', exact: true })).toContainText('No holes decided yet');
      await page.getByRole('button', { name: 'Refresh saved round', exact: true }).first().click();
      await openWolf();
      await expect(wolfResults.getByRole('columnheader', { name: 'Earned dots', exact: true })).toBeVisible();
      await expect(wolfResults.getByRole('columnheader', { name: 'Lost', exact: true })).toHaveCount(0);
      expect(fixture.counters().writes).toBe(0);
      await page.getByRole('button', { name: 'Enter scores', exact: true }).click();
      await expect(pickedDeclarationChip(form)).toHaveAccessibleName('PIG ×3, before drives');
      const scores = form.locator('input[inputmode="numeric"]');
      await expect(scores).toHaveCount(4);
      for (const input of await scores.all()) await input.fill('4');
      await form.getByRole('button', { name: 'Save & Next Hole', exact: true }).click();
      await expect(page.getByRole('heading', { name: 'Hole 2', exact: true })).toBeVisible();
      expect(fixture.counters().writes).toBe(4);
      expect(fixture.counters().targets.filter((path) => path.endsWith('/games'))).toHaveLength(1);
      await page.getByRole('button', { name: 'Previous hole', exact: true }).click();
      await expect(declarationChip(form, 'Blind ×2')).toBeDisabled();
      await expect(form.getByRole('combobox', { name: 'Wolf match outcome', exact: true })).toHaveCount(0);
      await page.getByRole('button', { name: 'Games', exact: true }).click();
      await openWolf();
      await expect(wolfResults.getByRole('cell', { name: '3', exact: true })).toHaveCount(0);
      fixture.resolveSavedHole();
      await expect(wolfResults.getByRole('cell', { name: '3', exact: true })).toHaveCount(0);
      await page.getByRole('button', { name: 'Refresh saved round', exact: true }).first().click();
      await openWolf();
      await expect(wolfResults.getByRole('cell', { name: '3', exact: true })).toHaveCount(1);
      await page.getByRole('button', { name: 'Leaderboard', exact: true }).click();
      await page.getByRole('combobox', { name: 'Leaderboard game', exact: true }).selectOption({ index: 0 });
      await expect(page.getByLabel('3 earned dots', { exact: true })).toBeVisible();
      await narrowControls(page, page.getByRole('region', { name: 'Round leaderboard', exact: true }));
      // Swapping the first two Wolves after scoring holds hole 1's PIG for review until it is declared again.
      await openGamesStep(page);
      await page.getByRole('button', { name: 'Edit Wolf', exact: true }).click();
      const order = page.getByRole('group', { name: 'Wolf order', exact: true });
      await expect(order.getByRole('combobox', { name: 'First Wolf', exact: true })).toHaveValue(wolf.playerIds[0] ?? '');
      await order.getByRole('combobox', { name: 'First Wolf', exact: true }).selectOption(wolf.playerIds[1] ?? '');
      await expect(order.getByRole('combobox', { name: 'Second Wolf', exact: true })).toHaveValue(wolf.playerIds[0] ?? '');
      await narrowControls(page, order);
      await page.getByRole('button', { name: 'Save game', exact: true }).click();
      await expect(page.getByText('Game settings saved.', { exact: true })).toBeVisible();
      await openWolf();
      await expect(wolfResults.getByText(/Needs review: Hole 1 kept a declaration made for a different Wolf/)).toBeVisible();
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await page.screenshot({ path: testInfo.outputPath(`wolf-order-review-${theme}.png`), fullPage: true });
      await backToScoring(page);
      await page.getByRole('button', { name: 'Enter scores', exact: true }).click();
      await expect(wolfControls.getByText(/made for a different Wolf before the order/)).toBeVisible();
      await declarationChip(form, 'Blind ×2').click();
      await form.getByRole('button', { name: 'Save & Next Hole', exact: true }).click();
      await expect(page.getByRole('heading', { name: 'Hole 2', exact: true })).toBeVisible();
      await page.getByRole('button', { name: 'Games', exact: true }).click();
      await openWolf();
      await expect(wolfResults.getByText(/Needs review/)).toHaveCount(0);
    } finally { await fixture.close(); }
  });
}

test('saved late Wolf decisions stay read-only, corrections use peer revision, and old APIs disable match declarations', async ({ page }, testInfo) => {
  test.setTimeout(30000);
  const fixture = await openFixture(page, testInfo, true);
  try {
    const form = page.getByRole('form', { name: 'Group 1 hole 1 entry', exact: true });
    await expect(pickedDeclarationChip(form)).toHaveAccessibleName('PIG ×3, before drives');
    await expect(declarationChip(form, 'Blind ×2')).toBeDisabled();
    await expect(form.getByText('Choice recorded after scores were saved. Tee-shot timing was not verified.')).toBeVisible();
    fixture.peerRevision();
    await page.getByRole('button', { name: 'Refresh saved round', exact: true }).first().click();
    await expect(form.getByRole('combobox', { name: 'Wolf match outcome', exact: true })).toBeEnabled();
    await form.getByRole('combobox', { name: 'Wolf match outcome', exact: true }).selectOption('halved');
    await form.getByRole('button', { name: 'Save & Next Hole', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Hole 2', exact: true })).toBeVisible();
    expect(fixture.counters().writes).toBe(1);
    await page.getByRole('button', { name: 'Previous hole', exact: true }).click();
    await expect(declarationChip(form, 'Blind ×2')).toBeDisabled();
    await expect(form.getByText('Choice recorded after scores were saved. Tee-shot timing was not verified.')).toBeVisible();
    await page.getByRole('button', { name: 'Games', exact: true }).click();
    const results = page.getByRole('region', { name: 'Fictional Wolf results', exact: true });
    await expect(results.getByText('Saved hole choices and winners', { exact: true })).toHaveCount(0);
    await expect(results.getByRole('columnheader', { name: 'Dot balance', exact: true })).toBeVisible();
    fixture.unsupported();
    await page.getByRole('button', { name: 'Refresh saved round', exact: true }).first().click();
    await openGamesStep(page);
    await expect(page.getByText('Editing this game is temporarily unavailable in this app version.')).toHaveCount(2);
    await addGame(page);
    const editor = page.getByRole('form', { name: 'Game settings', exact: true });
    for (const kind of ['stroke-play', 'wolf', 'nassau']) await expect(editor.locator(`option[value="${kind}"]`)).toHaveJSProperty('disabled', true);
    await editor.getByRole('button', { name: 'Cancel editing', exact: true }).click();
    await backToScoring(page);
    await page.getByRole('button', { name: 'Enter scores', exact: true }).click();
    await expect(form.getByRole('combobox', { name: 'Wolf match outcome', exact: true })).toBeDisabled();
    await expect(form.getByText('Wolf choices are temporarily unavailable in this app version.')).toBeVisible();
    await openSpecialsStep(form, 'game choices');
    await expect(form.getByText('Nassau choices are temporarily unavailable in this app version.')).toBeVisible();
    expect(fixture.counters().writes).toBe(1);
  } finally { await fixture.close(); }
});

for (const theme of ['light', 'dark']) {
  const [golferOne, golferTwo] = matchFixture.cards.map((card) => card.playerId);
  /** A 320px phone in this theme, at 125% text size. */
  const narrow = async (page: Page) => {
    await page.setViewportSize({ width: 320, height: 900 });
    await page.evaluate((value) => { document.documentElement.dataset.theme = value; document.documentElement.style.fontSize = '125%'; }, theme);
  };
  test(`Nassau turn press setup switch at narrow ${theme}`, async ({ page }, testInfo) => {
    const setup = await openFixture(page, testInfo, false, 18, false, turnPressRound(false));
    try {
      await narrow(page);
      await openGamesStep(page);
      await addGame(page);
      const editor = page.getByRole('form', { name: 'Game settings', exact: true });
      await editor.getByRole('combobox', { name: 'Game type', exact: true }).selectOption('nassau');
      await editor.getByRole('combobox', { name: 'Playing group', exact: true }).selectOption('1');
      await editor.getByRole('radio', { name: 'Gross', exact: true }).check();
      await editor.getByRole('combobox', { name: 'Golfer', exact: true }).selectOption(golferOne ?? '');
      await editor.getByRole('combobox', { name: 'Opponent', exact: true }).selectOption(golferTwo ?? '');
      await editor.getByLabel('Front stake per side · $', { exact: true }).fill('5');
      await editor.getByLabel('Back stake per side · $', { exact: true }).fill('5');
      await editor.getByLabel('Overall stake per side · $', { exact: true }).fill('10');
      const toggle = editor.getByRole('switch', { name: /Press the back at the turn/ });
      await expect(toggle).not.toBeChecked();
      await toggle.focus();
      await page.keyboard.press('Space');
      await expect(toggle).toBeChecked();
      const row = editor.locator('label.game-switch');
      const look = await row.evaluate((element) => {
        const hint = element.querySelector('small');
        const hintStyle = hint ? getComputedStyle(hint) : null;
        let background = 'rgba(0, 0, 0, 0)';
        for (let node: Element | null = element; node && background === 'rgba(0, 0, 0, 0)'; node = node.parentElement) {
          background = getComputedStyle(node).backgroundColor;
        }
        return { height: element.getBoundingClientRect().height, fits: element.scrollWidth <= element.clientWidth,
          hint: hintStyle?.color ?? '', background };
      });
      expect(look.height).toBeGreaterThanOrEqual(44);
      expect(look.fits).toBe(true);
      expect(contrastRatio(look.hint, look.background)).toBeGreaterThanOrEqual(4.5);
      await row.screenshot({ path: `coverage/nassau-turn-press-switch-${theme}-phone.png` });
      await editor.getByRole('button', { name: 'Save game', exact: true }).click();
      await expect(page.getByText('Game settings saved.', { exact: true })).toBeVisible();
      const withoutIds = (games: readonly RoundGameDefinition[]) => JSON.parse(JSON.stringify(games,
        (key, value: unknown) => key === 'id' ? undefined : value)) as unknown;
      expect(withoutIds(setup.games())).toEqual(withoutIds([turnPressNassau]));
    } finally { await setup.close(); }
  });

  test(`Nassau turn press chip saves with the hole and doubles the back at narrow ${theme}`, async ({ page }, testInfo) => {
    const fixture = await openFixture(page, testInfo, false, 18, false, turnPressRound(true));
    try {
      await narrow(page);
      await page.getByRole('button', { name: 'Enter scores', exact: true }).click();
      await page.getByLabel('Jump to hole').selectOption('10');
      const form = page.getByRole('form', { name: 'Group 1 hole 10 entry', exact: true });
      for (const input of await form.locator('input[inputmode="numeric"]').all()) await input.fill('4');
      await openSpecialsStep(form, 'game choices');
      const actions = form.getByRole('group', { name: 'Nassau · Match actions', exact: true });
      await expect(actions.getByText('Fictional golfer 2 is 1 down at the turn.', { exact: true })).toBeVisible();
      const chip = actions.getByRole('button', { name: 'Press the back: $5.00 → $10.00', exact: true });
      expect((await chip.boundingBox())?.height).toBeGreaterThanOrEqual(44);
      await chip.click();
      await expect(chip).toHaveAttribute('aria-pressed', 'true');
      await expect(actions.getByText(/Not saved yet/)).toBeVisible();
      expect(fixture.counters().writes).toBe(0);
      await actions.screenshot({ path: `coverage/nassau-turn-press-chip-${theme}-phone.png` });
      await backToScores(form);
      await form.getByRole('button', { name: 'Save & Next Hole', exact: true }).click();
      await expect(page.getByRole('form', { name: 'Group 1 hole 11 entry', exact: true })).toBeVisible();
      // One write per golfer; only the group-first card carries the receipt.
      await expect.poll(() => fixture.counters().writes).toBe(4);
      expect(fixture.savedHole(golferOne ?? '', 10)?.nassau?.[0]?.turnPresses).toHaveLength(1);
      expect(fixture.savedHole(golferTwo ?? '', 10)?.nassau).toBeUndefined();
      await page.getByRole('button', { name: 'Games', exact: true }).click();
      const board = page.getByRole('region', { name: 'Nassau matchboard', exact: true });
      const back = board.getByRole('region', { name: 'Back bets', exact: true });
      await expect(back.getByText('Pressed at the turn by Fictional golfer 2 · $10.00 a side', { exact: true })).toBeVisible();
      await expect(board.getByRole('region', { name: 'Front bets', exact: true }).getByText(/Pressed at the turn/)).toHaveCount(0);
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await board.screenshot({ path: `coverage/nassau-turn-press-results-${theme}-phone.png` });
    } finally { await fixture.close(); }
  });
}
