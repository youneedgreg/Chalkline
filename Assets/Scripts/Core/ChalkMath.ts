// Plain maths for Chalkline. No Lens Studio dependency: the same file runs in the Lens and in the Node tests.
//
// Units: centimetres, the Lens Studio world unit. The ground is the x-z plane (y is up).
// A heading is a unit vector on the ground. Facing -z (the Lens Studio camera's default) is heading (0, -1).

export interface Vec2 {
  x: number;
  z: number;
}

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export const CM_PER_M = 100;

export function v2(x: number, z: number): Vec2 {
  return { x, z };
}

export function add(a: Vec2, b: Vec2): Vec2 {
  return { x: a.x + b.x, z: a.z + b.z };
}

export function sub(a: Vec2, b: Vec2): Vec2 {
  return { x: a.x - b.x, z: a.z - b.z };
}

export function scale(a: Vec2, k: number): Vec2 {
  return { x: a.x * k, z: a.z * k };
}

export function dot(a: Vec2, b: Vec2): number {
  return a.x * b.x + a.z * b.z;
}

export function length(a: Vec2): number {
  return Math.hypot(a.x, a.z);
}

export function dist(a: Vec2, b: Vec2): number {
  return Math.hypot(a.x - b.x, a.z - b.z);
}

export function normalize(a: Vec2): Vec2 {
  const l = length(a);
  return l > 1e-9 ? { x: a.x / l, z: a.z / l } : { x: 0, z: 0 };
}

export function lerp(a: Vec2, b: Vec2, t: number): Vec2 {
  return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t };
}

export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/** The direction 90 degrees to the right of a heading, for someone standing upright (y up). */
export function rightOf(h: Vec2): Vec2 {
  return { x: -h.z, z: h.x };
}

/** Heading of a yaw angle in radians. Yaw 0 faces -z; positive yaw turns left (counter-clockwise seen from above). */
export function headingOfYaw(yaw: number): Vec2 {
  return { x: -Math.sin(yaw), z: -Math.cos(yaw) };
}

export function yawOfHeading(h: Vec2): number {
  return Math.atan2(-h.x, -h.z);
}

/** Ground heading of a 3D forward vector, or null when looking straight up or down. */
export function groundHeading(forward: Vec3): Vec2 | null {
  const g = { x: forward.x, z: forward.z };
  return length(g) < 1e-3 ? null : normalize(g);
}

export function degToRad(d: number): number {
  return (d * Math.PI) / 180;
}

export function radToDeg(r: number): number {
  return (r * 180) / Math.PI;
}

/** Signed distance of p from the directed line a->b: positive when p lies to the right of travel. */
export function lateralOffset(p: Vec2, a: Vec2, b: Vec2): number {
  const d = normalize(sub(b, a));
  return dot(sub(p, a), rightOf(d));
}

export function polylineLength(pts: Vec2[]): number {
  let s = 0;
  for (let i = 1; i < pts.length; i++) s += dist(pts[i - 1], pts[i]);
  return s;
}

/** Cumulative length at each vertex: cum[0] = 0, cum[n-1] = total length. */
export function cumulative(pts: Vec2[]): number[] {
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + dist(pts[i - 1], pts[i]));
  return cum;
}

/** The point at arc length s along a polyline (clamped to its ends). */
export function pointAt(pts: Vec2[], cum: number[], s: number): Vec2 {
  if (s <= 0) return pts[0];
  const total = cum[cum.length - 1];
  if (s >= total) return pts[pts.length - 1];
  let i = 1;
  while (i < cum.length - 1 && cum[i] < s) i++;
  const seg = cum[i] - cum[i - 1];
  const t = seg > 0 ? (s - cum[i - 1]) / seg : 0;
  return lerp(pts[i - 1], pts[i], t);
}

/** The part of a polyline between arc lengths s0 and s1. */
export function slice(pts: Vec2[], cum: number[], s0: number, s1: number): Vec2[] {
  const a = clamp(Math.min(s0, s1), 0, cum[cum.length - 1]);
  const b = clamp(Math.max(s0, s1), 0, cum[cum.length - 1]);
  const out: Vec2[] = [pointAt(pts, cum, a)];
  for (let i = 1; i < pts.length - 1; i++) if (cum[i] > a && cum[i] < b) out.push(pts[i]);
  out.push(pointAt(pts, cum, b));
  return out;
}

export interface Projection {
  /** Arc length of the closest point. */
  s: number;
  /** Signed distance from the path: positive when the point is right of travel. */
  lateral: number;
  /** Unsigned distance from the path. */
  distance: number;
  point: Vec2;
  segment: number;
}

/**
 * Closest point on a polyline to p, searching only segments that overlap arc lengths [sMin, sMax].
 * The window stops the projection jumping to another part of the path (a circle's far side, a box's other leg).
 */
export function project(pts: Vec2[], cum: number[], p: Vec2, sMin = -Infinity, sMax = Infinity): Projection {
  let best: Projection | null = null;
  for (let i = 1; i < pts.length; i++) {
    if (cum[i] < sMin || cum[i - 1] > sMax) continue;
    const a = pts[i - 1];
    const b = pts[i];
    const ab = sub(b, a);
    const len2 = dot(ab, ab);
    let t = len2 > 0 ? dot(sub(p, a), ab) / len2 : 0;
    t = clamp(t, 0, 1);
    const s = cum[i - 1] + t * (cum[i] - cum[i - 1]);
    if (s < sMin - 1e-6 || s > sMax + 1e-6) {
      // Clamp the candidate into the window along this segment.
      const sc = clamp(s, sMin, sMax);
      const seg = cum[i] - cum[i - 1];
      t = seg > 0 ? (sc - cum[i - 1]) / seg : 0;
    }
    const q = lerp(a, b, t);
    const d = dist(p, q);
    if (best === null || d < best.distance) {
      const lat = len2 > 0 ? dot(sub(p, q), rightOf(normalize(ab))) : 0;
      best = { s: cum[i - 1] + t * (cum[i] - cum[i - 1]), lateral: lat, distance: d, point: q, segment: i - 1 };
    }
  }
  if (best === null) {
    return { s: 0, lateral: 0, distance: dist(p, pts[0]), point: pts[0], segment: 0 };
  }
  return best;
}
