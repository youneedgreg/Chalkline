// Two pinches set out a pitch: corner A, then any point B further along the goal line.
// The pitch lands on the side the user faces; Flip moves it to the other side.
//
// A frame maps pitch-local centimetres (x along the near goal line, z into the pitch) to world
// centimetres on the ground. Its axes are perpendicular by construction, so every corner is a right angle:
// the job a 3-4-5 triangle and a second person do by hand.

import { Vec2, add, dist, dot, length, normalize, radToDeg, rightOf, scale, sub } from "./ChalkMath";
import { PitchPlan, outerCorners } from "./PitchModel";

export interface PitchFrame {
  /** World position of corner A. */
  origin: Vec2;
  /** Unit vector along the near goal line, from A toward B. */
  u: Vec2;
  /** Unit vector into the pitch. */
  v: Vec2;
}

/** B must be at least this far from A to fix the goal line's direction well. */
export const MIN_BASELINE_CM = 200;

export class SetOutError extends Error {}

/**
 * Builds the pitch frame from the two pinched ground points.
 * `facing` is the user's ground heading at the second pinch; the pitch goes on the side it points to.
 * When the user faces along the goal line (no clear side), the pitch goes to their right.
 */
export function frameFromPinches(a: Vec2, b: Vec2, facing: Vec2 | null): PitchFrame {
  const ab = sub(b, a);
  if (length(ab) < MIN_BASELINE_CM) {
    throw new SetOutError(`Walk at least ${MIN_BASELINE_CM / 100} m along the goal line before the second pinch`);
  }
  const u = normalize(ab);
  const right = rightOf(u);
  let v = right;
  if (facing) {
    const side = dot(normalize(facing), right);
    if (side < -0.25) v = scale(right, -1);
  }
  return { origin: a, u, v };
}

/**
 * True when the pitch lies to the left of the goal line as walked from A to B. Pitch-local "right of
 * travel" is then world left, so anything said to the wearer about left and right must be swapped.
 */
export function isMirrored(f: PitchFrame): boolean {
  return dot(f.v, rightOf(f.u)) < 0;
}

/** The same pitch on the other side of the goal line. */
export function flipped(f: PitchFrame): PitchFrame {
  return { origin: f.origin, u: f.u, v: scale(f.v, -1) };
}

export function toWorld(f: PitchFrame, p: Vec2): Vec2 {
  return add(f.origin, add(scale(f.u, p.x), scale(f.v, p.z)));
}

export function toLocal(f: PitchFrame, w: Vec2): Vec2 {
  const d = sub(w, f.origin);
  return { x: dot(d, f.u), z: dot(d, f.v) };
}

/** A local direction in world terms. */
export function dirToWorld(f: PitchFrame, d: Vec2): Vec2 {
  return add(scale(f.u, d.x), scale(f.v, d.z));
}

export function dirToLocal(f: PitchFrame, d: Vec2): Vec2 {
  return { x: dot(d, f.u), z: dot(d, f.v) };
}

export interface CornerCheck {
  /** Interior angle at A, B, C and D, degrees. */
  anglesDeg: number[];
  /** Diagonals A-C and B-D, centimetres. Equal diagonals mean a true rectangle. */
  diagonalsCm: number[];
}

/** Measures the set-out pitch in world space, the way a groundsman checks diagonals. */
export function checkCorners(f: PitchFrame, plan: PitchPlan): CornerCheck {
  const c = outerCorners(plan);
  const A = toWorld(f, c.A);
  const B = toWorld(f, c.B);
  const C = toWorld(f, c.C);
  const D = toWorld(f, c.D);
  const angle = (prev: Vec2, at: Vec2, next: Vec2): number => {
    const a = normalize(sub(prev, at));
    const b = normalize(sub(next, at));
    return radToDeg(Math.acos(Math.max(-1, Math.min(1, dot(a, b)))));
  };
  return {
    anglesDeg: [angle(D, A, B), angle(A, B, C), angle(B, C, D), angle(C, D, A)],
    diagonalsCm: [dist(A, C), dist(B, D)],
  };
}

/**
 * Re-anchors the pitch when the user pinches a corner flag they have reached.
 * One observed corner corrects position; two correct position and direction.
 * Drift on real glasses is unproven; this is how Chalkline bounds it.
 */
export function reanchor(f: PitchFrame, local: Vec2[], observed: Vec2[]): PitchFrame {
  if (local.length !== observed.length || local.length === 0) throw new Error("reanchor needs matching points");
  if (local.length === 1) {
    const predicted = toWorld(f, local[0]);
    const shift = sub(observed[0], predicted);
    return { origin: add(f.origin, shift), u: f.u, v: f.v };
  }
  // Two points: keep the frame rigid (no scale), rotate so the local segment matches the observed one.
  const l0 = local[0];
  const l1 = local[1];
  const w0 = observed[0];
  const w1 = observed[1];
  const predictedDir = normalize(dirToWorld(f, sub(l1, l0)));
  const observedDir = normalize(sub(w1, w0));
  const cos = dot(predictedDir, observedDir);
  const sin = predictedDir.x * observedDir.z - predictedDir.z * observedDir.x;
  const rot = (d: Vec2): Vec2 => ({ x: d.x * cos - d.z * sin, z: d.x * sin + d.z * cos });
  const u = normalize(rot(f.u));
  const v = normalize(rot(f.v));
  // Place the midpoint of the two local points on the midpoint of the observations.
  const midLocal = scale(add(l0, l1), 0.5);
  const midWorld = scale(add(w0, w1), 0.5);
  const offset = add(scale(u, midLocal.x), scale(v, midLocal.z));
  return { origin: sub(midWorld, offset), u, v };
}
