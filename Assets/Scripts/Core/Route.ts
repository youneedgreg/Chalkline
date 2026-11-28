// The order to mark a pitch in, chosen to cut the walking done with the marker lifted.
//
// Each line can be walked either way, a circle can start anywhere, and spots are single points.
// The planner builds a greedy route from the starting corner, then improves it with direction flips,
// segment reversals (2-opt) and single moves until nothing shortens the lifted walk.
// `guideOrderRoute` is the baseline: the order the AYSO field-setup guide lists the lines in,
// each walked from its nearer end.

import { Vec2, dist } from "./ChalkMath";
import { PitchPlan, markById, strokeById } from "./PitchModel";

export type StepKind = "stroke" | "mark";

export interface RouteStep {
  kind: StepKind;
  id: string;
  /** Walk an open stroke from its last point to its first. */
  reversed: boolean;
  /** Where a closed stroke (a circle) starts, as an index into its points. */
  startIndex: number;
}

export interface RoutePlan {
  steps: RouteStep[];
  /** Length painted with the marker down. */
  paintedCm: number;
  /** Length walked with the marker lifted, from the start point through every gap between steps. */
  liftedCm: number;
}

/** The wheel path for one step, in walking order. A mark is a one-point path. */
export function stepPath(plan: PitchPlan, step: RouteStep): Vec2[] {
  if (step.kind === "mark") return [markById(plan, step.id).at];
  const s = strokeById(plan, step.id);
  if (s.closed) {
    // points[last] repeats points[0]; rotate the open ring so it starts at startIndex, then close it again.
    const ring = s.points.slice(0, s.points.length - 1);
    const k = ((step.startIndex % ring.length) + ring.length) % ring.length;
    const rotated = ring.slice(k).concat(ring.slice(0, k));
    if (step.reversed) rotated.reverse();
    rotated.push(rotated[0]);
    return rotated;
  }
  return step.reversed ? s.points.slice().reverse() : s.points.slice();
}

function entryOf(plan: PitchPlan, step: RouteStep): Vec2 {
  const p = stepPath(plan, step);
  return p[0];
}

function exitOf(plan: PitchPlan, step: RouteStep): Vec2 {
  const p = stepPath(plan, step);
  return p[p.length - 1];
}

/** For a closed stroke, the vertex nearest `from`; open strokes keep their index. */
function nearestStart(plan: PitchPlan, step: RouteStep, from: Vec2): RouteStep {
  if (step.kind !== "stroke") return step;
  const s = strokeById(plan, step.id);
  if (!s.closed) return step;
  let best = 0;
  let bestD = Infinity;
  for (let i = 0; i < s.points.length - 1; i++) {
    const d = dist(s.points[i], from);
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  }
  return { ...step, startIndex: best };
}

/** Sets each circle's start to the vertex nearest the previous step's exit. */
export function settleStarts(plan: PitchPlan, steps: RouteStep[], start: Vec2): RouteStep[] {
  const out: RouteStep[] = [];
  let at = start;
  for (const st of steps) {
    const s = nearestStart(plan, st, at);
    out.push(s);
    at = exitOf(plan, s);
  }
  return out;
}

export function liftedCm(plan: PitchPlan, steps: RouteStep[], start: Vec2): number {
  let total = 0;
  let at = start;
  for (const st of steps) {
    total += dist(at, entryOf(plan, st));
    at = exitOf(plan, st);
  }
  return total;
}

function cost(plan: PitchPlan, steps: RouteStep[], start: Vec2): number {
  return liftedCm(plan, settleStarts(plan, steps, start), start);
}

function allSteps(plan: PitchPlan): RouteStep[] {
  const strokes: RouteStep[] = plan.strokes.map((s) => ({ kind: "stroke" as StepKind, id: s.id, reversed: false, startIndex: 0 }));
  const marks: RouteStep[] = plan.marks.map((m) => ({ kind: "mark" as StepKind, id: m.id, reversed: false, startIndex: 0 }));
  return strokes.concat(marks);
}

function isFlippable(plan: PitchPlan, st: RouteStep): boolean {
  return st.kind === "stroke" && !strokeById(plan, st.id).closed;
}

function finish(plan: PitchPlan, steps: RouteStep[], start: Vec2): RoutePlan {
  const settled = settleStarts(plan, steps, start);
  return { steps: settled, paintedCm: plan.paintedCm, liftedCm: liftedCm(plan, settled, start) };
}

export function planRoute(plan: PitchPlan, start: Vec2): RoutePlan {
  // Greedy: always go to the nearest entry point still to mark.
  const remaining = allSteps(plan);
  let steps: RouteStep[] = [];
  let at = start;
  while (remaining.length > 0) {
    let bestI = 0;
    let bestStep = remaining[0];
    let bestD = Infinity;
    for (let i = 0; i < remaining.length; i++) {
      const options: RouteStep[] = [remaining[i]];
      if (isFlippable(plan, remaining[i])) options.push({ ...remaining[i], reversed: true });
      for (const o of options) {
        const settled = nearestStart(plan, o, at);
        const d = dist(at, entryOf(plan, settled));
        if (d < bestD - 1e-9) {
          bestD = d;
          bestI = i;
          bestStep = settled;
        }
      }
    }
    steps.push(bestStep);
    at = exitOf(plan, bestStep);
    remaining.splice(bestI, 1);
  }

  // Improve until no move shortens the lifted walk.
  let best = cost(plan, steps, start);
  for (let pass = 0; pass < 50; pass++) {
    let improved = false;

    for (let i = 0; i < steps.length; i++) {
      if (!isFlippable(plan, steps[i])) continue;
      const trial = steps.slice();
      trial[i] = { ...trial[i], reversed: !trial[i].reversed };
      const c = cost(plan, trial, start);
      if (c < best - 1e-6) {
        steps = trial;
        best = c;
        improved = true;
      }
    }

    for (let i = 0; i < steps.length - 1; i++) {
      for (let j = i + 1; j < steps.length; j++) {
        const mid = steps.slice(i, j + 1).reverse().map((st) => (isFlippable(plan, st) ? { ...st, reversed: !st.reversed } : st));
        const trial = steps.slice(0, i).concat(mid, steps.slice(j + 1));
        const c = cost(plan, trial, start);
        if (c < best - 1e-6) {
          steps = trial;
          best = c;
          improved = true;
        }
      }
    }

    for (let i = 0; i < steps.length; i++) {
      for (let j = 0; j < steps.length; j++) {
        if (i === j) continue;
        const trial = steps.slice();
        const [moved] = trial.splice(i, 1);
        trial.splice(j, 0, moved);
        const c = cost(plan, trial, start);
        if (c < best - 1e-6) {
          steps = trial;
          best = c;
          improved = true;
        }
      }
    }

    if (!improved) break;
  }
  return finish(plan, steps, start);
}

/** The AYSO field-setup order, each line walked from whichever end is nearer. */
export const GUIDE_ORDER: string[] = [
  "goal-near",
  "goal-far",
  "touch-a",
  "touch-b",
  "halfway",
  "centre-mark",
  "centre-circle",
  "goal-area-near",
  "goal-area-far",
  "penalty-near",
  "penalty-far",
  "penalty-mark-near",
  "penalty-mark-far",
  "arc-near",
  "arc-far",
  "corner-a",
  "corner-b",
  "corner-c",
  "corner-d",
];

export function guideOrderRoute(plan: PitchPlan, start: Vec2): RoutePlan {
  const byId = new Map<string, RouteStep>();
  for (const st of allSteps(plan)) byId.set(st.id, st);
  const steps: RouteStep[] = [];
  let at = start;
  for (const id of GUIDE_ORDER) {
    const st = byId.get(id);
    if (!st) continue;
    const options: RouteStep[] = [st];
    if (isFlippable(plan, st)) options.push({ ...st, reversed: true });
    let pick = nearestStart(plan, options[0], at);
    for (const o of options) {
      const s = nearestStart(plan, o, at);
      if (dist(at, entryOf(plan, s)) < dist(at, entryOf(plan, pick))) pick = s;
    }
    steps.push(pick);
    at = exitOf(plan, pick);
  }
  return finish(plan, steps, start);
}
