// Follows the wheel through the route: approach a line's start, mark it, move on.
//
// Progress only counts while the wheel is on the line (within onLineCm), so a stray step does not
// mark anything. The nudge appears after the wheel has been more than 5 cm off for half a second
// (the Football Foundation's recreational tolerance) and clears inside 3 cm, so it does not flicker
// at the boundary. Nothing else is shown while the wheel is on the line.
//
// If tracking drops out (likely on plain grass) or the user walks round something, the wheel can come
// back to the line beyond the projection window. The session picks the line up again there and records
// the skipped stretch as a gap, so the summary can say which metres to check rather than pretend
// they were marked.
//
// Corner arcs (1 m radius) turn too tightly for a wheel position worked out from the head: the estimate
// assumes the wheel is straight ahead of the wearer. They are followed by eye: the arc glows, no nudge
// shows, and reaching its far end finishes it. The summary says so instead of scoring them.

import { Vec2, cumulative, dist, project } from "./ChalkMath";
import { TOLERANCE_CM } from "./Formats";
import { PitchPlan, strokeById } from "./PitchModel";
import { RoutePlan, RouteStep, stepPath } from "./Route";

export interface MarkingConfig {
  /** The wheel must come this close to a line's start before marking begins. */
  startRadiusCm: number;
  /** This close to the end finishes a line. */
  endToleranceCm: number;
  /** Further than this from the line, progress pauses. */
  onLineCm: number;
  nudgeOnCm: number;
  nudgeOffCm: number;
  nudgeDelayS: number;
  /** Reaching a spot this close marks it. */
  markRadiusCm: number;
  /** Projection window behind and ahead of the current progress, so a circle cannot jump to its far side. */
  backtrackCm: number;
  lookaheadCm: number;
  /** Progress faster than this is a tracking jump, recorded as a gap rather than marked... */
  jumpCmPerS: number;
  /** ...unless it is this short: within the start ring's tolerance, too small to tell from noise. */
  jumpMinCm: number;
  /** Worst drift is the worst average over a stretch this long, so one noisy frame cannot set it. */
  driftBinCm: number;
  /** No nudge for the first stretch of a line, while the wearer lines up at the start ring. */
  liningUpCm: number;
}

export const DEFAULT_MARKING: MarkingConfig = {
  startRadiusCm: 30,
  endToleranceCm: 20,
  onLineCm: 40,
  nudgeOnCm: TOLERANCE_CM,
  nudgeOffCm: 3,
  nudgeDelayS: 0.5,
  markRadiusCm: 20,
  backtrackCm: 100,
  lookaheadCm: 300,
  jumpCmPerS: 400,
  jumpMinCm: 30,
  driftBinCm: 10,
  liningUpCm: 30,
};

export type Phase = "approach" | "marking" | "done";

export type Steer = "left" | "right";

export interface MarkingFrame {
  phase: Phase;
  stepIndex: number;
  stepCount: number;
  step: RouteStep | null;
  /** The current step's wheel path, in walking order, pitch-local. */
  path: Vec2[] | null;
  /** Where to go: the start of the next step while approaching, the end of the line while marking. */
  target: Vec2 | null;
  progressCm: number;
  lengthCm: number;
  leftCm: number;
  /** Signed distance of the wheel from the line: positive when it is right of the walking direction. */
  lateralCm: number;
  /** Which way to steer, or null while within tolerance. */
  nudge: Steer | null;
  /** The id of a step finished during this frame. */
  finished: string | null;
  /** The current step is a corner arc, followed by eye: no nudge, no drift score. */
  byEye: boolean;
}

export interface Gap {
  id: string;
  fromCm: number;
  toCm: number;
}

export interface StepResult {
  id: string;
  kind: "stroke" | "mark";
  lengthCm: number;
  meanAbsLateralCm: number;
  maxAbsLateralCm: number;
  byEye: boolean;
}

export interface MarkingStats {
  strokesDone: number;
  strokesTotal: number;
  marksDone: number;
  marksTotal: number;
  paintedCm: number;
  liftedCm: number;
  /** Mean drift, weighted by distance marked. */
  meanAbsLateralCm: number;
  /** 95% of the paint went down within this distance of the line. */
  p95AbsLateralCm: number;
  /** Share of the paint inside the +/-5 cm tolerance, percent. */
  withinTolerancePct: number;
  /** The worst 10 cm stretch. Lining up obliquely at a start ring can set it, so the summary leads with the 95% figure. */
  maxAbsLateralCm: number;
  seconds: number;
  /** Stretches skipped when the wheel came back to the line further on. */
  gapCm: number;
  gaps: Gap[];
  results: StepResult[];
}

export class MarkingSession {
  private index = 0;
  private phase: Phase = "approach";
  private path: Vec2[] = [];
  private cum: number[] = [0];
  private s = 0;
  private lateral = 0;
  private steer: Steer | null = null;
  private overFor = 0;
  private lastWheel: Vec2 | null = null;
  private painted = 0;
  private lifted = 0;
  private seconds = 0;
  private sumAbs = 0;
  private sumWeight = 0;
  private maxAbs = 0;
  private stepSumAbs = 0;
  private stepWeight = 0;
  private stepMax = 0;
  private byEye = false;
  private binSum = 0;
  private binLen = 0;
  /** Drift and length of every painted frame, flattened as [drift, length, drift, length, ...]. */
  private readonly samples: number[] = [];
  private readonly results: StepResult[] = [];
  private readonly done = new Set<string>();
  private readonly gaps: Gap[] = [];

  constructor(
    private readonly plan: PitchPlan,
    private readonly route: RoutePlan,
    private readonly cfg: MarkingConfig = DEFAULT_MARKING,
  ) {
    this.load();
  }

  private load(): void {
    if (this.index >= this.route.steps.length) {
      this.phase = "done";
      this.path = [];
      this.cum = [0];
      return;
    }
    const st = this.route.steps[this.index];
    this.path = stepPath(this.plan, st);
    this.cum = cumulative(this.path);
    this.byEye = st.kind === "stroke" && strokeById(this.plan, st.id).kind === "corner";
    this.phase = "approach";
    this.s = 0;
    this.lateral = 0;
    this.steer = null;
    this.overFor = 0;
    this.stepSumAbs = 0;
    this.stepWeight = 0;
    this.stepMax = 0;
    this.binSum = 0;
    this.binLen = 0;
  }

  /** Close the current drift stretch; a short tail counts only if it is at least half a stretch. */
  private flushBin(final: boolean): void {
    if (this.binLen <= 0 || (final && this.binLen < this.cfg.driftBinCm / 2)) return;
    const mean = this.binSum / this.binLen;
    if (mean > this.maxAbs) this.maxAbs = mean;
    if (mean > this.stepMax) this.stepMax = mean;
    this.binSum = 0;
    this.binLen = 0;
  }

  private complete(step: RouteStep): string {
    this.flushBin(true);
    this.done.add(step.id);
    const len = this.cum[this.cum.length - 1];
    this.results.push({
      id: step.id,
      kind: step.kind,
      lengthCm: step.kind === "mark" ? 0 : len,
      meanAbsLateralCm: this.stepWeight > 0 ? this.stepSumAbs / this.stepWeight : 0,
      maxAbsLateralCm: this.stepMax,
      byEye: this.byEye,
    });
    this.index += 1;
    this.load();
    return step.id;
  }

  /** Move on to `toCm` without counting the stretch as marked; adjoining skips merge into one gap. */
  private skip(id: string, toCm: number): void {
    const last = this.gaps[this.gaps.length - 1];
    if (last && last.id === id && Math.abs(last.toCm - this.s) < 1e-6) last.toCm = toCm;
    else this.gaps.push({ id, fromCm: this.s, toCm });
    this.s = toCm;
  }

  private updateNudge(dt: number): void {
    if (this.s < this.cfg.liningUpCm) {
      this.overFor = 0;
      this.steer = null;
      return;
    }
    const a = Math.abs(this.lateral);
    if (a > this.cfg.nudgeOnCm) {
      this.overFor += dt;
      if (this.overFor >= this.cfg.nudgeDelayS - 1e-9) this.steer = this.lateral > 0 ? "left" : "right";
    } else {
      this.overFor = 0;
      if (a < this.cfg.nudgeOffCm) this.steer = null;
    }
  }

  /** Advance with the wheel's pitch-local position. */
  step(wheel: Vec2, dt: number): MarkingFrame {
    this.seconds += dt;
    const moved = this.lastWheel ? dist(this.lastWheel, wheel) : 0;
    this.lastWheel = wheel;
    let finished: string | null = null;

    if (this.phase === "approach") {
      // A move faster than anyone walks is the estimate snapping (a turn or a tracking jump), not walking.
      if (!(dt > 0 && moved / dt > this.cfg.jumpCmPerS)) this.lifted += moved;
      const st = this.route.steps[this.index];
      const d = dist(wheel, this.path[0]);
      if (st.kind === "mark") {
        if (d <= this.cfg.markRadiusCm) finished = this.complete(st);
      } else if (d <= this.cfg.startRadiusCm) {
        this.phase = "marking";
      }
    }

    if (this.phase === "marking" && this.byEye) {
      const st = this.route.steps[this.index];
      const len = this.cum[this.cum.length - 1];
      // Progress is shown, not scored; reaching the far end finishes the arc.
      const p = project(this.path, this.cum, wheel);
      if (p.s > this.s) this.s = p.s;
      this.lateral = 0;
      this.steer = null;
      if (dist(wheel, this.path[this.path.length - 1]) <= this.cfg.startRadiusCm) {
        this.painted += len;
        this.s = len;
        finished = this.complete(st);
      }
    } else if (this.phase === "marking") {
      const st = this.route.steps[this.index];
      const len = this.cum[this.cum.length - 1];
      let p = project(this.path, this.cum, wheel, this.s - this.cfg.backtrackCm, this.s + this.cfg.lookaheadCm);
      if (p.distance > this.cfg.onLineCm && this.s + this.cfg.lookaheadCm < len) {
        const far = project(this.path, this.cum, wheel, this.s + this.cfg.lookaheadCm, len);
        if (far.distance <= this.cfg.onLineCm) {
          this.skip(st.id, far.s);
          p = far;
        }
      }
      const ds = p.s - this.s;
      if (p.distance <= this.cfg.onLineCm && ds > this.cfg.jumpMinCm && dt > 0 && ds / dt > this.cfg.jumpCmPerS) {
        this.skip(st.id, p.s);
      }
      this.lateral = p.lateral;
      if (p.distance <= this.cfg.onLineCm && p.s > this.s) {
        const ds = p.s - this.s;
        const a = Math.abs(p.lateral);
        this.painted += ds;
        this.sumAbs += a * ds;
        this.sumWeight += ds;
        this.stepSumAbs += a * ds;
        this.stepWeight += ds;
        this.s = p.s;
        // Worst drift counts only where paint goes down, averaged over short stretches.
        this.binSum += a * ds;
        this.binLen += ds;
        this.samples.push(a, ds);
        if (this.binLen >= this.cfg.driftBinCm) this.flushBin(false);
      }
      this.updateNudge(dt);
      if (this.s >= len - this.cfg.endToleranceCm) finished = this.complete(st);
    }

    return this.frame(finished);
  }

  private frame(finished: string | null): MarkingFrame {
    if (this.phase === "done") {
      return {
        phase: "done",
        stepIndex: this.index,
        stepCount: this.route.steps.length,
        step: null,
        path: null,
        target: null,
        progressCm: 0,
        lengthCm: 0,
        leftCm: 0,
        lateralCm: 0,
        nudge: null,
        finished,
        byEye: false,
      };
    }
    const len = this.cum[this.cum.length - 1];
    return {
      phase: this.phase,
      stepIndex: this.index,
      stepCount: this.route.steps.length,
      step: this.route.steps[this.index],
      path: this.path,
      target: this.phase === "approach" ? this.path[0] : this.path[this.path.length - 1],
      progressCm: this.s,
      lengthCm: len,
      leftCm: Math.max(0, len - this.s),
      lateralCm: this.phase === "marking" ? this.lateral : 0,
      nudge: this.phase === "marking" ? this.steer : null,
      finished,
      byEye: this.byEye,
    };
  }

  /** The drift below which `share` of the painted length lies, and the share within `tolCm`. */
  private distribution(share: number, tolCm: number): { quantile: number; withinPct: number } {
    const pairs: Array<[number, number]> = [];
    let total = 0;
    let within = 0;
    for (let i = 0; i < this.samples.length; i += 2) {
      const a = this.samples[i];
      const w = this.samples[i + 1];
      pairs.push([a, w]);
      total += w;
      if (a <= tolCm) within += w;
    }
    if (total <= 0) return { quantile: 0, withinPct: 100 };
    pairs.sort((x, y) => x[0] - y[0]);
    let acc = 0;
    let quantile = pairs[pairs.length - 1][0];
    for (const [a, w] of pairs) {
      acc += w;
      if (acc >= share * total - 1e-9) {
        quantile = a;
        break;
      }
    }
    return { quantile, withinPct: (100 * within) / total };
  }

  stats(): MarkingStats {
    const strokesTotal = this.route.steps.filter((s) => s.kind === "stroke").length;
    const dist95 = this.distribution(0.95, TOLERANCE_CM);
    const marksTotal = this.route.steps.length - strokesTotal;
    return {
      strokesDone: this.results.filter((r) => r.kind === "stroke").length,
      strokesTotal,
      marksDone: this.results.filter((r) => r.kind === "mark").length,
      marksTotal,
      paintedCm: this.painted,
      liftedCm: this.lifted,
      meanAbsLateralCm: this.sumWeight > 0 ? this.sumAbs / this.sumWeight : 0,
      p95AbsLateralCm: dist95.quantile,
      withinTolerancePct: dist95.withinPct,
      maxAbsLateralCm: this.maxAbs,
      seconds: this.seconds,
      gapCm: this.gaps.reduce((sum, g) => sum + (g.toCm - g.fromCm), 0),
      gaps: this.gaps.map((g) => ({ ...g })),
      results: this.results.slice(),
    };
  }

  /** Ids already finished, in order. */
  doneIds(): string[] {
    return this.results.map((r) => r.id);
  }

  isDone(id: string): boolean {
    return this.done.has(id);
  }

  /** The part of the current line already marked, pitch-local. */
  currentProgress(): { path: Vec2[]; cum: number[]; s: number } | null {
    if (this.phase !== "marking") return null;
    return { path: this.path, cum: this.cum, s: this.s };
  }
}
