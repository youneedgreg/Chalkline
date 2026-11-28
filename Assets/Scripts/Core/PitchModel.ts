// Turns a pitch format into the paths a line-marking wheel must follow.
//
// Pitch-local coordinates, in centimetres: corner A is the origin, x runs along the near goal line
// toward corner B, z runs into the pitch toward the far goal line.
//
//   D (0, L) ------------- C (W, L)      far goal line
//   |                         |
//   A (0, 0) ------------- B (W, 0)      near goal line
//
// Law 1: lines belong to the areas they bound and are measured from the outside. So each wheel
// path runs half a line width inside the boundary it marks, and a painted stripe covers exactly
// [boundary - lineWidth, boundary].

import { CM_PER_M, Vec2, cumulative, polylineLength, v2 } from "./ChalkMath";
import { PitchFormat } from "./Formats";

/**
 * "corner" is a 1 m corner arc: too tight a turn for a wheel position worked out from the head, so the
 * marking session lets the wearer follow it by eye and does not score it (see Marking).
 */
export type StrokeKind = "line" | "box" | "arc" | "circle" | "corner";

export interface Stroke {
  id: string;
  name: string;
  kind: StrokeKind;
  /** Wheel-centre path in pitch-local centimetres. A closed stroke repeats its first point at the end. */
  points: Vec2[];
  closed: boolean;
  lengthCm: number;
}

export interface Mark {
  id: string;
  name: string;
  at: Vec2;
}

export interface PitchPlan {
  format: PitchFormat;
  lineWidthCm: number;
  widthCm: number;
  lengthCm: number;
  runOffCm: number;
  strokes: Stroke[];
  marks: Mark[];
  paintedCm: number;
}

export interface BuildOptions {
  /** Draw corner arcs where the format has them. Youth formats have none in the FA guide. */
  cornerArcs?: boolean;
  /** Longest chord used to draw an arc. */
  arcStepCm?: number;
}

function stroke(id: string, name: string, kind: StrokeKind, points: Vec2[], closed = false): Stroke {
  return { id, name, kind, points, closed, lengthCm: polylineLength(points) };
}

/** Points on a circle around c of radius r, from angle a0 to a1 (radians, measured from +z toward +x). */
function arcPoints(c: Vec2, r: number, a0: number, a1: number, stepCm: number): Vec2[] {
  const n = Math.max(8, Math.ceil((Math.abs(a1 - a0) * r) / stepCm));
  const pts: Vec2[] = [];
  for (let i = 0; i <= n; i++) {
    const a = a0 + ((a1 - a0) * i) / n;
    pts.push(v2(c.x + r * Math.sin(a), c.z + r * Math.cos(a)));
  }
  return pts;
}

export function buildPitch(format: PitchFormat, lineWidthCm = 10, opts: BuildOptions = {}): PitchPlan {
  const W = format.widthM * CM_PER_M;
  const L = format.lengthM * CM_PER_M;
  const w = lineWidthCm;
  const hw = lineWidthCm / 2;
  const cx = W / 2;
  const step = opts.arcStepCm ?? 25;
  const strokes: Stroke[] = [];
  const marks: Mark[] = [];

  // Boundary: the field's outer edges are x = 0, x = W, z = 0, z = L.
  strokes.push(stroke("goal-near", "Near goal line", "line", [v2(0, hw), v2(W, hw)]));
  strokes.push(stroke("touch-b", "Touchline, B side", "line", [v2(W - hw, 0), v2(W - hw, L)]));
  strokes.push(stroke("goal-far", "Far goal line", "line", [v2(W, L - hw), v2(0, L - hw)]));
  strokes.push(stroke("touch-a", "Touchline, A side", "line", [v2(hw, L), v2(hw, 0)]));

  // Halfway line, from the inner edge of one touchline to the other. It is symmetric, so its centre sits at L/2.
  strokes.push(stroke("halfway", "Halfway line", "line", [v2(w, L / 2), v2(W - w, L / 2)]));
  marks.push({ id: "centre-mark", name: "Centre mark", at: v2(cx, L / 2) });

  // Boxes at each end. `mirror` maps a near-end z to the far end.
  const ends: Array<{ key: "near" | "far"; label: string; z: (d: number) => number }> = [
    { key: "near", label: "near", z: (d) => d },
    { key: "far", label: "far", z: (d) => L - d },
  ];

  const box = (id: string, name: string, widthM: number, depthM: number, zOf: (d: number) => number): Stroke => {
    const bw = widthM * CM_PER_M;
    const bd = depthM * CM_PER_M;
    const xl = cx - bw / 2 + hw;
    const xr = cx + bw / 2 - hw;
    return stroke(id, name, "box", [v2(xl, zOf(w)), v2(xl, zOf(bd - hw)), v2(xr, zOf(bd - hw)), v2(xr, zOf(w))]);
  };

  for (const end of ends) {
    if (format.penaltyArea) {
      strokes.push(box(`penalty-${end.key}`, `Penalty area, ${end.label} end`, format.penaltyArea.widthM, format.penaltyArea.depthM, end.z));
    }
    if (format.goalArea) {
      strokes.push(box(`goal-area-${end.key}`, `Goal area, ${end.label} end`, format.goalArea.widthM, format.goalArea.depthM, end.z));
    }
    if (format.penaltyMarkM !== null) {
      marks.push({ id: `penalty-mark-${end.key}`, name: `Penalty mark, ${end.label} end`, at: v2(cx, end.z(format.penaltyMarkM * CM_PER_M)) });
    }
    if (format.penaltyArcM !== null && format.penaltyMarkM !== null && format.penaltyArea) {
      const r = format.penaltyArcM * CM_PER_M - hw;
      const mark = format.penaltyMarkM * CM_PER_M;
      const front = format.penaltyArea.depthM * CM_PER_M;
      const gap = front - mark;
      if (r > gap) {
        const a0 = Math.acos(gap / r);
        // Near end: the arc bulges toward +z (angles around 0). Far end: toward -z (angles around pi).
        const c = v2(cx, end.z(mark));
        const pts = end.key === "near" ? arcPoints(c, r, -a0, a0, step) : arcPoints(c, r, Math.PI - a0, Math.PI + a0, step);
        strokes.push(stroke(`arc-${end.key}`, `Penalty arc, ${end.label} end`, "arc", pts));
      }
    }
  }

  if (format.centreCircleM !== null) {
    const r = format.centreCircleM * CM_PER_M - hw;
    const pts = arcPoints(v2(cx, L / 2), r, 0, 2 * Math.PI, step);
    pts[pts.length - 1] = pts[0];
    strokes.push(stroke("centre-circle", "Centre circle", "circle", pts, true));
  }

  if (format.cornerArcM !== null && opts.cornerArcs !== false) {
    const r = format.cornerArcM * CM_PER_M - hw;
    const q = Math.PI / 2;
    // Each quarter circle sits inside the field, centred on its outer corner.
    strokes.push(stroke("corner-a", "Corner arc A", "corner", arcPoints(v2(0, 0), r, 0, q, step)));
    strokes.push(stroke("corner-b", "Corner arc B", "corner", arcPoints(v2(W, 0), r, 0, -q, step)));
    strokes.push(stroke("corner-c", "Corner arc C", "corner", arcPoints(v2(W, L), r, Math.PI, Math.PI + q, step)));
    strokes.push(stroke("corner-d", "Corner arc D", "corner", arcPoints(v2(0, L), r, Math.PI, Math.PI - q, step)));
  }

  const paintedCm = strokes.reduce((s, k) => s + k.lengthCm, 0);
  return {
    format,
    lineWidthCm,
    widthCm: W,
    lengthCm: L,
    runOffCm: format.runOffM * CM_PER_M,
    strokes,
    marks,
    paintedCm,
  };
}

/** The field's outer corners, pitch-local. */
export function outerCorners(plan: PitchPlan): { A: Vec2; B: Vec2; C: Vec2; D: Vec2 } {
  return { A: v2(0, 0), B: v2(plan.widthCm, 0), C: v2(plan.widthCm, plan.lengthCm), D: v2(0, plan.lengthCm) };
}

export function strokeById(plan: PitchPlan, id: string): Stroke {
  const s = plan.strokes.find((k) => k.id === id);
  if (!s) throw new Error(`No stroke ${id}`);
  return s;
}

export function markById(plan: PitchPlan, id: string): Mark {
  const m = plan.marks.find((k) => k.id === id);
  if (!m) throw new Error(`No mark ${id}`);
  return m;
}

/** Cumulative arc lengths of a stroke's points, cached per stroke. */
const cumCache = new WeakMap<Vec2[], number[]>();
export function cumOf(points: Vec2[]): number[] {
  let c = cumCache.get(points);
  if (!c) {
    c = cumulative(points);
    cumCache.set(points, c);
  }
  return c;
}
