import type { DotPreset } from '../../client/dot-presets';
import { gameTemplateNameKey } from '../../contracts/game-templates';

/**
 * The signed-in organizer's specials templates, as the games feature injects them: listed beside device presets,
 * and the way to copy a device preset to the account. Copying never moves or deletes the device preset.
 */
export interface AccountSpecialsPresets {
  readonly presets: readonly DotPreset[];
  /** Resolves once the server acknowledged the copy; rejects with a message the form can show. */
  readonly saveToAccount: (preset: DotPreset) => Promise<void>;
}

/**
 * Device presets whose name has no account template yet, comparing names as the server does: the ones
 * still offered for a one-time copy.
 */
export function devicePresetsToCopy(device: readonly DotPreset[], account: readonly DotPreset[]): readonly DotPreset[] {
  const taken = new Set(account.map((preset) => gameTemplateNameKey(preset.name)));
  return device.filter((preset) => !taken.has(gameTemplateNameKey(preset.name)));
}
