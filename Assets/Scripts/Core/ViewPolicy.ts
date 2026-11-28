// What to show, and when. The rule the judges rewarded: show only what the moment needs.
//
// Far from the next line (or standing still), the whole pitch shows faintly so you can see the plan.
// Walking to a line, its start glows as a ring and its path shows faintly.
// On a line, only the next stretch ahead of the wheel glows, with the metres left written at its end.

import { Vec2, dist } from "./ChalkMath";
import { MarkingFrame } from "./Marking";

export interface ViewConfig {
  wholePitchBeyondCm: number;
  stillSeconds: number;
  stillSpeedCmPerS: number;
  liveWindowCm: number;
}

export const DEFAULT_VIEW: ViewConfig = {
  wholePitchBeyondCm: 1200,
  stillSeconds: 3,
  stillSpeedCmPerS: 15,
  liveWindowCm: 800,
};

export interface ViewState {
  showWholePitch: boolean;
  showNextPath: boolean;
  showStartRing: boolean;
  /** Arc lengths of the live stretch on the current line, while marking. */
  liveFromCm: number | null;
  liveToCm: number | null;
  metresLeft: string | null;
}

export function metresText(cm: number): string {
  const m = cm / 100;
  return m >= 10 ? `${Math.round(m)} m` : `${m.toFixed(1)} m`;
}

export class ViewPolicy {
  private still = 0;
  private last: Vec2 | null = null;

  constructor(private readonly cfg: ViewConfig = DEFAULT_VIEW) {}

  step(frame: MarkingFrame, wheel: Vec2, dt: number): ViewState {
    const speed = this.last && dt > 0 ? dist(this.last, wheel) / dt : 0;
    this.last = wheel;
    this.still = speed < this.cfg.stillSpeedCmPerS ? this.still + dt : 0;
    const resting = this.still >= this.cfg.stillSeconds;

    if (frame.phase === "done") {
      return { showWholePitch: true, showNextPath: false, showStartRing: false, liveFromCm: null, liveToCm: null, metresLeft: null };
    }
    if (frame.phase === "approach") {
      const far = frame.target ? dist(wheel, frame.target) > this.cfg.wholePitchBeyondCm : true;
      return {
        showWholePitch: far || resting,
        showNextPath: !far,
        showStartRing: true,
        liveFromCm: null,
        liveToCm: null,
        metresLeft: null,
      };
    }
    return {
      showWholePitch: resting,
      showNextPath: false,
      showStartRing: false,
      liveFromCm: frame.progressCm,
      liveToCm: Math.min(frame.lengthCm, frame.progressCm + this.cfg.liveWindowCm),
      metresLeft: metresText(frame.leftCm),
    };
  }
}
