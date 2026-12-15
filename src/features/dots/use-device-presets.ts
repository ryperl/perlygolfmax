import { useState } from 'react';
import type { DotPreset, DotPresetStore } from '../../client/dot-presets';

interface LoadedPresets {
  readonly store: DotPresetStore | undefined;
  readonly entries: readonly DotPreset[];
  readonly error: string | null;
}

/** Device presets as one read left them, shared by the preset picker and the save controls. */
export interface DevicePresets {
  readonly store: DotPresetStore | undefined;
  readonly entries: readonly DotPreset[];
  /** Why the presets could not be read, or null when they could. */
  readonly error: string | null;
  readonly reload: () => void;
  /** Lists a preset the store has just saved, without reading storage again. */
  readonly add: (preset: DotPreset) => void;
}

export function presetErrorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  return 'Device presets could not be read. Retry reading.';
}

function readPresets(store: DotPresetStore | undefined): LoadedPresets {
  try {
    return { store, entries: store?.load() ?? [], error: null };
  } catch (error) {
    return { store, entries: [], error: presetErrorMessage(error) };
  }
}

export function useDevicePresets(store: DotPresetStore | undefined): DevicePresets {
  const [loaded, setLoaded] = useState(() => readPresets(store));
  if (loaded.store !== store) setLoaded(readPresets(store));
  // Until the new store is read, the old store's presets must not show.
  const entries = loaded.store === store ? loaded.entries : [];
  return {
    store,
    entries,
    error: loaded.error,
    reload: () => { setLoaded(readPresets(store)); },
    add: (preset) => { setLoaded({ store, entries: [...entries, preset], error: null }); },
  };
}

/** The device presets right now, or none when storage cannot be read: the picker already explains that error. */
export function devicePresetEntries(store: DotPresetStore | undefined): readonly DotPreset[] {
  return readPresets(store).entries;
}
