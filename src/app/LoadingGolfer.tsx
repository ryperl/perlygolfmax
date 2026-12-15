/**
 * The wait for saved events: a small golfer swinging through a ball above the status text. The text is the
 * announced status; the drawing is decoration, and it holds still when the device asks for reduced motion.
 */
export function LoadingGolfer({ label }: { readonly label: string }) {
  return <div className="loading-golfer" role="status">
    <svg className="loading-golfer-art" aria-hidden="true" focusable="false" width="120" height="96" viewBox="0 0 120 96">
      <line className="loading-golfer-ground" x1="8" y1="84" x2="112" y2="84" />
      <circle className="loading-golfer-body-fill" cx="52" cy="18" r="7" />
      <path className="loading-golfer-body" d="M52 25 48 52M48 52 40 82M48 52 58 82" />
      <g className="loading-golfer-swing">
        <path className="loading-golfer-arms" d="M50 34 52 58" />
        <path className="loading-golfer-shaft" d="M52 58 56 82" />
        <rect className="loading-golfer-body-fill" x="54" y="80" width="7" height="3" rx="1" />
      </g>
      <circle className="loading-golfer-ball" cx="64" cy="81" r="3" />
    </svg>
    <p>{label}</p>
  </div>;
}
