import { demoTiltEvent } from '../demo/tilt';
import { TiltEventView } from '../features/tilt';

/** The fictional Tilt event in the demo clubhouse. Nothing here is saved. */
export function TiltPreviewPage() {
  return <section aria-labelledby="tilt-preview-title">
    <h1 id="tilt-preview-title">Tilt</h1>
    <p>Stableford points on net scores, multiplied while you are on Tilt: each net birdie adds 1x for the next hole,
      an eagle 2x and an albatross 3x. Net par or worse goes back to 1x.</p>
    <TiltEventView event={demoTiltEvent} exploreSettings />
  </section>;
}
