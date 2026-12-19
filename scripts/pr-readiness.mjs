// Says whether a pull request is ready to merge, and lists what is in the way. Read-only.
// Usage: npm run pr:ready -- <number>
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const REPOSITORY = 'ryperl/perlygolfmax';
const BASE_BRANCH = 'ryperl-microsoft-perly-golf-foundation';
const COPILOT_LOGIN = 'copilot-pull-request-reviewer[bot]';

/**
 * The jobs that must pass in each workflow, as GitHub names them. The tests compare this list with the workflow files,
 * so adding a job or a shard there fails until it is added here.
 */
export const REQUIRED_JOBS = {
  CI: ['static', ...shards('unit'), 'api-and-scripts', 'build', ...shards('smoke')],
  Docs: ['lint'],
};

function shards(job) {
  return [1, 2, 3, 4].map((shard) => `${job} (${shard}/4)`);
}

const THREADS_QUERY = `query($owner: String!, $name: String!, $pr: Int!, $endCursor: String) {
  repository(owner: $owner, name: $name) {
    pullRequest(number: $pr) {
      reviewThreads(first: 100, after: $endCursor) {
        pageInfo { hasNextPage endCursor }
        nodes { isResolved path }
      }
    }
  }
}`;

/** The workflows that run for these files, following the path filters in ci.yml and docs.yml. */
export function requiredWorkflows(files) {
  const isMarkdown = (file) => file.endsWith('.md');
  const workflows = [];
  // An empty list would mean the files could not be read, so ask for the full CI.
  if (files.length === 0 || files.some((file) => !isMarkdown(file))) workflows.push('CI');
  if (files.some((file) => isMarkdown(file) || file === '.markdownlint.json')) workflows.push('Docs');
  return workflows;
}

function pullRequestBlockers(pr) {
  // GitHub stops working out conflicts once a pull request closes, so nothing else here would be meaningful.
  if (pr.state !== 'OPEN') return [`The pull request is ${pr.state.toLowerCase()}, not open.`];
  const blockers = [];
  if (pr.isDraft) blockers.push('It is a draft, which Copilot does not review.');
  if (pr.baseRefName !== BASE_BRANCH) blockers.push(`It targets ${pr.baseRefName}, not ${BASE_BRANCH}.`);
  if (pr.mergeable === 'CONFLICTING') blockers.push('It has merge conflicts.');
  if (pr.mergeable === 'UNKNOWN') blockers.push('GitHub is still working out whether it merges cleanly. Try again.');
  return blockers;
}

/**
 * Required jobs must pass: one that was skipped or never reported has checked nothing. Only the pull request's own runs
 * count, because a manual run of the same commit tests the branch alone, not the branch merged into TEST.
 */
function requiredJobBlockers(checks, workflow) {
  const ownChecks = checks.filter((check) => check.workflow === workflow && check.event === 'pull_request');
  const blockers = [];
  const missing = [];
  for (const job of REQUIRED_JOBS[workflow]) {
    const check = ownChecks.find((candidate) => candidate.name === job);
    if (!check) missing.push(job);
    else if (check.bucket === 'skipping') blockers.push(`Required check "${job}" was skipped.`);
  }
  if (missing.length > 0) blockers.push(`${workflow} has not reported: ${missing.join(', ')}.`);
  return blockers;
}

function checkBlockers(checks, files) {
  const blockers = requiredWorkflows(files).flatMap((workflow) => requiredJobBlockers(checks, workflow));
  for (const check of checks) {
    if (check.bucket === 'pass' || check.bucket === 'skipping') continue;
    blockers.push(`Check "${check.name}" is ${check.state.toLowerCase()}.`);
  }
  return blockers;
}

function reviewBlockers(reviews, threads, headCommit) {
  const blockers = [];
  const reviewedHead = reviews.some((review) => review.login === COPILOT_LOGIN && review.commit === headCommit);
  if (!reviewedHead) blockers.push('Copilot has not reviewed the latest commit yet.');
  for (const thread of threads) {
    if (!thread.isResolved) blockers.push(`Open review thread on ${thread.path}.`);
  }
  return blockers;
}

/** A push or edit between reads could pair one commit's checks with another commit's review. */
export function changedWhileReading(before, after) {
  return ['headRefOid', 'baseRefName', 'state', 'isDraft'].some((field) => before[field] !== after[field]);
}

/** Everything that stops a merge. An empty list means the pull request is ready. */
export function findBlockers({ pr, files, checks, reviews, threads }) {
  return [
    ...pullRequestBlockers(pr),
    ...checkBlockers(checks, files),
    ...reviewBlockers(reviews, threads, pr.headRefOid),
  ];
}

function gh(args) {
  return execFileSync('gh', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
}

function readJsonLines(text) {
  return text.split('\n').filter(Boolean).map((line) => JSON.parse(line));
}

/** `gh pr checks` exits non-zero for failed (1) and pending (8) checks, but still prints them. */
function readChecks(number) {
  const args = ['pr', 'checks', number, '--repo', REPOSITORY, '--json', 'name,state,bucket,workflow,event'];
  try {
    return JSON.parse(gh(args));
  } catch (error) {
    if (error.stdout) return JSON.parse(error.stdout);
    if (String(error.stderr).includes('no checks reported')) return [];
    throw error;
  }
}

function readPullRequest(number) {
  const fields = 'state,isDraft,baseRefName,mergeable,headRefOid,title';
  return JSON.parse(gh(['pr', 'view', number, '--repo', REPOSITORY, '--json', fields]));
}

function readDetails(number) {
  const [owner, name] = REPOSITORY.split('/');
  const pulls = `repos/${REPOSITORY}/pulls/${number}`;
  return {
    files: readJsonLines(gh(['api', '--paginate', `${pulls}/files?per_page=100`, '--jq', '.[].filename | tojson'])),
    checks: readChecks(number),
    reviews: readJsonLines(gh([
      'api', '--paginate', `${pulls}/reviews?per_page=100`,
      '--jq', '.[] | {login: .user.login, commit: .commit_id} | tojson',
    ])),
    threads: readJsonLines(gh([
      'api', 'graphql', '--paginate', '-f', `query=${THREADS_QUERY}`,
      '-f', `owner=${owner}`, '-f', `name=${name}`, '-F', `pr=${number}`,
      '--jq', '.data.repository.pullRequest.reviewThreads.nodes[] | tojson',
    ])),
  };
}

function main() {
  const number = process.argv[2];
  if (!/^[1-9]\d*$/.test(number ?? '')) {
    console.error('Usage: npm run pr:ready -- <pull request number>');
    process.exitCode = 2;
    return;
  }
  const before = readPullRequest(number);
  const details = readDetails(number);
  const pr = readPullRequest(number);
  console.log(`#${number} ${pr.title}`);
  if (changedWhileReading(before, pr)) {
    console.log('Not ready:\n- It changed while it was being read. Run this again.');
    process.exitCode = 1;
    return;
  }
  const blockers = findBlockers({ pr, ...details });
  if (blockers.length === 0) {
    // Only a ready pull request gets its commit printed, because the merge command takes it from here.
    console.log(`Ready to merge, with the user's approval. Commit: ${pr.headRefOid}`);
    return;
  }
  console.log('Not ready:');
  for (const blocker of blockers) console.log(`- ${blocker}`);
  process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
