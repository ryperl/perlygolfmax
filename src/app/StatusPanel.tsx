import type { ReactNode } from 'react';
import './status-panel.css';

/** Outages read as a rain delay: stop for now and come back soon. The real message stays under it. */
export const rainDelayTitle = "We're in a rain delay";

/** Which picture a status panel shows: an outage waits like a rain delay; a gone or bad link is a lost ball. */
export type StatusArt = 'rain-delay' | 'lost-ball';

interface StatusPanelProps {
  readonly art: StatusArt;
  readonly title: string;
  /** The real explanation. It stays the announced alert, so the picture and title are only a friendly frame. */
  readonly message: string;
  /** The one way forward, such as Try again or Go to Events. */
  readonly children?: ReactNode;
}

/** A whole-screen problem told with a small golf drawing, a short title, the real message and one action. */
export function StatusPanel({ art, title, message, children }: StatusPanelProps) {
  return <section className="status-panel">
    {art === 'rain-delay' ? <RainDelayArt /> : <LostBallArt />}
    <h2>{title}</h2>
    <p role="alert">{message}</p>
    {children}
  </section>;
}

function RainDelayArt() {
  return <svg className="status-art" role="img" aria-label="Rain falling on a flagstick" width="160" height="104"
    viewBox="0 0 160 104">
    <ellipse className="status-art-green" cx="80" cy="88" rx="68" ry="11" />
    <ellipse className="status-art-ink-fill" cx="108" cy="88" rx="7" ry="3" />
    <line className="status-art-ink" x1="108" y1="88" x2="108" y2="44" />
    <path className="status-art-flag" d="M108 44 121 49 108 54Z" />
    <path className="status-art-cloud" d="M34 38a14 14 0 0 1 8-22a18 18 0 0 1 32-4a13 13 0 0 1 18 14a12 12 0 0 1-4 12Z" />
    <g className="status-art-rain">
      <line x1="44" y1="46" x2="40" y2="56" />
      <line x1="58" y1="48" x2="54" y2="58" />
      <line x1="72" y1="46" x2="68" y2="56" />
      <line x1="51" y1="62" x2="47" y2="72" />
      <line x1="65" y1="64" x2="61" y2="74" />
      <line x1="82" y1="58" x2="78" y2="68" />
    </g>
  </svg>;
}

function LostBallArt() {
  return <svg className="status-art" role="img" aria-label="Magnifying glass searching tall grass for a ball"
    width="160" height="104" viewBox="0 0 160 104">
    <line className="status-art-ground" x1="10" y1="92" x2="150" y2="92" />
    <g className="status-art-grass">
      <path d="M18 92q4-20-2-34" />
      <path d="M30 92q-4-24 4-40" />
      <path d="M42 92q4-18-2-30" />
      <path d="M118 92q4-20-2-34" />
      <path d="M130 92q-4-26 4-42" />
      <path d="M142 92q4-18-2-30" />
    </g>
    <circle className="status-art-lens" cx="78" cy="48" r="22" />
    <line className="status-art-handle" x1="94" y1="64" x2="110" y2="82" />
    {/* The missing ball: only a dashed outline where it should be. */}
    <circle className="status-art-missing" cx="78" cy="48" r="5" />
  </svg>;
}
