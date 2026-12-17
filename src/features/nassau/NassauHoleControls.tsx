import type { PressMatchGameDefinition, NassauHoleRecord, NassauOutcome, NassauResults } from '../../domain/nassau';
import type { Scorecard } from '../../domain/scoring';
import { matchSideName } from './match-side-name';
import { blockingStalePressCount } from './earlier-sides-review';
import { NassauTurnPressChoice } from './NassauTurnPressChoice';

export function NassauHoleControls({
  game, result, players = [], holeNumber, etag, saved, draft, disabled, turnPressSupported = false, onChange,
}: {
  readonly game: PressMatchGameDefinition;
  readonly result: NassauResults | undefined;
  readonly players?: readonly Pick<Scorecard, 'playerId' | 'displayName'>[];
  readonly holeNumber: number;
  readonly etag: string;
  readonly saved: NassauHoleRecord | undefined;
  readonly draft: NassauHoleRecord | undefined;
  readonly disabled: boolean;
  /** The API advertises the Nassau turn press (`nassauTurnPress`). */
  readonly turnPressSupported?: boolean;
  readonly onChange: (record: NassauHoleRecord) => void;
}) {
  const record: NassauHoleRecord = { ...(draft ?? { number: holeNumber, gameId: game.id, outcomes: [], presses: [] }), gameEtag: etag };
  const options = result?.pressOptions.filter((option) => option.startHole === holeNumber) ?? [];
  return <fieldset disabled={disabled}><legend>{game.name} · Match actions</legend>
    {!result && <p>Saved match results unavailable. Refresh before declaring a press.</p>}
    {result && game.kind === 'nassau' && <NassauTurnPressChoice game={game} result={result} players={players}
      holeNumber={holeNumber} record={record} saved={saved} supported={turnPressSupported} onChange={onChange} />}
    {result?.matches.map((match) => {
      const current = record.outcomes.find((entry) => entry.matchId === match.id)
        ?? saved?.outcomes.find((entry) => entry.matchId === match.id);
      const a = matchSideName(match.sideA, players), b = matchSideName(match.sideB, players);
      const outcome = current?.outcome ?? 'scores';
      const decision = outcome === 'side-a' ? `Conceded to ${a}` : outcome === 'side-b' ? `Conceded to ${b}` : 'Halved';
      const change = (outcome: NassauOutcome) => {
          const edit: { readonly matchId: string; readonly outcome: NassauOutcome } = { matchId: match.id, outcome };
          onChange({ ...record, outcomes: [...record.outcomes.filter((entry) => entry.matchId !== match.id), edit] });
      };
      return <details key={`${match.id}:${String(holeNumber)}`} className="match-hole-actions">
        <summary>{a} vs {b} · Hole {holeNumber}{outcome !== 'scores'
          ? ` · ${decision} · ${draft?.outcomes.some((entry) => entry.matchId === match.id) ? 'Not saved' : 'Saved'}`
          : ' · Concede / halve'}</summary>
        <p>Normally calculated from saved strokes. Only change for an agreed concession or halve; saves with the hole.</p>
        <div className="match-decision-actions" role="group" aria-label={`${a} vs ${b} hole ${String(holeNumber)} decision`}>
          <button type="button" aria-pressed={outcome === 'side-a'} onClick={() => { change('side-a'); }}>Concede to {a}</button>
          <button type="button" aria-pressed={outcome === 'side-b'} onClick={() => { change('side-b'); }}>Concede to {b}</button>
          <button type="button" aria-pressed={outcome === 'halved'} onClick={() => { change('halved'); }}>Halve hole</button>
          {outcome !== 'scores' && <button type="button" onClick={() => { change('scores'); }}>Use saved strokes</button>}
        </div>
      </details>;
    })}
    {options.length > 0 && <p>Press eligibility uses acknowledged saved holes, never score drafts.</p>}
    {options.map((option) => {
      const match = result?.matches.find((entry) => entry.id === option.matchId);
      const parent = match?.bets.find((bet) => bet.id === option.parentBetId);
      const staged = record.presses.some((press) => press.parentBetId === option.parentBetId);
      const alreadySaved = saved?.presses.some((press) => press.parentBetId === option.parentBetId) === true;
      const a = match ? matchSideName(match.sideA, players) : 'Match unavailable';
      const b = match ? matchSideName(match.sideB, players) : 'Match unavailable';
      return <div key={option.parentBetId}>
        <span>{a} vs {b} · {game.kind === 'match-play' ? 'Match' : parent?.segment ?? 'Match'} ·
          {' '}{option.pressingSide === 'a' ? a : b} press · Starts hole {option.startHole}
          {parent && `, ends hole ${String(parent.endHole)}`}</span>
        <button type="button" disabled={alreadySaved || staged} onClick={() => {
          onChange({ ...record, presses: [...record.presses, { ...option, id: crypto.randomUUID() }] });
        }}>{alreadySaved ? 'Press saved · read-only' : staged ? 'Press staged' : 'Stage manual press'}</button>
        {staged && <button type="button" onClick={() => { onChange({ ...record,
          presses: record.presses.filter((press) => press.parentBetId !== option.parentBetId) }); }}>Remove staged press</button>}
      </div>;
    })}
    {(saved?.presses.length ?? 0) > 0 && <p>{saved?.presses.length} saved press declaration(s) on this hole · Read-only</p>}
    {result && blockingStalePressCount(result) > 0
      && <p role="status">Saved stale presses require review in Games; they cannot be edited here.</p>}
    {record.presses.filter((press) => !options.some((option) => option.parentBetId === press.parentBetId && option.proof === press.proof)).map((press, index) =>
      <div key={press.id}><p role="status">Staged press {index + 1} is no longer eligible. Discard or refresh and review before retrying.</p>
        <button type="button" onClick={() => { onChange({ ...record, presses: record.presses.filter((entry) => entry.id !== press.id) }); }}>
          Remove stale staged press
        </button></div>)}
  </fieldset>;
}
