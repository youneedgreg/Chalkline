// Scripted walks: head poses that push a marker's wheel along a path.
//
// The Node tests and the walk simulator use these, and so can a LEAF scenario in Lens Studio: feed the
// poses to the engine in place of the camera (the pose override) and the Lens walks a whole pitch in the
// preview exactly as the tests do. Anything shown from it must be labelled a simulated walk.
//
// The wheel sits 90 cm ahead of the eyes, as with the preview's stand-in trolley. The head turns about
// the neck, NECK_CM behind the eyes, so a glance moves the eyes the way a real head turn does.

import { HeadPose } from "./ChalklineEngine";
import { Vec2, add, dist, lerp, normalize, rightOf, scale, sub } from "./ChalkMath";
import { PitchPlan } from "./PitchModel";
import { RouteStep, stepPath } from "./Route";
import { PitchFrame, toWorld } from "./SetOut";
import { NECK_CM } from "./Wheel";

export interface WalkOptions {
  speedCmPerS: number;
  dt: number;
  eyeHeightCm: number;
  /** How far ahead of the eyes the wheel sits when looking straight ahead. */
  forwardCm: number;
  /** Sideways offset of the wheel from the path at arc length s (positive = right of travel). */
  lateralCm: (s: number) => number;
  /** Where the head looks at arc length s, in degrees from the walking direction (positive = right). */
  yawDeg: (s: number) => number;
  /** Seconds to stand still where the path turns sharply, as a person does at a corner. */
  cornerPauseS: number;
}

export const WALK: WalkOptions = {
  speedCmPerS: 120,
  dt: 1 / 30,
  eyeHeightCm: 160,
  forwardCm: 90,
  lateralCm: () => 0,
  yawDeg: () => 0,
  cornerPauseS: 0.6,
};

/** `h` turned by `deg` degrees, positive to the right. */
export function turn(h: Vec2, deg: number): Vec2 {
  const a = (deg * Math.PI) / 180;
  const r = rightOf(h);
  return { x: h.x * Math.cos(a) + r.x * Math.sin(a), z: h.z * Math.cos(a) + r.z * Math.sin(a) };
}

/** Eyes at `eye`, looking along `look` and slightly down at the ground ahead. */
export function pose(eye: Vec2, look: Vec2, eyeHeightCm: number, groundY = 0): HeadPose {
  const f = { x: look.x, y: -0.3, z: look.z };
  const l = Math.hypot(f.x, f.y, f.z);
  return { position: { x: eye.x, y: groundY + eyeHeightCm, z: eye.z }, forward: { x: f.x / l, y: f.y / l, z: f.z / l } };
}

/** The head of someone pushing a wheel at `wheel` along `h`, with the head turned `yawDeg` about the neck. */
export function headFor(wheel: Vec2, h: Vec2, yawDeg: number, o: WalkOptions = WALK): HeadPose {
  const neck = sub(wheel, scale(h, o.forwardCm + NECK_CM));
  const look = turn(h, yawDeg);
  return pose(add(neck, scale(look, NECK_CM)), look, o.eyeHeightCm);
}

/** The defaults with `opts` laid over them; an option passed as undefined keeps its default. */
export function options(opts: Partial<WalkOptions> = {}): WalkOptions {
  const o: WalkOptions = { ...WALK };
  for (const [k, v] of Object.entries(opts)) if (v !== undefined) (o as unknown as Record<string, unknown>)[k] = v;
  return o;
}

/** Head poses that move the wheel along a polyline (world ground points). */
export function wheelAlong(path: Vec2[], opts: Partial<WalkOptions> = {}): HeadPose[] {
  const o = options(opts);
  const out: HeadPose[] = [];
  let s0 = 0;
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1];
    const b = path[i];
    const segLen = dist(a, b);
    if (segLen < 1e-6) continue;
    const h = normalize(sub(b, a));
    const steps = Math.max(1, Math.ceil(segLen / (o.speedCmPerS * o.dt)));
    for (let k = 1; k <= steps; k++) {
      const t = k / steps;
      const s = s0 + segLen * t;
      const wheel = add(lerp(a, b, t), scale(rightOf(h), o.lateralCm(s)));
      out.push(headFor(wheel, h, o.yawDeg(s), o));
    }
    s0 += segLen;
    // Stand and turn where the next segment bends by more than 30 degrees.
    if (i < path.length - 1) {
      const h2 = normalize(sub(path[i + 1], b));
      if (h.x * h2.x + h.z * h2.z < Math.cos(Math.PI / 6)) {
        const wheel = add(b, scale(rightOf(h), o.lateralCm(s0)));
        const n = Math.round(o.cornerPauseS / o.dt);
        for (let k = 0; k < n; k++) out.push(headFor(wheel, h2, 0, o));
      }
    }
  }
  return out;
}

/** Stand still with the wheel on `wheel`, facing `heading`, for `seconds`. */
export function standAt(wheel: Vec2, heading: Vec2, seconds: number, opts: Partial<WalkOptions> = {}): HeadPose[] {
  const o = options(opts);
  const n = Math.max(1, Math.round(seconds / o.dt));
  const out: HeadPose[] = [];
  for (let k = 0; k < n; k++) out.push(headFor(wheel, heading, 0, o));
  return out;
}

/**
 * Every head pose for walking route steps [from, to) of a set-out pitch, in world terms: approach each
 * start, settle 0.6 s facing along the line, push along it, pause 0.4 s at its end.
 */
export function routePoses(
  plan: PitchPlan,
  frame: PitchFrame,
  steps: RouteStep[],
  opts: { from?: number; to?: number; at?: Vec2; heading?: Vec2; walk?: Partial<WalkOptions> } = {},
): HeadPose[] {
  const out: HeadPose[] = [];
  let at: Vec2 = opts.at ?? toWorld(frame, { x: 0, z: 0 });
  let heading = opts.heading ?? frame.u;
  for (const st of steps.slice(opts.from ?? 0, opts.to ?? steps.length)) {
    const path = stepPath(plan, st).map((p) => toWorld(frame, p));
    if (dist(at, path[0]) > 30) {
      out.push(...wheelAlong([at, path[0]], opts.walk));
      heading = normalize(sub(path[0], at));
    }
    const first = path.length > 1 ? normalize(sub(path[1], path[0])) : heading;
    out.push(...standAt(path[0], first, 0.6, opts.walk));
    if (path.length > 1) {
      out.push(...wheelAlong(path, opts.walk));
      heading = normalize(sub(path[path.length - 1], path[path.length - 2]));
    }
    at = path[path.length - 1];
    out.push(...standAt(at, heading, 0.4, opts.walk));
  }
  return out;
}
