import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { SlowTestsReporter } from './src/test/slow-tests-reporter';

const packageInfo: unknown = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));
if (packageInfo === null || typeof packageInfo !== 'object' || !('version' in packageInfo)
  || typeof packageInfo.version !== 'string' || !/^\d+\.\d+\.\d+$/.test(packageInfo.version)) {
  throw new Error('Invalid application version metadata.');
}
const gitOptions = { cwd: new URL('.', import.meta.url), encoding: 'utf8' as const };
const sha = execFileSync('git', ['rev-parse', 'HEAD'], gitOptions).trim();
if (!/^[a-f0-9]{40}$/.test(sha)) throw new Error('Invalid application build identity.');
const modified = execFileSync('git', ['status', '--porcelain', '--untracked-files=normal'], gitOptions).trim() !== '';

export default defineConfig({
  plugins: [react()],
  define: {
    __PGM_BUILD__: JSON.stringify({ version: packageInfo.version, sha, builtAt: new Date().toISOString(), modified }),
  },
  test: {
    setupFiles: './src/test/setup.ts',
    clearMocks: true,
    reporters: ['default', new SlowTestsReporter()],
    // Creating a jsdom window per file is the largest fixed cost in the suite, so only component tests pay it.
    // A `.test.ts` file that needs browser APIs opts in with a `// @vitest-environment jsdom` first line.
    projects: [
      { extends: true, test: { name: 'logic', environment: 'node', include: ['src/**/*.test.ts'] } },
      { extends: true, test: { name: 'ui', environment: 'jsdom', include: ['src/**/*.test.tsx'] } },
    ],
  },
});
