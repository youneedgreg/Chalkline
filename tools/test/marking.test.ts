import { describe, expect, it } from "vitest";
import { FORMATS } from "../../Assets/Scripts/Core/Formats";
import { buildPitch } from "../../Assets/Scripts/Core/PitchModel";
import { MarkingSession, MarkingFrame } from "../../Assets/Scripts/Core/Marking";
import { planRoute, stepPath, RoutePlan } from "../../Assets/Scripts/Core/Route";
import { ViewPolicy, metresText } from "../../Assets/Scripts/Core/ViewPolicy";
import { Vec2, add, lerp, normalize, rightOf, scale, sub, dist } from "../../Assets/Scripts/Core/ChalkMath";
import { edgeArrowAngle, inView, viewPosition } from "../../Assets/Scripts/Core/Fov";

const DT = 1 / 30;
const plan = buildPitch(FORMATS["5v5"], 10);

/** A one-line route: just the near goal line, walked from x = 0. */
function goalLineRoute(): RoutePlan {
  return { steps: [{ kind: "stroke", id: "goal-near", reversed: false, startIndex: 0 }], paintedCm: 2700, liftedCm: 0 };
}

/** Wheel positions (no smoothing) along a straight segment, with a sideways offset in cm. */
function along(a: Vec2, b: Vec2, speed: number, lateral: (t: number) => number): Vec2[] {
  const n = Math.ceil(dist(a, b) / (speed * DT));
  const h = normalize(sub(b, a));
  const out: Vec2[] = [];
  for (let k = 1; k <= n; k++) {
    const t = k / n;
    out.push(add(lerp(a, b, t), scale(rightOf(h), lateral(t * dist(a, b)))));
  }
  return out;
}

describe("marking a line", () => {
  it("starts only when the wheel reaches the line's start", () => {
    const m = new MarkingSession(plan, goalLineRoute());
    expect(m.step({ x: -200, z: 5 }, DT).phase).toBe("approach");
    expect(m.step({ x: -40, z: 5 }, DT).phase).toBe("approach");
    expect(m.step({ x: -20, z: 5 }, DT).phase).toBe("marking");
  });

  it("nudges to the correct side after 0.5 s past 5 cm, and clears inside 3 cm", () => {
    const m = new MarkingSession(plan, goalLineRoute());
    m.step({ x: 0, z: 5 }, DT);
    // The line runs +x; right of travel is +z. 8 cm to the right means steer left.
    const frames: MarkingFrame[] = [];
    for (const w of along({ x: 0, z: 5 }, { x: 1200, z: 5 }, 120, (s) => (s > 200 ? 8 : 0))) frames.push(m.step(w, DT));
    const firstOff = frames.findIndex((f) => f.lateralCm > 5);
    const firstNudge = frames.findIndex((f) => f.nudge !== null);
    expect(frames[firstNudge].nudge).toBe("left");
    expect((firstNudge - firstOff) * DT).toBeGreaterThanOrEqual(0.5 - DT);
    expect((firstNudge - firstOff) * DT).toBeLessThanOrEqual(0.5 + DT);

    // 4 cm off is inside the hysteresis band: the nudge stays.
    let f = m.step({ x: 1210, z: 5 + 4 }, DT);
    expect(f.nudge).toBe("left");
    // Back inside 3 cm: it clears.
    f = m.step({ x: 1220, z: 5 + 2 }, DT);
    expect(f.nudge).toBeNull();
    // The other side steers right.
    for (const w of along({ x: 1220, z: 5 }, { x: 2000, z: 5 }, 120, () => -9)) f = m.step(w, DT);
    expect(f.nudge).toBe("right");
  });

  it("shows no nudge while the wearer lines up on the first 30 cm", () => {
    const m = new MarkingSession(plan, goalLineRoute());
    const frames: MarkingFrame[] = [];
    // 8 cm right of the line from the very start.
    for (let x = 0; x <= 200; x += 4) frames.push(m.step({ x, z: 5 + 8 }, DT));
    const first = frames.findIndex((f) => f.nudge !== null);
    expect(frames.slice(0, first).every((f) => f.nudge === null)).toBe(true);
    // Lining up ends at 30 cm; then the usual half second at 4 cm a frame: about 90 cm in all.
    expect(frames[first].progressCm).toBeGreaterThanOrEqual(30 + 0.5 * 120 - 4);
    expect(frames[first].progressCm).toBeLessThanOrEqual(30 + 0.5 * 120 + 8);
    expect(frames[first].nudge).toBe("left");
  });

  it("does not count progress while the wheel is off the line", () => {
    const m = new MarkingSession(plan, goalLineRoute());
    m.step({ x: 0, z: 5 }, DT);
    let f = m.step({ x: 300, z: 5 }, DT);
    expect(f.progressCm).toBeCloseTo(300, 6);
    f = m.step({ x: 900, z: 5 + 120 }, DT);
    expect(f.progressCm).toBeCloseTo(300, 6);
    f = m.step({ x: 600, z: 5 }, DT);
    expect(f.progressCm).toBeCloseTo(600, 6);
  });

  it("finishes the line 20 cm from its end and reports the drift", () => {
    const m = new MarkingSession(plan, goalLineRoute());
    m.step({ x: 0, z: 5 }, DT);
    let f: MarkingFrame | null = null;
    for (const w of along({ x: 0, z: 5 }, { x: 2700, z: 5 }, 120, () => 2)) f = m.step(w, DT);
    expect(f?.phase).toBe("done");
    const s = m.stats();
    expect(s.strokesDone).toBe(1);
    expect(s.meanAbsLateralCm).toBeCloseTo(2, 6);
    expect(s.maxAbsLateralCm).toBeCloseTo(2, 6);
    expect(s.p95AbsLateralCm).toBeCloseTo(2, 6);
    expect(s.withinTolerancePct).toBe(100);
    expect(s.paintedCm).toBeGreaterThan(2680 - 1);
  });

  it("picks the line up again after a tracking gap, and reports the stretch to check", () => {
    const m = new MarkingSession(plan, goalLineRoute());
    m.step({ x: 0, z: 5 }, DT);
    for (let x = 4; x <= 600; x += 4) m.step({ x, z: 5 }, DT);
    // Tracking drops out; the wheel is next seen 9 m further on, back on the line.
    let f = m.step({ x: 1500, z: 5 + 3 }, DT);
    expect(f.phase).toBe("marking");
    expect(f.progressCm).toBeCloseTo(1500, 6);
    for (let x = 1504; x <= 2700; x += 4) f = m.step({ x, z: 5 }, DT);
    expect(f.phase).toBe("done");
    const s = m.stats();
    expect(s.gaps).toEqual([{ id: "goal-near", fromCm: 600, toCm: 1500 }]);
    expect(s.gapCm).toBeCloseTo(900, 6);
    // The skipped 9 m is not counted as marked.
    expect(s.paintedCm).toBeCloseTo(2680 - 900, 6);
  });

  it("reports what share of the paint is inside the 5 cm tolerance", () => {
    const m = new MarkingSession(plan, goalLineRoute());
    m.step({ x: 0, z: 5 }, DT);
    // 20 m on the line, then 6.6 m held 7 cm off it: three quarters inside tolerance.
    for (let x = 4; x <= 2000; x += 4) m.step({ x, z: 5 }, DT);
    for (let x = 2004; x <= 2700; x += 4) m.step({ x, z: 5 + 7 }, DT);
    const s = m.stats();
    expect(s.withinTolerancePct).toBeCloseTo((100 * 2000) / 2680, 0);
    expect(s.p95AbsLateralCm).toBe(7);
  });

  it("records a sudden jump along the line as a gap, not as marking", () => {
    const m = new MarkingSession(plan, goalLineRoute());
    m.step({ x: 0, z: 5 }, DT);
    for (let x = 4; x <= 600; x += 4) m.step({ x, z: 5 }, DT);
    // 2 m in one frame (60 m/s): inside the projection window, but nobody pushes a marker that fast.
    m.step({ x: 800, z: 5 }, DT);
    // Two jumps in a row make one gap.
    m.step({ x: 900, z: 5 }, DT);
    for (let x = 904; x <= 1000; x += 4) m.step({ x, z: 5 }, DT);
    const s = m.stats();
    expect(s.gaps).toEqual([{ id: "goal-near", fromCm: 600, toCm: 900 }]);
    expect(s.paintedCm).toBeCloseTo(600 + 100, 6);
  });

  it("does not jump ahead when the wheel is off to the side of a later stretch", () => {
    const m = new MarkingSession(plan, goalLineRoute());
    m.step({ x: 0, z: 5 }, DT);
    const f = m.step({ x: 1500, z: 5 + 60 }, DT);
    expect(f.progressCm).toBe(0);
    expect(m.stats().gaps).toEqual([]);
  });

  it("marks a spot when the wheel reaches it", () => {
    const route: RoutePlan = { steps: [{ kind: "mark", id: "centre-mark", reversed: false, startIndex: 0 }], paintedCm: 0, liftedCm: 0 };
    const m = new MarkingSession(plan, route);
    expect(m.step({ x: 1350, z: 1800 }, DT).phase).toBe("approach");
    const f = m.step({ x: 1350, z: 1835 }, DT);
    expect(f.finished).toBe("centre-mark");
    expect(f.phase).toBe("done");
    expect(m.stats().marksDone).toBe(1);
  });

  it("walks a whole 5v5 route without skipping a step", () => {
    const route = planRoute(plan, { x: 0, z: 0 });
    const m = new MarkingSession(plan, route);
    let at: Vec2 = { x: 0, z: 0 };
    for (const st of route.steps) {
      const path = stepPath(plan, st);
      for (const w of along(at, path[0], 150, () => 0)) m.step(w, DT);
      for (let i = 1; i < path.length; i++) for (const w of along(path[i - 1], path[i], 120, () => 0)) m.step(w, DT);
      at = path[path.length - 1];
      for (let k = 0; k < 3; k++) m.step(at, DT);
    }
    const s = m.stats();
    expect(s.strokesDone).toBe(s.strokesTotal);
    expect(s.marksDone).toBe(s.marksTotal);
    expect(m.doneIds()).toEqual(route.steps.map((st) => st.id));
    expect(s.paintedCm).toBeGreaterThan(plan.paintedCm - 20 * s.strokesTotal);
    // Each approach stops counting as lifted once the wheel is within 30 cm of the start.
    expect(Math.abs(s.liftedCm - route.liftedCm)).toBeLessThanOrEqual(30 * route.steps.length);
  });
});

describe("corner arcs", () => {
  const p11 = buildPitch(FORMATS["11v11"], 10);
  const route: RoutePlan = { steps: [{ kind: "stroke", id: "corner-a", reversed: false, startIndex: 0 }], paintedCm: 0, liftedCm: 0 };
  const arc = stepPath(p11, route.steps[0]);

  it("follows a 1 m corner arc by eye: no nudge, no drift score, finished at its far end", () => {
    const m = new MarkingSession(p11, route);
    expect(m.step(arc[0], DT).phase).toBe("marking");
    // Wobble 15 cm off the arc on the way round: still no nudge.
    let f = m.step({ x: arc[2].x + 15, z: arc[2].z }, DT);
    expect(f.byEye).toBe(true);
    expect(f.nudge).toBeNull();
    expect(f.lateralCm).toBe(0);
    for (let i = 3; i < arc.length; i++) f = m.step(arc[i], DT);
    expect(f.phase).toBe("done");
    const s = m.stats();
    expect(s.results[0]).toMatchObject({ id: "corner-a", byEye: true, meanAbsLateralCm: 0 });
    expect(s.paintedCm).toBeCloseTo(Math.PI / 2 * 95, 0);
  });
});

describe("what shows when", () => {
  it("shows the whole pitch far from the next line, and only the stretch ahead on a line", () => {
    const route = goalLineRoute();
    const m = new MarkingSession(plan, route);
    const v = new ViewPolicy();
    let f = m.step({ x: -1500, z: 5 }, DT);
    expect(v.step(f, { x: -1500, z: 5 }, DT).showWholePitch).toBe(true);
    f = m.step({ x: -300, z: 5 }, DT);
    let s = v.step(f, { x: -300, z: 5 }, DT);
    expect(s.showWholePitch).toBe(false);
    expect(s.showNextPath).toBe(true);
    expect(s.showStartRing).toBe(true);
    m.step({ x: 0, z: 5 }, DT);
    for (let x = 4; x <= 400; x += 4) s = v.step((f = m.step({ x, z: 5 }, DT)), { x, z: 5 }, DT);
    expect(f.progressCm).toBeCloseTo(400, 6);
    expect(s.showWholePitch).toBe(false);
    expect(s.liveFromCm).toBeCloseTo(400, 6);
    expect((s.liveToCm ?? 0) - (s.liveFromCm ?? 0)).toBeCloseTo(800, 6);
    expect(s.metresLeft).toBe("23 m");
  });

  it("brings the whole pitch back after standing still for 3 s", () => {
    const m = new MarkingSession(plan, goalLineRoute());
    const v = new ViewPolicy();
    m.step({ x: 0, z: 5 }, DT);
    let shown = false;
    for (let k = 0; k < Math.round(3.1 / DT); k++) shown = v.step(m.step({ x: 500, z: 5 }, DT), { x: 500, z: 5 }, DT).showWholePitch;
    expect(shown).toBe(true);
  });

  it("writes metres left with one decimal under 10 m", () => {
    expect(metresText(2300)).toBe("23 m");
    expect(metresText(450)).toBe("4.5 m");
  });
});

describe("field of view", () => {
  const eye = { x: 0, y: 160, z: 0 };
  const ahead = { x: 0, y: 0, z: -1 };

  it("sees a point straight ahead and misses one 20 degrees to the side (view is 32 degrees wide)", () => {
    expect(inView(eye, ahead, { x: 0, y: 160, z: -500 })).toBe(true);
    const side = Math.tan((20 * Math.PI) / 180) * 500;
    expect(inView(eye, ahead, { x: side, y: 160, z: -500 })).toBe(false);
    expect(viewPosition(eye, ahead, { x: side, y: 160, z: -500 }).rightDeg).toBeCloseTo(20, 6);
  });

  it("points the edge arrow toward the target", () => {
    expect(edgeArrowAngle(eye, ahead, { x: 500, y: 160, z: -10 })).toBeCloseTo(0, 1);
    expect(edgeArrowAngle(eye, ahead, { x: -500, y: 160, z: -10 })).toBeCloseTo(Math.PI, 1);
    // Ground below and ahead: the arrow points down.
    expect(edgeArrowAngle(eye, ahead, { x: 0, y: 0, z: -100 })).toBeCloseTo(-Math.PI / 2, 6);
  });
});
