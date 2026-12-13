import type { ReactNode } from 'react';
import { useId } from 'react';

interface GameQuestionCardProps {
  /** Position among the cards shown, so the numbers stay 1, 2, 3 when a game has no stake card. */
  readonly number: number;
  readonly title: string;
  readonly children: ReactNode;
}

/**
 * One of the numbered questions at the top of a game's setup form: who plays, the stake, and net or
 * gross. The number is decoration; the region is named by its title alone.
 */
export function GameQuestionCard({ number, title, children }: GameQuestionCardProps) {
  const headingId = useId();
  return (
    <section className="game-question" aria-labelledby={headingId}>
      <h3 className="game-question-title">
        <span className="game-question-number" aria-hidden="true">{number}</span>
        <span id={headingId}>{title}</span>
      </h3>
      {children}
    </section>
  );
}
