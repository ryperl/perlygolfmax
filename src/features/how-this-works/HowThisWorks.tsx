import type { ReactNode } from 'react';
import './how-this-works.css';

export interface HowThisWorksProps {
  /** The one line golfers always see, such as their group or what a tab is for. */
  readonly summary?: ReactNode;
  /** The rules or background, shown only when the golfer opens "How this works". */
  readonly children: ReactNode;
  readonly className?: string | undefined;
}

/**
 * A one-line summary with the routine explanation folded away. Golfer screens keep essential state and errors in
 * view; rules text a golfer reads once goes here so the scoring controls stay near the top.
 */
export function HowThisWorks({ summary, children, className }: HowThisWorksProps) {
  const classes = className ? `how-this-works ${className}` : 'how-this-works';
  return <div className={classes}>
    {summary !== undefined && <p className="how-this-works-summary">{summary}</p>}
    <details>
      <summary>How this works</summary>
      <div className="how-this-works-body">{children}</div>
    </details>
  </div>;
}
