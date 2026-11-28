// The whole of Chalkline's logic behind one object. The Lens feeds it the head pose every frame and
// the pinches; it returns everything to draw. It never touches the scene, so the Node tests run it
// exactly as the Lens does.
//
// Modes: pickFormat -> setOut (pinch A, pinch B) -> check -> calibrate -> mark -> done.

import { CM_PER_M, Vec2, Vec3, dist, groundHeading, normalize, pointAt, slice, sub } from "./ChalkMath";
import { FORMATS, FormatId, LINE_WIDTH_CM, LineColour, PitchFormat, TOLERANCE_CM } from "./Formats";
import { edgeArrowAngle, inView } from "./Fov";
import { DEFAULT_MARKING, MarkingConfig, MarkingFrame, MarkingSession, MarkingStats, Steer } from "./Marking";
import { PitchPlan, StrokeKind, buildPitch, cumOf, outerCorners } from "./PitchModel";
import { RoutePlan, RouteStep, planRoute, stepPath } from "./Route";
import {
  CornerCheck,
  PitchFrame,
  SetOutError,
  checkCorners,
  dirToWorld,
  flipped,
  frameFromPinches,
  isMirrored,
  reanchor,
  toLocal,
  toWorld,
} from "./SetOut";
import { DEFAULT_VIEW, ViewConfig, ViewPolicy, ViewState, metresText } from "./ViewPolicy";
import {
  DEFAULT_HEADING,
  DEFAULT_WHEEL,
  HeadingConfig,
  HeadingFilter,
  NECK_CM,
  WheelOffset,
  WheelSmoother,
  calibrateWheel,
  neckPoint,
  wheelPosition,
} from "./Wheel";

export type Mode = "pickFormat" | "setOut" | "check" | "calibrate" | "mark" | "done";

export interface HeadPose {
  /** Eye position, world centimetres. */
  position: Vec3;
  /** Unit forward vector of the view. */
  forward: Vec3;
}

export type LineState = "todo" | "next" | "live" | "done";

export interface DrawStroke {
  id: string;
  name: string;
  kind: StrokeKind;
  /** World ground points, centimetres. */
  points: Vec2[];
  state: LineState;
}

export interface DrawMark {
  id: string;
  name: string;
  at: Vec2;
  state: LineState;
}

export interface Summary {
  formatLabel: string;
  linesDone: number;
  linesTotal: number;
  spotsDone: number;
  spotsTotal: number;
  markedM: number;
  liftedM: number;
  meanDriftCm: number;
  /** 95% of the paint went down within this distance of the line. */
  p95DriftCm: number;
  /** Share of the paint inside the +/-5 cm tolerance, percent. */
  withinTolerancePct: number;
  /** The worst 10 cm stretch, for diagnosis. */
  worstDriftCm: number;
  /** Metres skipped by tracking gaps or detours, with the lines they were on. */
  gapM: number;
  checkLines: string[];
  /** Corner arcs followed by eye: marked, but not tracked or scored. */
  byEyeCount: number;
  minutes: number;
  text: string;
}

export interface EngineFrame {
  mode: Mode;
  instruction: string;
  formatId: FormatId | null;
  colour: LineColour | null;
  /** Ground height from the first pinch; draw everything at this y. */
  groundY: number | null;
  pinchA: Vec2 | null;
  strokes: DrawStroke[];
  marks: DrawMark[];
  showWholePitch: boolean;
  /** Faint preview of the next line while walking to it. */
  nextPath: Vec2[] | null;
  /** The stretch ahead of the wheel on the current line. */
  live: Vec2[] | null;
  startRing: Vec2 | null;
  /**
   * Metres left on the current line, placed at the far end of the live stretch: never more than 8 m
   * from the wheel, so it stays readable. At the line's own end it could be 37 m away.
   */
  metresLeft: { text: string; at: Vec2 } | null;
  nudge: Steer | null;
  /**
   * Where to draw the nudge and the live stretch's focus: on the line, nudgeAheadCm ahead of the wheel.
   * The wheel itself sits about 60 degrees below the eyes, outside the 37-degree view.
   */
  nudgeAt: Vec2 | null;
  /** The line's direction at nudgeAt, world, unit length; the wearer's right of it is rightOf(lineDir). */
  lineDir: Vec2 | null;
  wheel: Vec2 | null;
  /** Painted so far: whole finished lines plus the marked part of the current one. */
  painted: Vec2[][];
  /** Direction of the edge arrow when the next target is out of view (0 = right, pi/2 = up). */
  edgeArrowRad: number | null;
  checks: CornerCheck | null;
  summary: Summary | null;
  error: string | null;
}

export interface EngineConfig {
  lineWidthCm: number;
  cornerArcs: boolean;
  wheel: WheelOffset;
  smoothTauS: number;
  heading: HeadingConfig;
  neckCm: number;
  marking: MarkingConfig;
  view: ViewConfig;
  /** A pinch this close to a corner while marking re-anchors the pitch to it. */
  reanchorRadiusCm: number;
  /** The nudge stays hidden this long after the marker turns, while the wheel estimate settles. */
  nudgeAfterTurnS: number;
  /** How far ahead of the wheel, along the line, the nudge is drawn. */
  nudgeAheadCm: number;
}

export const DEFAULT_ENGINE: EngineConfig = {
  lineWidthCm: LINE_WIDTH_CM,
  cornerArcs: true,
  wheel: DEFAULT_WHEEL,
  smoothTauS: 0.15,
  heading: DEFAULT_HEADING,
  neckCm: NECK_CM,
  marking: DEFAULT_MARKING,
  view: DEFAULT_VIEW,
  reanchorRadiusCm: 150,
  nudgeAfterTurnS: 0.5,
  nudgeAheadCm: 300,
};

export class ChalklineEngine {
  private mode: Mode = "pickFormat";
  private format: PitchFormat | null = null;
  private plan: PitchPlan | null = null;
  private frameW: PitchFrame | null = null;
  private baseFrame: PitchFrame | null = null;
  private anchors: Array<{ local: Vec2; world: Vec2 }> = [];
  private pinchA: Vec2 | null = null;
  private groundY: number | null = null;
  private wheelOff: WheelOffset;
  private smoother: WheelSmoother;
  private walk: HeadingFilter;
  private route: RoutePlan | null = null;
  private session: MarkingSession | null = null;
  private view: ViewPolicy;
  private lastHeading: Vec2 = { x: 0, z: -1 };
  private sinceTurnS = Infinity;
  private error: string | null = null;
  // World-space copies of the pitch, rebuilt only when the frame changes (set-out, flip, re-anchor).
  private cacheFrame: PitchFrame | null = null;
  private worldStrokes: Vec2[][] = [];
  private worldMarks: Vec2[] = [];
  private worldPaths = new Map<string, Vec2[]>();
  private readonly cfg: EngineConfig;

  constructor(cfg: Partial<EngineConfig> = {}) {
    this.cfg = { ...DEFAULT_ENGINE, ...cfg };
    this.wheelOff = this.cfg.wheel;
    this.smoother = new WheelSmoother(this.cfg.smoothTauS);
    this.walk = new HeadingFilter(this.cfg.heading);
    this.view = new ViewPolicy(this.cfg.view);
  }

  get currentMode(): Mode {
    return this.mode;
  }

  get pitchPlan(): PitchPlan | null {
    return this.plan;
  }

  get pitchFrame(): PitchFrame | null {
    return this.frameW;
  }

  get routePlan(): RoutePlan | null {
    return this.route;
  }

  get wheelOffset(): WheelOffset {
    return this.wheelOff;
  }

  selectFormat(id: FormatId, format: PitchFormat = FORMATS[id]): void {
    this.format = format;
    this.plan = buildPitch(format, this.cfg.lineWidthCm, { cornerArcs: this.cfg.cornerArcs });
    this.redo();
  }

  /** Back to the first set-out pinch, keeping the format. */
  redo(): void {
    if (!this.plan) return;
    this.mode = "setOut";
    this.pinchA = null;
    this.frameW = null;
    this.baseFrame = null;
    this.anchors = [];
    this.route = null;
    this.session = null;
    this.error = null;
  }

  flip(): void {
    if (this.mode !== "check" || !this.frameW) return;
    this.frameW = flipped(this.frameW);
    this.baseFrame = this.frameW;
  }

  /** "Looks right": move on to calibrating the wheel. */
  confirmCheck(): void {
    if (this.mode === "check") this.mode = "calibrate";
  }

  /** Skip calibration and use the stand-in trolley's offset (the preview). */
  useDefaultWheel(): void {
    if (this.mode !== "calibrate") return;
    this.wheelOff = this.cfg.wheel;
    this.startMarking();
  }

  /** The ground point below the neck: it stays put when the head turns. */
  private ground(head: HeadPose): Vec2 {
    return neckPoint({ x: head.position.x, z: head.position.z }, this.heading(head), this.cfg.neckCm);
  }

  private heading(head: HeadPose): Vec2 {
    const h = groundHeading(head.forward);
    if (h) this.lastHeading = h;
    return this.lastHeading;
  }

  /** A pinch that hit the ground at `point` (a World Query hit on device, the stand-in ground in preview). */
  pinchGround(point: Vec3, head: HeadPose): void {
    const p = { x: point.x, z: point.z };
    this.error = null;
    if (this.mode === "setOut") {
      if (this.pinchA === null) {
        this.pinchA = p;
        this.groundY = point.y;
        return;
      }
      try {
        this.frameW = frameFromPinches(this.pinchA, p, this.heading(head));
        this.baseFrame = this.frameW;
        this.mode = "check";
      } catch (e) {
        if (e instanceof SetOutError) this.error = e.message;
        else throw e;
      }
      return;
    }
    if (this.mode === "calibrate" && this.frameW && this.plan) {
      this.wheelOff = calibrateWheel(this.ground(head), this.heading(head), p);
      this.startMarking();
      return;
    }
    if (this.mode === "mark" && this.frameW && this.plan) {
      // Re-anchor on the nearest corner flag, if the pinch is close to one.
      const corners = outerCorners(this.plan);
      let best: Vec2 | null = null;
      let bestD = Infinity;
      for (const c of [corners.A, corners.B, corners.C, corners.D]) {
        const d = dist(toWorld(this.frameW, c), p);
        if (d < bestD) {
          bestD = d;
          best = c;
        }
      }
      if (best && bestD <= this.cfg.reanchorRadiusCm && this.baseFrame) {
        this.anchors = this.anchors.filter((a) => dist(a.local, best as Vec2) > 1).concat([{ local: best, world: p }]);
        const use = this.anchors.slice(-2);
        this.frameW = reanchor(this.baseFrame, use.map((a) => a.local), use.map((a) => a.world));
      }
    }
  }

  private startMarking(): void {
    if (!this.plan) return;
    // The wheel starts at corner A, where it was calibrated.
    this.route = planRoute(this.plan, { x: 0, z: 0 });
    this.session = new MarkingSession(this.plan, this.route, this.cfg.marking);
    this.smoother.reset();
    this.walk.reset(this.lastHeading);
    this.sinceTurnS = Infinity;
    this.mode = "mark";
  }

  /** Called every frame with the head pose (the camera on device, or a test's override). */
  step(head: HeadPose, dt: number): EngineFrame {
    const heading = this.heading(head);
    const base = this.emptyFrame();
    if (this.mode === "pickFormat" || this.mode === "setOut" || !this.plan || !this.frameW) {
      return base;
    }
    const f = this.frameW;
    base.strokes = this.drawStrokes(null);
    base.marks = this.drawMarks(null);

    if (this.mode === "check" || this.mode === "calibrate") {
      base.showWholePitch = true;
      base.checks = checkCorners(f, this.plan);
      base.instruction = this.instruction(null);
      return base;
    }

    // mark / done
    const g = this.ground(head);
    const markerHeading = this.walk.step(g, heading, dt);
    // A tracking jump or an accepted turn snaps the wheel to its new place instead of gliding it there,
    // so the session never sees a glide along the line that nobody walked.
    if (this.walk.jumped || this.walk.turned) this.smoother.reset();
    this.sinceTurnS = this.walk.turned ? 0 : this.sinceTurnS + dt;
    const wheelWorld = this.smoother.step(wheelPosition(g, markerHeading, this.wheelOff), dt);
    const wheelLocal = toLocal(f, wheelWorld);
    const mf = this.session ? this.session.step(wheelLocal, dt) : null;
    if (mf && mf.phase === "done") this.mode = "done";
    const vs: ViewState | null = mf ? this.view.step(mf, wheelLocal, dt) : null;

    base.wheel = wheelWorld;
    base.strokes = this.drawStrokes(mf);
    base.marks = this.drawMarks(mf);
    base.painted = this.paintedPaths();
    base.showWholePitch = vs ? vs.showWholePitch : true;
    // While a turn is pending or has just happened, the wheel estimate is settling: no nudge.
    const settling = this.walk.pendingTurn || this.sinceTurnS < this.cfg.nudgeAfterTurnS;
    base.nudge = mf && !settling ? this.worldSteer(mf.nudge) : null;
    base.instruction = this.instruction(mf);

    if (mf && mf.path && vs) {
      if (vs.showNextPath && mf.step) base.nextPath = this.worldPath(mf.step);
      if (vs.showStartRing) base.startRing = toWorld(f, mf.path[0]);
      if (vs.liveFromCm !== null && vs.liveToCm !== null) {
        base.live = slice(mf.path, cumOf(mf.path), vs.liveFromCm, vs.liveToCm).map((p) => toWorld(f, p));
      }
      if (vs.metresLeft && vs.liveToCm !== null) {
        base.metresLeft = { text: vs.metresLeft, at: toWorld(f, pointAt(mf.path, cumOf(mf.path), vs.liveToCm)) };
      }
      if (mf.phase === "marking") {
        const cum = cumOf(mf.path);
        const sAt = Math.min(mf.lengthCm, mf.progressCm + this.cfg.nudgeAheadCm);
        base.nudgeAt = toWorld(f, pointAt(mf.path, cum, sAt));
        const back = pointAt(mf.path, cum, Math.max(0, sAt - 10));
        const ahead = pointAt(mf.path, cum, Math.min(mf.lengthCm, sAt + 10));
        base.lineDir = normalize(dirToWorld(f, sub(ahead, back)));
      }
      // Edge arrow toward the next start while it is out of view.
      if (mf.phase === "approach" && this.groundY !== null) {
        const t = toWorld(f, mf.path[0]);
        const p3 = { x: t.x, y: this.groundY, z: t.z };
        if (!inView(head.position, head.forward, p3)) base.edgeArrowRad = edgeArrowAngle(head.position, head.forward, p3);
      }
    }
    if (this.mode === "done") base.summary = this.summary();
    return base;
  }

  /** The session steers in pitch-local terms; on a mirrored frame the wearer's left is local right. */
  private worldSteer(s: Steer | null): Steer | null {
    if (s === null || !this.frameW || !isMirrored(this.frameW)) return s;
    return s === "left" ? "right" : "left";
  }

  private emptyFrame(): EngineFrame {
    return {
      mode: this.mode,
      instruction: this.instruction(null),
      formatId: this.format ? this.format.id : null,
      colour: this.format ? this.format.colour : null,
      groundY: this.groundY,
      pinchA: this.pinchA,
      strokes: [],
      marks: [],
      showWholePitch: false,
      nextPath: null,
      live: null,
      startRing: null,
      metresLeft: null,
      nudge: null,
      nudgeAt: null,
      lineDir: null,
      wheel: null,
      painted: [],
      edgeArrowRad: null,
      checks: null,
      summary: null,
      error: this.error,
    };
  }

  private ensureCache(): void {
    if (this.cacheFrame === this.frameW || !this.frameW || !this.plan) return;
    const f = this.frameW;
    this.worldStrokes = this.plan.strokes.map((s) => s.points.map((p) => toWorld(f, p)));
    this.worldMarks = this.plan.marks.map((m) => toWorld(f, m.at));
    this.worldPaths.clear();
    this.cacheFrame = f;
  }

  /** A route step's wheel path in world terms, cached until the frame changes. */
  private worldPath(st: RouteStep): Vec2[] {
    this.ensureCache();
    const key = `${st.id}|${st.reversed}|${st.startIndex}`;
    let p = this.worldPaths.get(key);
    if (!p) {
      const f = this.frameW as PitchFrame;
      p = stepPath(this.plan as PitchPlan, st).map((q) => toWorld(f, q));
      this.worldPaths.set(key, p);
    }
    return p;
  }

  private stateOf(id: string, mf: MarkingFrame | null): LineState {
    if (!this.session) return "todo";
    if (this.session.isDone(id)) return "done";
    if (mf && mf.step && mf.step.id === id) return mf.phase === "marking" ? "live" : "next";
    return "todo";
  }

  private drawStrokes(mf: MarkingFrame | null): DrawStroke[] {
    this.ensureCache();
    return (this.plan as PitchPlan).strokes.map((s, i) => ({
      id: s.id,
      name: s.name,
      kind: s.kind,
      points: this.worldStrokes[i],
      state: this.stateOf(s.id, mf),
    }));
  }

  private drawMarks(mf: MarkingFrame | null): DrawMark[] {
    this.ensureCache();
    return (this.plan as PitchPlan).marks.map((m, i) => ({ id: m.id, name: m.name, at: this.worldMarks[i], state: this.stateOf(m.id, mf) }));
  }

  private paintedPaths(): Vec2[][] {
    if (!this.session || !this.route || !this.plan || !this.frameW) return [];
    const f = this.frameW;
    const out: Vec2[][] = [];
    for (const st of this.route.steps) {
      if (st.kind === "stroke" && this.session.isDone(st.id)) out.push(this.worldPath(st));
    }
    const cur = this.session.currentProgress();
    if (cur && cur.s > 0) out.push(slice(cur.path, cur.cum, 0, cur.s).map((p) => toWorld(f, p)));
    return out;
  }

  private instruction(mf: MarkingFrame | null): string {
    switch (this.mode) {
      case "pickFormat":
        return "Pick a format";
      case "setOut":
        return this.pinchA === null
          ? "Stand at corner A and pinch the grass at your feet"
          : "Walk along the goal line and pinch it again, at least 2 m on";
      case "check":
        return "Walk round the pitch. Flip it if it's on the wrong side";
      case "calibrate":
        return "Put the marker's wheel on corner A and pinch where it touches";
      case "done":
        return "Pitch marked";
      case "mark": {
        if (!mf || !mf.step || !this.plan) return "";
        const name = this.nameOf(mf.step.id);
        if (mf.phase === "approach") return `Next: ${name}`;
        if (mf.byEye) return `${name}: follow the curve by eye, ${metresText(mf.leftCm)} to go`;
        return `${name}: ${metresText(mf.leftCm)} to go`;
      }
    }
    return "";
  }

  private nameOf(id: string): string {
    const plan = this.plan as PitchPlan;
    const s = plan.strokes.find((k) => k.id === id);
    if (s) return s.name;
    const m = plan.marks.find((k) => k.id === id);
    return m ? m.name : id;
  }

  stats(): MarkingStats | null {
    return this.session ? this.session.stats() : null;
  }

  summary(): Summary | null {
    if (!this.session || !this.format) return null;
    const s = this.session.stats();
    const markedM = s.paintedCm / CM_PER_M;
    const liftedM = s.liftedCm / CM_PER_M;
    const minutes = s.seconds / 60;
    const gapM = s.gapCm / CM_PER_M;
    const checkLines: string[] = [];
    for (const g of s.gaps) {
      const name = this.nameOf(g.id);
      if (checkLines.indexOf(name) < 0) checkLines.push(name);
    }
    const byEyeCount = s.results.filter((r) => r.byEye).length;
    const lower = (n: string): string => n.charAt(0).toLowerCase() + n.slice(1);
    const text =
      `${s.strokesDone} of ${s.strokesTotal} lines and ${s.marksDone} of ${s.marksTotal} spots. ` +
      `${markedM.toFixed(0)} m marked, ${liftedM.toFixed(0)} m walked with the marker up. ` +
      `Average drift ${s.meanAbsLateralCm.toFixed(1)} cm; 95% of the paint within ${s.p95AbsLateralCm.toFixed(1)} cm of the line, ` +
      `${Math.floor(s.withinTolerancePct)}% inside the ${TOLERANCE_CM} cm tolerance.` +
      (byEyeCount > 0 ? ` ${byEyeCount} corner arc${byEyeCount === 1 ? "" : "s"} followed by eye, not scored.` : "") +
      (checkLines.length > 0 ? ` Check ${metresText(s.gapCm)} on the ${checkLines.map(lower).join(", ")}: tracking or a detour skipped it.` : "");
    return {
      formatLabel: this.format.label,
      linesDone: s.strokesDone,
      linesTotal: s.strokesTotal,
      spotsDone: s.marksDone,
      spotsTotal: s.marksTotal,
      markedM,
      liftedM,
      meanDriftCm: s.meanAbsLateralCm,
      p95DriftCm: s.p95AbsLateralCm,
      withinTolerancePct: s.withinTolerancePct,
      worstDriftCm: s.maxAbsLateralCm,
      gapM,
      checkLines,
      byEyeCount,
      minutes,
      text,
    };
  }
}
