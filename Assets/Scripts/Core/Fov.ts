// Is a point inside the glasses' narrow view, and if not, which way should the edge arrow point?
//
// The skill pack gives the SPECS view as about 37 degrees tall by 32 degrees wide.

import { Vec3 } from "./ChalkMath";

export interface ViewCone {
  widthDeg: number;
  heightDeg: number;
}

export const SPECS_VIEW: ViewCone = { widthDeg: 32, heightDeg: 37 };

function sub3(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}

function dot3(a: Vec3, b: Vec3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

function cross3(a: Vec3, b: Vec3): Vec3 {
  return { x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x };
}

function norm3(a: Vec3): Vec3 {
  const l = Math.hypot(a.x, a.y, a.z);
  return l > 1e-9 ? { x: a.x / l, y: a.y / l, z: a.z / l } : { x: 0, y: 0, z: 0 };
}

export interface ViewPosition {
  /** Degrees right of the view centre. */
  rightDeg: number;
  /** Degrees above the view centre. */
  upDeg: number;
  /** In front of the eye at all. */
  ahead: boolean;
}

/** Where a world point sits relative to the view centre, given the eye and its forward direction (y up). */
export function viewPosition(eye: Vec3, forward: Vec3, p: Vec3): ViewPosition {
  const f = norm3(forward);
  let right = cross3(f, { x: 0, y: 1, z: 0 });
  if (Math.hypot(right.x, right.y, right.z) < 1e-6) right = { x: 1, y: 0, z: 0 };
  right = norm3(right);
  const up = norm3(cross3(right, f));
  const d = sub3(p, eye);
  const z = dot3(d, f);
  const x = dot3(d, right);
  const y = dot3(d, up);
  return {
    rightDeg: (Math.atan2(x, Math.max(z, 1e-6)) * 180) / Math.PI,
    upDeg: (Math.atan2(y, Math.max(z, 1e-6)) * 180) / Math.PI,
    ahead: z > 0,
  };
}

export function inView(eye: Vec3, forward: Vec3, p: Vec3, cone: ViewCone = SPECS_VIEW): boolean {
  const v = viewPosition(eye, forward, p);
  return v.ahead && Math.abs(v.rightDeg) <= cone.widthDeg / 2 && Math.abs(v.upDeg) <= cone.heightDeg / 2;
}

/**
 * Direction for an edge arrow, in radians on the view plane: 0 points right, pi/2 points up.
 * A point behind the wearer gets an arrow toward the shorter turn.
 */
export function edgeArrowAngle(eye: Vec3, forward: Vec3, p: Vec3): number {
  const f = norm3(forward);
  let right = cross3(f, { x: 0, y: 1, z: 0 });
  if (Math.hypot(right.x, right.y, right.z) < 1e-6) right = { x: 1, y: 0, z: 0 };
  right = norm3(right);
  const up = norm3(cross3(right, f));
  const d = sub3(p, eye);
  const x = dot3(d, right);
  const y = dot3(d, up);
  if (dot3(d, f) <= 0 && Math.abs(x) < 1e-6) return 0;
  return Math.atan2(y, x);
}
