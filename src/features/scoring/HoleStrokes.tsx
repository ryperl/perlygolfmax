import type { HoleStrokeGame, HoleStrokeSummary } from './hole-strokes';

// More dots than this stop reading at a glance on a phone, so larger counts show as a number.
const maximumStrokeDots = 3;

function strokeWord(count: number): string {
  return count === 1 ? 'stroke' : 'strokes';
}

/** Spoken and hover description of one stroke count on this hole. */
function strokeDescription(strokes: number): string {
  if (strokes < 0) return `Gives ${String(-strokes)} ${strokeWord(-strokes)} on this hole`;
  return `Receives ${String(strokes)} ${strokeWord(strokes)} on this hole`;
}

/** Visible mark: a dot per stroke received, as on a paper card, or "Gives N" for a plus golfer. */
function strokeMark(strokes: number): string {
  if (strokes < 0) return `Gives ${String(-strokes)}`;
  if (strokes > maximumStrokeDots) return `●×${String(strokes)}`;
  return '●'.repeat(strokes);
}

function gameStrokeText(game: HoleStrokeGame): string {
  if (game.strokes === null) return `${game.name} unavailable`;
  if (game.strokes < 0) return `${game.name} gives ${String(-game.strokes)}`;
  return `${game.name} ${String(game.strokes)}`;
}

/** Strokes a golfer receives on the current hole from the round's saved net games. */
export function HoleStrokes({ value }: { readonly value: HoleStrokeSummary | null | undefined }) {
  if (!value) return null;
  if (value.kind === 'same') {
    const description = strokeDescription(value.strokes);
    return <span className="entry-hole-strokes" role="img" aria-label={description} title={description}>
      {strokeMark(value.strokes)}
    </span>;
  }
  return <p className="entry-hole-strokes-games">Strokes this hole: {value.games.map(gameStrokeText).join(' · ')}</p>;
}
