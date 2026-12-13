import { createRoot } from 'react-dom/client';
import { useState } from 'react';
import type { GameTemplateLibrary } from '../../src/features/games';
import { GameSettings } from '../../src/features/games/GameSettings';
import { newGameDraft } from '../../src/features/games/game-draft';
import type { DotPresetStore } from '../../src/client/dot-presets';
import type { GameTemplateInput, SavedGameTemplate } from '../../src/domain/game-templates';
import { stablefordPoints } from '../../src/domain/stableford';
import '../../src/app/styles.css';

const root = document.getElementById('game-templates-fixture');
if (!root) throw new Error('Missing fictional game templates fixture root.');

const stamp = '2026-12-13T12:00:00.000Z';
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
function saved(n: number, input: GameTemplateInput): SavedGameTemplate {
  return { id: id(n), ...input, createdAt: stamp, updatedAt: stamp, etag: id(100 + n) };
}
let templates: readonly SavedGameTemplate[] = [
  saved(1, { name: 'Fictional Sunday Skins', usableInQuickRounds: false, content: { kind: 'game',
    game: { kind: 'skins', version: 1, basis: 'net', carryovers: false, handicapRule: 'full-course-v1' } } }),
  saved(2, { name: 'Fictional Club Stableford', usableInQuickRounds: false, content: { kind: 'game',
    game: { preset: 'standard', basis: 'net', handicapAllowancePercent: 95, handicapRule: 'full-course-v1',
      points: stablefordPoints('standard') } } }),
  saved(3, { name: 'Fictional Birdie Dots', usableInQuickRounds: false,
    content: { kind: 'specials', specials: [{ kind: 'birdie', units: 2 }] } }),
];
let next = 10;
const library: GameTemplateLibrary = {
  load: () => Promise.resolve(templates),
  create: (input) => {
    const created = saved(next++, input);
    templates = [...templates, created];
    return Promise.resolve(created);
  },
  replace: (template, input) => Promise.resolve({ ...template, ...input, etag: id(next++) }),
  remove: () => Promise.resolve(),
  subscribe: () => () => undefined,
  refresh: () => undefined,
};
const devicePresets: DotPresetStore = {
  load: () => [{ id: 'custom-fictional sandies', name: 'Fictional Sandies', specials: [{ kind: 'sandy', units: 2 }] }],
  save: () => undefined,
};

// `?library=0` shows the form as a visitor or an older API sees it: no account templates at all.
const withLibrary = new URLSearchParams(window.location.search).get('library') !== '0';

export function Fixture() {
  const [draft, setDraft] = useState(newGameDraft());
  return <div className="app"><main><section className="round-games">
    <GameSettings draft={draft} onChange={setDraft} onSave={() => undefined} onCancel={() => undefined}
      disabled={false} saveDisabled={false} cancelDisabled={false} retry={false} gameHandicapsSupported
      supportedGameKinds={['stableford', 'skins', 'ball-drop', 'dots']} dotsV2Supported dotsV3Supported
      presetStore={devicePresets} {...(withLibrary ? { templateLibrary: library } : {})} />
  </section></main></div>;
}

createRoot(root).render(<Fixture />);
