import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ChurchieResults } from './ChurchieResults';
import { churchieV3Fixture } from '../../domain/churchie-v3.test-support';
import { strokeGameCards } from '../../domain/stroke-games.test-support';
import { calculateGameResults } from '../../domain/stableford';

describe('Churchie saved receipts and separate settlement', () => {
  it('uses the saved custom game name for results and settlement without changing Churchie rules copy', () => {
    const f = churchieV3Fixture(9, 1, 'tee');
    const game = { ...f.game, name: 'Fictional evening game' };
    const result = calculateGameResults([game], f.snapshot, f.cards)[0];
    render(<ChurchieResults game={game} result={result} />);
    expect(screen.getByRole('heading', { name: 'Fictional evening game · Group 1' })).toBeVisible();
    expect(screen.getByRole('region', { name: 'Fictional evening game · Group 1 results' })).toBeVisible();
    expect(screen.getByRole('region', { name: 'Group 1 Fictional evening game internal settlement' })).toBeVisible();
  });

  it('shows the per-opponent summary only, never a shared pot or experimental copy', () => {
    const f = churchieV3Fixture(9, 1, 'tee');
    const result = f.round().games?.results[0];
    render(<ChurchieResults game={f.game} result={result} />);
    expect(screen.getByRole('region', { name: 'Group 1 Churchie internal settlement' })).toBeVisible();
    expect(screen.queryByText(/Pays into pot/)).toBeNull();
    expect(screen.queryByText(/Experimental/i)).toBeNull();
  });

  it('says pending holes are not ties while scores are missing', () => {
    const f = churchieV3Fixture(9, 1, 'tee');
    const cards = strokeGameCards(f.cards, 1, [{ kind: 'unplayed' }]);
    render(<ChurchieResults game={f.game} result={f.round(cards).games?.results[0]} />);
    expect(screen.getByText(/pending holes are not ties/)).toBeVisible();
  });

  it('asks for the approach order in score entry while it is not saved', () => {
    const f = churchieV3Fixture(9, 1, 'approach');
    const cards = f.cards.map((card) => ({ ...card, holes: card.holes.map((hole) => ({
      ...hole, score: { kind: 'strokes' as const, strokes: 4 } })) }));
    render(<ChurchieResults game={f.game} result={f.round(cards).games?.results[0]} />);
    expect(screen.getByText(/Partner order is not saved/)).toBeVisible();
  });

  it('asks for a refresh when the saved result is missing', () => {
    const f = churchieV3Fixture(9);
    render(<ChurchieResults game={f.game} result={undefined} />);
    expect(screen.getByText('Churchie results unavailable. Refresh saved scores.')).toBeVisible();
  });
});
