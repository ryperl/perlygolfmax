import assert from 'node:assert/strict';
import test from 'node:test';
import { findBlockers, requiredWorkflow } from './pr-readiness.mjs';

const HEAD = 'abc123';
const COPILOT = 'copilot-pull-request-reviewer[bot]';

/** A pull request with nothing in the way; each test breaks one thing. */
function readyPullRequest() {
  return {
    pr: {
      state: 'OPEN',
      isDraft: false,
      baseRefName: 'ryperl-microsoft-perly-golf-foundation',
      mergeable: 'MERGEABLE',
      headRefOid: HEAD,
    },
    files: ['src/domain/dots.ts'],
    checks: [{ name: 'static', state: 'SUCCESS', bucket: 'pass', workflow: 'CI' }],
    reviews: [{ login: COPILOT, commit: HEAD }],
    threads: [{ isResolved: true, path: 'src/domain/dots.ts' }],
  };
}

test('a clean, reviewed pull request has no blockers', () => {
  assert.deepEqual(findBlockers(readyPullRequest()), []);
});

test('a pull request whose CI never started is not ready', () => {
  const details = { ...readyPullRequest(), checks: [] };
  assert.deepEqual(findBlockers(details), ['No CI checks have been reported for the latest commit.']);
});

test('a Docs pass does not stand in for CI on a code change', () => {
  const docsOnly = [{ name: 'lint', state: 'SUCCESS', bucket: 'pass', workflow: 'Docs' }];
  assert.match(findBlockers({ ...readyPullRequest(), checks: docsOnly })[0], /No CI checks/);
});

test('a Markdown-only change needs Docs instead of CI', () => {
  assert.equal(requiredWorkflow(['README.md', 'docs/game-rules.md']), 'Docs');
  assert.equal(requiredWorkflow(['README.md', 'package.json']), 'CI');
  assert.equal(requiredWorkflow([]), 'CI');
});

test('pending, failed and cancelled checks each block, and skipped ones do not', () => {
  const details = readyPullRequest();
  details.checks.push(
    { name: 'build', state: 'IN_PROGRESS', bucket: 'pending', workflow: 'CI' },
    { name: 'smoke', state: 'FAILURE', bucket: 'fail', workflow: 'CI' },
    { name: 'unit', state: 'CANCELLED', bucket: 'cancel', workflow: 'CI' },
    { name: 'optional', state: 'SKIPPED', bucket: 'skipping', workflow: 'CI' },
  );
  assert.deepEqual(findBlockers(details), [
    'Check "build" is in_progress.',
    'Check "smoke" is failure.',
    'Check "unit" is cancelled.',
  ]);
});

test('a Copilot review of an older commit does not count', () => {
  const details = { ...readyPullRequest(), reviews: [{ login: COPILOT, commit: 'older' }] };
  assert.deepEqual(findBlockers(details), ['Copilot has not reviewed the latest commit yet.']);
});

test('another reviewer does not stand in for Copilot', () => {
  const details = { ...readyPullRequest(), reviews: [{ login: 'someone', commit: HEAD }] };
  assert.equal(findBlockers(details).length, 1);
});

test('an open thread blocks and names its file', () => {
  const details = { ...readyPullRequest(), threads: [{ isResolved: false, path: 'src/app/App.tsx' }] };
  assert.deepEqual(findBlockers(details), ['Open review thread on src/app/App.tsx.']);
});

test('drafts, conflicts and the wrong base each block', () => {
  const details = readyPullRequest();
  details.pr = { ...details.pr, isDraft: true, baseRefName: 'main', mergeable: 'CONFLICTING' };
  assert.equal(findBlockers(details).length, 3);
});

test('a merged pull request says only that, not that its conflicts are undecided', () => {
  const details = readyPullRequest();
  details.pr = { ...details.pr, state: 'MERGED', mergeable: 'UNKNOWN' };
  assert.deepEqual(findBlockers(details), ['The pull request is merged, not open.']);
});

test('an undecided merge state is not treated as clean', () => {
  const details = readyPullRequest();
  details.pr.mergeable = 'UNKNOWN';
  assert.match(findBlockers(details)[0], /still working out/);
});
