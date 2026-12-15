import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './tests/smoke',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  // CI runs each shard in a container on a shared runner, where WebKit renders in software and a save can take
  // several seconds to show. Assertions still pass the moment they are true; this only stops a slow runner from
  // failing a check that a fast machine passes. No retries: a flaky test should fail and be fixed, not hidden.
  expect: { timeout: process.env.CI ? 10_000 : 5_000 },
  reporter: 'list',
  use: {
    baseURL: 'http://127.0.0.1:4173',
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'desktop-chromium', use: { ...devices['Desktop Chrome'] } },
    { name: 'mobile-chromium', use: { ...devices['Pixel 7'] } },
    { name: 'iphone-16-pro-webkit', testMatch: ['**/app-recovery.spec.ts', '**/build-version.spec.ts', '**/game-handicaps.spec.ts', '**/handicap-update.spec.ts', '**/score-resume.spec.ts', '**/public-app-visit.spec.ts', '**/public-scoring-styles.spec.ts', '**/stroke-games.spec.ts', '**/stroke-dots.spec.ts', '**/round-differential.spec.ts', '**/churchie-v3.spec.ts', '**/kp.spec.ts', '**/event-skins.spec.ts', '**/public-purse.spec.ts', '**/public-leaderboard.spec.ts', '**/corrections.spec.ts', '**/round-theme.spec.ts', '**/saved-event-layout.spec.ts', '**/organizer-layout.spec.ts', '**/catalog-workspace.spec.ts', '**/quick-round.spec.ts', '**/resume-card.spec.ts', '**/match-games.spec.ts', '**/dots.spec.ts', '**/nines.spec.ts', '**/nines-linked-dots.spec.ts', '**/sixes.spec.ts'],
      use: { browserName: 'webkit', viewport: { width: 402, height: 874 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true } },
  ],
  webServer: {
    command: 'node node_modules/vite/bin/vite.js preview --host 127.0.0.1 --port 4173 --strictPort',
    url: 'http://127.0.0.1:4173',
    reuseExistingServer: false,
  },
});
