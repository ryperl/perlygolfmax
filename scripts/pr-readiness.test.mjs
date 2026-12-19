import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { changedWhileReading, findBlockers } from './pr-readiness.mjs';

const HEAD = 'abc123';
const COPILOT = 'copilot-pull-request-reviewer[bot]';

function passed(name) {
  return { name, state: 'SUCCESS', bucket: 'pass', workflow: 'CI', event: 'pull_request' };
}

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
    checks: [passed('static'), passed('gate')],
    reviews: [{ login: COPILOT, commit: HEAD }],
    threads: [{ isResolved: true, path: 'src/domain/dots.ts' }],
  };
}

test('a clean, reviewed pull request has no blockers', () => {
  assert.deepEqual(findBlockers(readyPullRequest()), []);
});

test('the CI gate waits for every other job, so a new job cannot be left out', () => {
  const workflow = readFileSync(new URL('../.github/workflows/ci.yml', import.meta.url), 'utf8');
  const jobs = [...workflow.split('\njobs:\n')[1].matchAll(/^ {2}([\w-]+):$/gm)].map((match) => match[1]);
  const needed = workflow.split('\n  gate:\n')[1].match(/needs: \[(.+)\]/)[1].split(', ');
  assert.deepEqual(needed.sort(), jobs.filter((job) => job !== 'gate').sort());
});

test('a pull request without its CI gate is not ready, even when other checks passed', () => {
  const expected = ['The CI gate has not reported for the latest commit.'];
  assert.deepEqual(findBlockers({ ...readyPullRequest(), checks: [] }), expected);
  assert.deepEqual(findBlockers({ ...readyPullRequest(), checks: [passed('static')] }), expected);
});

test('a manual CI run does not stand in for the pull request\'s own run', () => {
  const checks = [{ ...passed('gate'), event: 'workflow_dispatch' }];
  assert.deepEqual(findBlockers({ ...readyPullRequest(), checks }), [
    'The CI gate has not reported for the latest commit.',
  ]);
});

test('a skipped gate blocks, but jobs skipped for a Markdown change do not', () => {
  const skipped = { state: 'SKIPPED', bucket: 'skipping' };
  const markdownOnly = [passed('static'), { ...passed('build'), ...skipped }, passed('gate')];
  assert.deepEqual(findBlockers({ ...readyPullRequest(), checks: markdownOnly }), []);
  const checks = [{ ...passed('gate'), ...skipped }];
  assert.deepEqual(findBlockers({ ...readyPullRequest(), checks }), ['The CI gate was skipped.']);
});

test('a push, new base or closing between reads is noticed', () => {
  const { pr } = readyPullRequest();
  assert.equal(changedWhileReading(pr, { ...pr }), false);
  assert.equal(changedWhileReading(pr, { ...pr, headRefOid: 'def456' }), true);
  assert.equal(changedWhileReading(pr, { ...pr, baseRefName: 'main' }), true);
  assert.equal(changedWhileReading(pr, { ...pr, state: 'MERGED' }), true);
});

test('pending, failed and cancelled checks each block, and an optional skipped one does not', () => {
  const details = readyPullRequest();
  details.checks.push(
    { name: 'waiting', state: 'IN_PROGRESS', bucket: 'pending', workflow: 'Other' },
    { name: 'broken', state: 'FAILURE', bucket: 'fail', workflow: 'Other' },
    { name: 'stopped', state: 'CANCELLED', bucket: 'cancel', workflow: 'Other' },
    { name: 'optional', state: 'SKIPPED', bucket: 'skipping', workflow: 'Other' },
  );
  assert.deepEqual(findBlockers(details), [
    'Check "waiting" is in_progress.',
    'Check "broken" is failure.',
    'Check "stopped" is cancelled.',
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
