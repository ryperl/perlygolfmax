import type { DotsDeclarationIssue } from '../../domain/dots';

export function coexistenceMessage(issue: DotsDeclarationIssue, label: (kind: DotsDeclarationIssue['kinds'][number]) => string): string {
  const names = issue.kinds.map(label).join(' + ');
  if (issue.code === 'SCORE_QUALIFICATION') return `${names} cannot qualify from this golfer's entered gross score.`;
  if (issue.code === 'HOGAN_MURPHY') return `${names} only go together when Murphy is called for birdie.`;
  return `${names} cannot coexist for the same golfer on this hole.`;
}
