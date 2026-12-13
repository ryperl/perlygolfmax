import type { ReactNode } from 'react';
import { useState } from 'react';

interface AdvancedGameSettingsProps {
  /** Advanced options the draft uses that differ from a new game's defaults. */
  readonly inUse: readonly string[];
  readonly children: ReactNode;
}

/**
 * The collapsed home of rarely used game options. It starts open when the game already uses one,
 * and its summary always names the options in use, so a saved rule is never hidden.
 */
export function AdvancedGameSettings({ inUse, children }: AdvancedGameSettingsProps) {
  const [open, setOpen] = useState(() => inUse.length > 0);
  return (
    <details className="game-advanced" open={open}
      onToggle={(event) => { setOpen(event.currentTarget.open); }}>
      <summary>
        <span className="game-advanced-title">Advanced settings</span>
        {inUse.length > 0 && <span className="game-advanced-in-use">In use: {inUse.join(', ')}</span>}
      </summary>
      <div className="game-advanced-body">{children}</div>
    </details>
  );
}
