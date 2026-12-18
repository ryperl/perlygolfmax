// Says whether a pull request is ready to merge, and lists what is in the way. Read-only.
// Usage: npm run pr:ready -- <number>
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const REPOSITORY = 'ryperl/perlygolfmax';
const BASE_BRANCH = 'ryperl-microsoft-perly-golf-foundation';
const COPILOT_LOGIN = 'copilot-pull-request-reviewer[bot]';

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

/** The workflow that must have run: Markdown-only changes get Docs, and everything else gets the full CI. */
export function requiredWorkflow(files) {
  const markdownOnly = files.length > 0 && files.every((file) => file.endsWith('.md'));
  return markdownOnly ? 'Docs' : 'CI';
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

function checkBlockers(checks, files) {
  const blockers = [];
  const workflow = requiredWorkflow(files);
  // Without this, a pull request whose CI never started would look as clean as one that passed.
  if (!checks.some((check) => check.workflow === workflow)) {
    blockers.push(`No ${workflow} checks have been reported for the latest commit.`);
  }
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
  const args = ['pr', 'checks', number, '--repo', REPOSITORY, '--json', 'name,state,bucket,workflow'];
  try {
    return JSON.parse(gh(args));
  } catch (error) {
    if (error.stdout) return JSON.parse(error.stdout);
    if (String(error.stderr).includes('no checks reported')) return [];
    throw error;
  }
}

function readPullRequest(number) {
  const [owner, name] = REPOSITORY.split('/');
  const fields = 'state,isDraft,baseRefName,mergeable,headRefOid,title';
  const pulls = `repos/${REPOSITORY}/pulls/${number}`;
  return {
    pr: JSON.parse(gh(['pr', 'view', number, '--repo', REPOSITORY, '--json', fields])),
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
  const details = readPullRequest(number);
  const blockers = findBlockers(details);
  console.log(`#${number} ${details.pr.title}`);
  console.log(`Latest commit: ${details.pr.headRefOid}`);
  if (blockers.length === 0) {
    console.log('Ready to merge, with the user\'s approval.');
    return;
  }
  console.log('Not ready:');
  for (const blocker of blockers) console.log(`- ${blocker}`);
  process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
