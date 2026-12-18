import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { changedWhileReading, findBlockers, REQUIRED_JOBS, requiredWorkflows } from './pr-readiness.mjs';

const HEAD = 'abc123';
const COPILOT = 'copilot-pull-request-reviewer[bot]';

function passingChecks(workflow) {
  const passed = { state: 'SUCCESS', bucket: 'pass', event: 'pull_request' };
  return REQUIRED_JOBS[workflow].map((name) => ({ ...passed, name, workflow }));
}

/** Job names as GitHub shows them, read from a workflow file. Matrix jobs become one name per shard. */
function jobsInWorkflow(file) {
  const jobs = readFileSync(new URL(`../.github/workflows/${file}`, import.meta.url), 'utf8').split('\njobs:\n')[1];
  return jobs.split(/^ {2}(?=[\w-]+:$)/m).slice(1).flatMap((job) => {
    const name = job.slice(0, job.indexOf(':'));
    const shardList = job.match(/shard: \[(.+)\]/)?.[1].split(', ');
    return shardList ? shardList.map((shard) => `${name} (${shard}/${shardList.length})`) : [name];
  });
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
    files: ['src/domain/dots.ts'],
    checks: passingChecks('CI'),
    reviews: [{ login: COPILOT, commit: HEAD }],
    threads: [{ isResolved: true, path: 'src/domain/dots.ts' }],
  };
}

test('a clean, reviewed pull request has no blockers', () => {
  assert.deepEqual(findBlockers(readyPullRequest()), []);
});

test('the required jobs match the workflow files', () => {
  assert.deepEqual([...REQUIRED_JOBS.CI].sort(), jobsInWorkflow('ci.yml').sort());
  assert.deepEqual(REQUIRED_JOBS.Docs, jobsInWorkflow('docs.yml'));
});

test('a pull request whose CI never started is not ready', () => {
  const blockers = findBlockers({ ...readyPullRequest(), checks: [] });
  assert.equal(blockers.length, 1);
  assert.match(blockers[0], /^CI has not reported: static, unit \(1\/4\)/);
});

test('one missing shard blocks even when every other job passed', () => {
  const details = readyPullRequest();
  details.checks = details.checks.filter((check) => check.name !== 'smoke (3/4)');
  assert.deepEqual(findBlockers(details), ['CI has not reported: smoke (3/4).']);
});

test('a manual CI run does not stand in for the pull request\'s own run', () => {
  const details = readyPullRequest();
  details.checks = details.checks.map((check) => ({ ...check, event: 'workflow_dispatch' }));
  assert.match(findBlockers(details)[0], /^CI has not reported: static/);
});

test('a skipped required job blocks', () => {
  const details = readyPullRequest();
  details.checks[0] = { ...details.checks[0], state: 'SKIPPED', bucket: 'skipping' };
  assert.deepEqual(findBlockers(details), ['Required check "static" was skipped.']);
});

test('a change to code and Markdown needs both CI and Docs', () => {
  const details = { ...readyPullRequest(), files: ['src/domain/dots.ts', 'README.md'] };
  assert.deepEqual(findBlockers(details), ['Docs has not reported: lint.']);
  details.checks.push(...passingChecks('Docs'));
  assert.deepEqual(findBlockers(details), []);
});

test('the changed files decide which workflows are required', () => {
  assert.deepEqual(requiredWorkflows(['README.md', 'docs/game-rules.md']), ['Docs']);
  assert.deepEqual(requiredWorkflows(['package.json']), ['CI']);
  assert.deepEqual(requiredWorkflows(['.markdownlint.json']), ['CI', 'Docs']);
  assert.deepEqual(requiredWorkflows([]), ['CI']);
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
