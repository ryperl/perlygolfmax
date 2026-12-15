import './loading.css';

/**
 * The shared wait for any screen that fills in from the server: a ball rolling across a green and dropping
 * into the cup. The text is the announced status; the drawing is decoration, and it holds still when the
 * device asks for reduced motion. Keep it for whole-screen or whole-step waits, not small inline ones.
 */
export function LoadingGolfer({ label }: { readonly label: string }) {
  return <div className="loading-golfer" role="status">
    <svg className="loading-golfer-art" aria-hidden="true" focusable="false" width="120" height="96" viewBox="0 0 120 96">
      <ellipse className="loading-golfer-green" cx="60" cy="70" rx="52" ry="12" />
      <ellipse className="loading-golfer-cup" cx="88" cy="70" rx="7" ry="3" />
      <line className="loading-golfer-pin" x1="88" y1="70" x2="88" y2="30" />
      <path className="loading-golfer-flag" d="M88 30 101 35 88 40Z" />
      <circle className="loading-golfer-ball" cx="26" cy="67" r="4" />
    </svg>
    <p>{label}</p>
  </div>;
}
