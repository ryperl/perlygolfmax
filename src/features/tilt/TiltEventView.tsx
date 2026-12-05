import { useMemo, useState } from 'react';
import type { TiltSettings } from '../../domain/tilt-settings';
import { defaultTiltSettings } from '../../domain/tilt-settings';
import type { TiltEventInput } from '../../domain/tilt-standings';
import { calculateTiltStandings, tiltRoundLeaderboard, tiltScoringStarted } from '../../domain/tilt-standings';
import { calculateTiltDailyPrize, calculateTiltPayout } from '../../domain/tilt-payout';
import { TiltSettingsForm } from './TiltSettingsForm';
import { TiltEventLeaderboard, TiltRoundLeaderboard } from './TiltLeaderboard';
import { TiltScorecard } from './TiltScorecard';
import { TiltPayoutSummary } from './TiltPayoutSummary';
import './tilt.css';

/** The latest round with a saved score, so the page opens where play is happening. */
function latestPlayedRoundId(event: TiltEventInput): string | undefined {
  const played = event.rounds.filter((round) => round.players.some((player) =>
    player.holes.some((hole) => hole.score.kind !== 'unplayed')));
  return (played.at(-1) ?? event.rounds[0])?.roundId;
}

/**
 * Tilt for one event: organizer settings, event and round leaderboards, a scorecard and the payout. Settings
 * changes recalculate immediately; this view does not save them.
 */
export function TiltEventView({ event, initialSettings, exploreSettings = false }: {
  readonly event: TiltEventInput;
  readonly initialSettings?: TiltSettings;
  /** Demo only: keep scoring rules editable after scores exist, so every setting can be tried. */
  readonly exploreSettings?: boolean;
}) {
  const [settings, setSettings] = useState(() => initialSettings ?? defaultTiltSettings(event.rounds.length));
  const [roundId, setRoundId] = useState(() => latestPlayedRoundId(event));
  const standings = useMemo(() => calculateTiltStandings(settings, event), [settings, event]);
  const payout = calculateTiltPayout(settings, standings);
  const round = event.rounds.find((candidate) => candidate.roundId === roundId);
  const rows = round ? tiltRoundLeaderboard(standings, round.roundId) : [];
  const dailyPrize = calculateTiltDailyPrize(settings, rows);
  return <div className="tilt-event">
    <section aria-labelledby="tilt-leaderboard-title">
      <h2 id="tilt-leaderboard-title">Tilt leaderboard</h2>
      <TiltEventLeaderboard standings={standings} payout={payout} />
      <TiltPayoutSummary title="Payout" payout={payout} />
    </section>
    {round && <section aria-labelledby="tilt-round-title">
      <h2 id="tilt-round-title">{round.name}</h2>
      <label className="tilt-field">Round
        <select value={round.roundId} onChange={(change) => { setRoundId(change.target.value); }}>
          {event.rounds.map((option) => <option key={option.roundId} value={option.roundId}>{option.name}</option>)}
        </select>
      </label>
      <TiltScorecard roundName={round.name} rows={rows} />
      <TiltRoundLeaderboard roundName={round.name} rows={rows} />
      {dailyPrize && <TiltPayoutSummary title="Daily prize" payout={dailyPrize} />}
    </section>}
    <details className="tilt-settings-panel">
      <summary>Organizer settings</summary>
      {exploreSettings && <p className="tilt-hint">Demo: scoring rules stay editable so you can try them. In a real
        event they lock when the first score is saved.</p>}
      <TiltSettingsForm settings={settings} roundCount={event.rounds.length}
        scoringLocked={!exploreSettings && tiltScoringStarted(event)} onChange={setSettings} />
    </details>
  </div>;
}
