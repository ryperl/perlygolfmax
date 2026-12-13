import { useId, useState } from 'react';
import { dotsSpecialCatalog } from '../../domain/dots';
import type { DotsGameDefinition, DotsSpecialKind, DotsSpecialSelection } from '../../domain/dots';
import type { DotPresetStore } from '../../client/dot-presets';
import { DotPresetControls } from './DotPresetControls';
import type { AccountSpecialsPresets } from './account-presets';
import type { PresetFitRules } from './dot-preset-options';
import {
  defaultSpecialUnits, dotSpecialLabel, dotSpecialModeCompatible, fitDotsCommon, legacyDotsSpecialKinds,
} from './dot-preset-options';
import { SpecialChip } from './SpecialChip';
import { SpecialValueSheet } from './SpecialValueSheet';
import { specialGroups } from './special-groups';
import './dots-settings.css';

export interface DotSpecialsSettingsProps {
  readonly specials: readonly DotsSpecialSelection[];
  readonly mode: DotsGameDefinition['mode'];
  readonly onChange: (specials: readonly DotsSpecialSelection[]) => void;
  readonly supportedKinds?: readonly DotsSpecialKind[];
  readonly context?: 'dots' | 'churchie';
  readonly presetStore?: DotPresetStore;
  /** The signed-in organizer's specials templates; absent for visitors. */
  readonly accountPresets?: AccountSpecialsPresets | undefined;
  readonly manualSweep?: boolean;
  /** The game's High/Low already adds an automatic Sweep, so presets and Select all leave Sweep out. */
  readonly highLowSweep?: boolean;
}

type CatalogSpecial = (typeof dotsSpecialCatalog)[number];

/** The special whose value sheet is open, and the number button to return focus to. */
interface OpenSheet {
  readonly kind: DotsSpecialKind;
  readonly opener: HTMLButtonElement;
}

// Churchie calls Dime "Sticky", but Super Dime keeps its own name, so only a standalone Dime is aliased.
const standaloneDime = /(?<!Super )\bDime\b/gu;

/** A Dots catalog description as Churchie players read it, with Dime called Sticky. */
function churchieDescription(description: string): string {
  return description.replace(standaloneDime, 'Sticky');
}

const manualSweepDescription =
  'Scorer-declared Sweep. Shared with current teammates; independent of automatic category and High/Low sweeps.';

function catalogEntry(kind: DotsSpecialKind): CatalogSpecial | undefined {
  return dotsSpecialCatalog.find((special) => special.kind === kind);
}

/** Why the game cannot use a special now, and what happens to a saved selection of it. */
function unavailableReason(label: string, kind: DotsSpecialKind, unsupported: boolean, selected: boolean): string {
  let reason = 'Assassin requires partnered 2-v-2 play, not individual mode.';
  if (unsupported) reason = `${label} requires advertised API support.`;
  else if (kind === 'sweep') reason = 'Sweep requires a linked game with actual High and Low results.';
  if (!selected) return reason;
  if (unsupported) {
    return `${reason} This saved selection is retained for review and is temporarily unavailable in this app version.`;
  }
  return `${reason} This saved selection is retained for review; change mode before saving.`;
}

/**
 * Enabled specials and their whole-dot units: a three-column grid of chips grouped by how each special is earned.
 * Tapping a name switches it on or off; tapping its number opens the value sheet.
 */
export function DotSpecialsSettings({ specials, mode, onChange, supportedKinds = legacyDotsSpecialKinds,
  context = 'dots', presetStore, accountPresets, manualSweep = false, highLowSweep = false }: DotSpecialsSettingsProps) {
  const [sheet, setSheet] = useState<OpenSheet | null>(null);
  const id = useId();
  const rules: PresetFitRules = { mode, supportedKinds, manualSweep, highLowSweep };
  const nothingToAdd = fitDotsCommon(specials, rules, context).specials.length === specials.length;
  const manualSweepShown = context === 'dots' && manualSweep;

  function labelOf(kind: DotsSpecialKind): string {
    if (manualSweepShown && kind === 'sweep') return 'Manual Sweep';
    return dotSpecialLabel(kind, context);
  }
  function descriptionOf(special: CatalogSpecial): string {
    if (manualSweepShown && special.kind === 'sweep') return manualSweepDescription;
    if (context === 'churchie') return churchieDescription(special.description);
    return special.description;
  }
  function unsupported(kind: DotsSpecialKind): boolean {
    return !supportedKinds.includes(kind);
  }
  function unavailable(kind: DotsSpecialKind): boolean {
    return unsupported(kind) || !dotSpecialModeCompatible(kind, mode, manualSweep);
  }
  function selectionOf(kind: DotsSpecialKind): DotsSpecialSelection | undefined {
    return specials.find((entry) => entry.kind === kind);
  }
  function unitsOf(kind: DotsSpecialKind): number {
    return selectionOf(kind)?.units ?? defaultSpecialUnits(kind, context);
  }
  function toggle(kind: DotsSpecialKind, on: boolean) {
    if (on) onChange([...specials, { kind, units: defaultSpecialUnits(kind, context) }]);
    else onChange(specials.filter((entry) => entry.kind !== kind));
  }
  /** Sets a special's units, switching it on when it was off. */
  function setUnits(kind: DotsSpecialKind, units: number) {
    if (selectionOf(kind) === undefined) onChange([...specials, { kind, units }]);
    else onChange(specials.map((entry) => entry.kind === kind ? { ...entry, units } : entry));
  }

  const reasonId = (kind: DotsSpecialKind) => `${id}-reason-${kind}`;
  const unavailableKinds = dotsSpecialCatalog.map((special) => special.kind).filter(unavailable);

  return <fieldset className="dots-specials" aria-label="Enabled specials and whole-dot units">
    <legend>Specials</legend>
    {context === 'dots' && selectionOf('long-drive') && selectionOf('blue-plate') && <p>
      Category sweep: the same golfer winning Long Drive and Blue Plate on a hole earns 1 extra dot,
      shared with current teammates. Carries do not increase this bonus. Separate from linked High/Low Sweep.
    </p>}
    <DotPresetControls specials={specials} mode={mode} supportedKinds={supportedKinds} context={context}
      manualSweep={manualSweep} highLowSweep={highLowSweep} onChange={onChange} store={presetStore}
      account={accountPresets} />
    <div className="dots-specials-toolbar">
      <small>{specials.length} selected · Tap a name for on or off, its number to change dots.</small>
      <button type="button" disabled={nothingToAdd} onClick={() => {
        onChange(fitDotsCommon(specials, rules, context).specials);
      }}>Select all</button>
    </div>
    {specialGroups(manualSweep).map((group) => <div key={group.id} className="dots-special-group" role="group"
      aria-labelledby={`${id}-${group.id}`}>
      <p id={`${id}-${group.id}`} className="dots-special-group-heading">{group.heading}</p>
      <div className="dots-specials-grid">{group.kinds.map((kind) => {
        const special = catalogEntry(kind);
        if (special === undefined) return null;
        const blocked = unavailable(kind);
        return <SpecialChip key={kind} label={labelOf(kind)} on={selectionOf(kind) !== undefined}
          automatic={special.automatic && !(manualSweepShown && kind === 'sweep')} units={unitsOf(kind)}
          unavailable={blocked} reasonId={blocked ? reasonId(kind) : undefined}
          onToggle={(on) => { toggle(kind, on); }}
          onOpenValue={(opener) => { setSheet({ kind, opener }); }} />;
      })}</div>
    </div>)}
    {unavailableKinds.length > 0 && <ul className="dots-special-reasons">{unavailableKinds.map((kind) =>
      <li key={kind} id={reasonId(kind)}>
        {unavailableReason(labelOf(kind), kind, unsupported(kind), selectionOf(kind) !== undefined)}
      </li>)}</ul>}
    <details className="dots-special-meanings">
      <summary>What each special means</summary>
      <dl>{dotsSpecialCatalog.map((special) => <div key={special.kind}>
        <dt>{labelOf(special.kind)}</dt>
        <dd>{descriptionOf(special)}</dd>
      </div>)}</dl>
    </details>
    {sheet !== null && <SpecialValueSheet key={sheet.kind} label={labelOf(sheet.kind)} units={unitsOf(sheet.kind)}
      defaultUnits={defaultSpecialUnits(sheet.kind, context)} on={selectionOf(sheet.kind) !== undefined}
      returnFocusTo={sheet.opener}
      onApply={(units) => {
        setUnits(sheet.kind, units);
        setSheet(null);
      }}
      onClose={() => { setSheet(null); }} />}
  </fieldset>;
}
