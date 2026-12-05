import { useId, useState } from 'react';
import type { TiltSettings } from '../../domain/tilt-settings';
import type { TiltSettingsDraft } from './tilt-settings-draft';
import { draftFromSettings, settingsFromDraft } from './tilt-settings-draft';
import { ordinal } from './tilt-labels';

type Update = (change: Partial<TiltSettingsDraft>) => void;

const maximumPlaces = 10;

function RadioPair<T extends string>({ legend, name, value, options, onChange }: {
  readonly legend: string;
  readonly name: string;
  readonly value: T;
  readonly options: readonly (readonly [T, string])[];
  readonly onChange: (value: T) => void;
}) {
  return <fieldset className="tilt-choice">
    <legend>{legend}</legend>
    {options.map(([option, label]) => <label key={option}>
      <input type="radio" name={name} checked={value === option} onChange={() => { onChange(option); }} /> {label}
    </label>)}
  </fieldset>;
}

function ScoringFields({ draft, update, locked, name }: {
  readonly draft: TiltSettingsDraft;
  readonly update: Update;
  readonly locked: boolean;
  readonly name: string;
}) {
  return <fieldset className="tilt-settings-group" disabled={locked}>
    <legend>Scoring</legend>
    {locked && <p>Scoring rules lock once the first score is saved. Payout can still change.</p>}
    <RadioPair legend="Scoring basis" name={`${name}-basis`} value={draft.scoreBasis}
      options={[['net', 'Net'], ['gross', 'Gross']]} onChange={(scoreBasis) => { update({ scoreBasis }); }} />
    <label className="tilt-field">Handicap allowance (%)
      <input inputMode="numeric" value={draft.allowance} disabled={draft.scoreBasis === 'gross'}
        onChange={(event) => { update({ allowance: event.target.value }); }} />
    </label>
    <RadioPair legend="Negative points (double bogey or worse)" name={`${name}-negative`}
      value={draft.negativePoints ? 'on' : 'off'} options={[['on', 'On: -4'], ['off', 'Off: 0']]}
      onChange={(choice) => { update({ negativePoints: choice === 'on' }); }} />
    <RadioPair legend="Multiplier between rounds" name={`${name}-carry`} value={draft.betweenRounds}
      options={[['carry', 'Carry over'], ['reset', 'Reset each round']]}
      onChange={(betweenRounds) => { update({ betweenRounds }); }} />
    <label className="tilt-field">Maximum multiplier
      <select value={draft.cap} onChange={(event) => { update({ cap: capValue(event.target.value) }); }}>
        <option value="none">No cap</option>
        <option value="3">3x</option>
        <option value="4">4x</option>
        <option value="5">5x</option>
      </select>
    </label>
    <RadioPair legend="Rounds counted" name={`${name}-rounds`} value={draft.roundsMode}
      options={[['all', 'All rounds'], ['best', 'Best rounds']]}
      onChange={(roundsMode) => { update({ roundsMode }); }} />
    {draft.roundsMode === 'best' && <>
      <label className="tilt-field">Number of best rounds
        <input inputMode="numeric" value={draft.bestCount}
          onChange={(event) => { update({ bestCount: event.target.value }); }} />
      </label>
      <RadioPair legend="A missed round" name={`${name}-missed`} value={draft.missedRound}
        options={[['zero', 'Counts as 0 points'], ['excluded', 'Is excluded']]}
        onChange={(missedRound) => { update({ missedRound }); }} />
    </>}
  </fieldset>;
}

function capValue(value: string): TiltSettingsDraft['cap'] {
  if (value === '3' || value === '4' || value === '5') return value;
  return 'none';
}

function resizedPercents(percents: readonly string[], count: number): readonly string[] {
  return Array.from({ length: count }, (_, index) => percents[index] ?? '0');
}

function PayoutFields({ draft, update, name }: {
  readonly draft: TiltSettingsDraft;
  readonly update: Update;
  readonly name: string;
}) {
  return <fieldset className="tilt-settings-group">
    <legend>Payout</legend>
    <label className="tilt-field">Pool ($)
      <input inputMode="decimal" value={draft.pool} onChange={(event) => { update({ pool: event.target.value }); }} />
    </label>
    <label className="tilt-field">Paid places
      <select value={draft.percents.length}
        onChange={(event) => { update({ percents: resizedPercents(draft.percents, Number(event.target.value)) }); }}>
        {Array.from({ length: maximumPlaces }, (_, index) => (
          <option key={index} value={index + 1}>{index + 1}</option>
        ))}
      </select>
    </label>
    <div className="tilt-percents">
      {draft.percents.map((percent, index) => <label className="tilt-field" key={index}>{ordinal(index + 1)} (%)
        <input inputMode="numeric" value={percent} onChange={(event) => {
          update({ percents: draft.percents.map((value, other) => (other === index ? event.target.value : value)) });
        }} />
      </label>)}
    </div>
    <RadioPair legend="Ties" name={`${name}-ties`} value={draft.tieHandling}
      options={[['split', 'Split the tied places’ money'], ['tiebreakers', 'Use tiebreakers']]}
      onChange={(tieHandling) => { update({ tieHandling }); }} />
    {draft.tieHandling === 'tiebreakers' && <p className="tilt-hint">
      In order: most birdies or better across the event, best final-round score, then final-round back nine.
      Golfers still level split the money.</p>}
    <label className="tilt-check"><input type="checkbox" checked={draft.dailyPrizeOn}
      onChange={(event) => { update({ dailyPrizeOn: event.target.checked }); }} />
      Daily prize for the best round</label>
    {draft.dailyPrizeOn && <label className="tilt-field">Daily prize ($)
      <input inputMode="decimal" value={draft.dailyPrize}
        onChange={(event) => { update({ dailyPrize: event.target.value }); }} />
    </label>}
  </fieldset>;
}

/**
 * Organizer settings for Tilt. Valid changes apply at once through `onChange`; an invalid entry stays in the
 * form with an explanation and the last valid settings remain in use.
 */
export function TiltSettingsForm({ settings, roundCount, scoringLocked, onChange }: {
  readonly settings: TiltSettings;
  readonly roundCount: number;
  readonly scoringLocked: boolean;
  readonly onChange: (settings: TiltSettings) => void;
}) {
  const name = useId();
  const [draft, setDraft] = useState(() => draftFromSettings(settings, roundCount));
  const result = settingsFromDraft(draft, roundCount);
  function update(change: Partial<TiltSettingsDraft>) {
    const next = { ...draft, ...change };
    setDraft(next);
    const nextResult = settingsFromDraft(next, roundCount);
    if (nextResult.kind === 'valid') onChange(nextResult.settings);
  }
  return <form className="tilt-settings" aria-label="Tilt settings" onSubmit={(event) => { event.preventDefault(); }}>
    <ScoringFields draft={draft} update={update} locked={scoringLocked} name={name} />
    <PayoutFields draft={draft} update={update} name={name} />
    {result.kind === 'invalid' && <div role="alert" className="tilt-problems">
      <p>Fix these to apply the settings. The last valid settings are still in use.</p>
      <ul>{result.problems.map((problem) => <li key={problem}>{problem}</li>)}</ul>
    </div>}
  </form>;
}
