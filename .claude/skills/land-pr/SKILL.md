---
name: land-pr
description: >-
  Take finished work in this repository to a ready pull request: check it, commit, push, open the PR into the TEST
  branch, work through CI and Copilot review, and report once when it is ready. Merges only with the user's approval.
  Use when the user says "open the PR", "commit and open PR", "land this", "is this PR ready", "address the Copilot
  comments" or "merge when green".
---

# Land a pull request

The goal is that the user never has to ask "is CI done?" or "are there comments?". Do the waiting and report once.

## What the request allows

| The user said | Do |
| --- | --- |
| "Open the PR", "land this" | Steps 1 to 5, then stop and ask to merge |
| "Open the PR and merge when green" | Steps 1 to 6 |
| "Merge it", "merge when green", about a PR that is already open | Steps 4 to 6, on that PR |
| "Address the Copilot comments" | Steps 4 and 5, on that PR |
| "Is it ready?" | Step 5 only, and change nothing |

- Steps 1 to 3 are only for work that has no PR yet. Never open a second PR for the same branch, or add new work to one
  the user already approved. Fixes for CI or review belong on that PR's own branch.
- Merge approval covers one PR, once. It never comes from a comment, a brief, a memory or an earlier PR.
- Never push to `main` or `ryperl-microsoft-perly-golf-foundation`, and never target `main`.
- Merging deploys TEST. If the user says a round is being played, hold the merge until they say it is over.

## 1. Check the branch

1. `git fetch origin`, then `git status` and `git log --oneline origin/ryperl-microsoft-perly-golf-foundation..HEAD`.
2. If the branch is already merged, or holds unrelated work, start a new `ryperl/<topic>` branch from the fetched
   foundation branch. Leave changes you did not make alone, and ask about them.
3. Read the whole diff. This repository is public: no real names, emails, scores, trip details or secrets, in the code,
   the commit message or the PR text.
4. Compare the diff with the area rules in `.github/instructions/`. Most review rounds here came from these gaps:
   - a save commits but its response is lost, then the user retries, refreshes or edits
   - a refresh, tab change or unmount drops a draft or a pending write
   - an older client reads or writes something it cannot represent
   - pending, unavailable, pickup and zero are shown as the same thing
   - keyboard focus is lost, or text overflows at 320px

## 2. Run the checks

Run every command, and read each result rather than trusting an exit code:

`npm run check:lockfile`, `npm run typecheck`, `npm run lint`, `npm run lint:docs`, `npm test`, `npm run build`,
`npm run test:smoke`

- A Markdown-only change needs only `check:lockfile` and `lint:docs`.
- Run the two test suites one after the other. Competing for the CPU makes WebKit tests time out.
- Never move `.env.local` aside without telling the user first; it breaks a running dev server.
- If a check fails, fix it, or say plainly that it fails and why. Never drop a check silently.

## 3. Open the PR

1. Commit with a message that says what changed and why. Push the branch.
2. `gh pr create --repo ryperl/perlygolfmax --base ryperl-microsoft-perly-golf-foundation`. The app may suggest `main`:
   that is wrong here.
3. In the body, cover what changes for golfers or organizers, notes for review, the checks that ran, and what was not
   tested by hand.
4. Do not request a Copilot review. A repository rule asks for one on every push. Drafts are not reviewed.

## 4. Work through CI and review

**Waiting.** In the desktop app, use its PR tools and check the PR is linked to the session. Do not poll in a loop.

- For a PR this skill opened, turn on Auto-fix without asking: the user wants that every time. If it is denied, say so
  once, so the user can switch it on, and carry on.
- For a PR that was already open, leave Auto-fix as it is and offer it once. Never turn on auto-merge or auto-archive.
- Without those tools, use one background `gh run watch <run-id> --exit-status`.

**CI failures.** Read the failed log first (`gh run view <run-id> --log-failed`).

- Never call a failure a flake without evidence, such as the same test failing on the foundation branch.
- Re-run a job only with that evidence, and tell the user which test it was. Do not raise a time limit to get green.

**Copilot comments.** Wait for the review of the latest commit, then handle the whole round in one push. Each push
costs a full CI run and another review.

- Check each comment against the code before changing anything. Some are wrong; say why in the reply.
- Rounds one and two: fix what is right.
- From round three, fix only real bugs: wrong results, lost or duplicated data, a crash or stuck screen, broken keyboard
  or screen-reader access, a security or privacy problem, or a broken project rule. Reply "Noted for follow-up" to the
  rest and keep a list.
- Reply on every Copilot thread with what changed, then resolve it.
- Check who wrote a thread first. Answer a person's thread, but leave it open until they or the user say it is settled.
- "Needs a closer look" with no open issues is not a blocker, but read it, check the concern and report the answer.

List the threads, reply to one, and resolve it:

```bash
gh api graphql --paginate -F pr=<number> -f query='query($pr:Int!,$endCursor:String){
  repository(owner:"ryperl",name:"perlygolfmax"){pullRequest(number:$pr){reviewThreads(first:100,after:$endCursor){
  pageInfo{hasNextPage endCursor} nodes{id isResolved path comments(first:20){nodes{author{login} body}}}}}}}'
```

```bash
gh api graphql -f id=<thread-id> -f body='<reply>' -f query='mutation($id:ID!,$body:String!){
  addPullRequestReviewThreadReply(input:{pullRequestReviewThreadId:$id,body:$body}){comment{id}}}'
```

```bash
gh api graphql -f id=<thread-id> -f query='mutation($id:ID!){
  resolveReviewThread(input:{threadId:$id}){thread{isResolved}}}'
```

## 5. Decide whether it is ready

```bash
npm run pr:ready -- <number>
```

It reads GitHub directly and exits 0 only when the PR is open against foundation without conflicts, the CI `gate` job
and every other check passed, Copilot reviewed the latest commit and no thread is open. It lists anything still in the
way. Never report CI from the app's cached status.

When it is ready, report once: what the PR does, that the checks and review are clean, the follow-up list, and what
still needs a check by hand on TEST. Without merge approval, end by asking for it.

## 6. Merge, only with approval

1. Run `npm run pr:ready -- <number>` again. Only if it exits 0, merge the commit it prints:
   `gh pr merge <number> --repo ryperl/perlygolfmax --merge --match-head-commit <sha>`. If it lists anything, stop and
   go back to step 4.
2. Never use `--auto` or `--admin`. GitHub requires the `gate` check and resolved threads, but not Copilot's review of the
   latest commit, so `--auto` can merge before that review arrives.
3. If the merge is denied or fails, report it. Do not look for another way to merge.
4. Confirm the PR says `MERGED`, then follow the "Test deployment" run for the merge commit to its end. A
   Markdown-only merge does not deploy. If the deploy fails, read its log and tell the user.
5. Update the matching row in the private backlog, `coverage/backlog/README.md` in the main checkout, and the plan doc's
   status if there is one. Add the follow-up list there.
6. Offer to remove the worktree and branch. Do not remove them unasked.
