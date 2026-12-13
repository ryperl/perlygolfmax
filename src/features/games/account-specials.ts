import { useMemo, useRef } from 'react';
import type { DotPreset } from '../../client/dot-presets';
import type { GameTemplateInput } from '../../domain/game-templates';
import type { AccountSpecialsPresets } from '../dots';
import type { GameTemplateLibrary } from './template-library';
import type { SavedTemplates } from './use-saved-templates';
import { nextRetryId } from './use-saved-templates';

type Attempt = { readonly payload: string; readonly id: string };

/** A device preset as a specials-only template input; never offered in Quick rounds by default. */
function specialsInput(preset: DotPreset): GameTemplateInput {
  return { name: preset.name, content: { kind: 'specials', specials: preset.specials }, usableInQuickRounds: false };
}

/**
 * The organizer's specials templates as Dots presets, and the one-time copy of device presets to the account.
 * Undefined until the list has loaded, so a preset is never offered for copying before we know it isn't saved.
 */
export function useAccountSpecials(saved: SavedTemplates,
  library: GameTemplateLibrary | undefined): AccountSpecialsPresets | undefined {
  // An unconfirmed copy keeps its retry ID, so trying the same preset again can't save it twice.
  const attempts = useRef(new Map<string, Attempt>());
  const { state, saved: remember } = saved;
  return useMemo(() => {
    if (library === undefined || state.status !== 'ready') return undefined;
    const presets: DotPreset[] = [];
    const takenNames = state.templates.map((template) => template.name);
    for (const template of state.templates) {
      if (template.content.kind !== 'specials') continue;
      presets.push({ id: template.id, name: template.name, specials: template.content.specials });
    }
    async function saveToAccount(preset: DotPreset): Promise<void> {
      if (library === undefined) return;
      const input = specialsInput(preset);
      const attempt = nextRetryId(attempts.current.get(preset.id) ?? null, JSON.stringify(input));
      attempts.current.set(preset.id, attempt);
      const template = await library.create(input, attempt.id, new AbortController().signal);
      attempts.current.delete(preset.id);
      remember(template);
    }
    return { presets, takenNames, saveToAccount };
  }, [library, state, remember]);
}
