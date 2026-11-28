// The six done criteria from the roadmap, run through the same engine the Lens uses, plus the cases
// that would trip it up on a real field: glances, tracking jumps, tight corners, drifted corners.
// The LEAF scenarios in the Lens check the same six criteria in the Lens Studio preview.

import { describe, expect, it } from "vitest";
import { ChalklineEngine, EngineConfig, EngineFrame, HeadPose } from "../../Assets/Scripts/Core/ChalklineEngine";
import { Vec2, add, dist, normalize, scale, sub } from "../../Assets/Scripts/Core/ChalkMath";
import { FormatId } from "../../Assets/Scripts/Core/Formats";
import { inView } from "../../Assets/Scripts/Core/Fov";
import { stepPath } from "../../Assets/Scripts/Core/Route";
import { toWorld } from "../../Assets/Scripts/Core/SetOut";
import { DEFAULT_HEADING, DEFAULT_WHEEL } from "../../Assets/Scripts/Core/Wheel";
import { headFor, pose, standAt, wheelAlong } from "./walker";

const DT = 1 / 30;
const EAST = { x: 1, z: 0 };
const NORTH = { x: 0, z: -1 };
const SOUTH = { x: 0, z: 1 };

/**
 * Select a format, pinch A at the origin, walk 6 m east along the goal line, face the side the pitch
 * should go on (north by default: the wearer's left, so a mirrored frame), pinch B.
 */
function setOut(facing: Vec2 = NORTH, format: FormatId = "5v5", cfg: Partial<EngineConfig> = {}): ChalklineEngine {
  const e = new ChalklineEngine(cfg);
  e.selectFormat(format);
  e.pinchGround({ x: 0, y: 0, z: 0 }, pose({ x: 0, z: -60 * facing.z }, facing, 160));
  e.pinchGround({ x: 600, y: 0, z: 0 }, pose({ x: 600, z: -60 * facing.z }, facing, 160));
  return e;
}

/** Calibrate with the wheel on corner A, the wearer behind it facing east. */
function calibrate(e: ChalklineEngine): void {
  e.confirmCheck();
  e.pinchGround({ x: 0, y: 0, z: 0 }, headFor({ x: 0, z: 0 }, EAST, 0));
}

function run(e: ChalklineEngine, poses: HeadPose[]): EngineFrame[] {
  return poses.map((p) => e.step(p, DT));
}

interface RouteWalk {
  lateral?: (s: number) => number;
  yawDeg?: (s: number) => number;
  from?: number;
  to?: number;
  at?: Vec2;
  heading?: Vec2;
}

/** Walk route steps [from, to): approach each start, settle, follow the line, pause at its end. */
function walkRoute(e: ChalklineEngine, w: RouteWalk = {}): EngineFrame[] {
  const plan = e.pitchPlan!;
  const f = e.pitchFrame!;
  const steps = e.routePlan!.steps;
  const frames: EngineFrame[] = [];
  let at: Vec2 = w.at ?? toWorld(f, { x: 0, z: 0 });
  let heading = w.heading ?? EAST;
  for (const st of steps.slice(w.from ?? 0, w.to ?? steps.length)) {
    const path = stepPath(plan, st).map((p) => toWorld(f, p));
    if (dist(at, path[0]) > 30) {
      frames.push(...run(e, wheelAlong([at, path[0]])));
      heading = normalize(sub(path[0], at));
    }
    const first = path.length > 1 ? normalize(sub(path[1], path[0])) : heading;
    frames.push(...run(e, standAt(path[0], first, 0.6)));
    if (path.length > 1) {
      frames.push(...run(e, wheelAlong(path, { lateralCm: w.lateral, yawDeg: w.yawDeg })));
      heading = normalize(sub(path[path.length - 1], path[path.length - 2]));
    }
    at = path[path.length - 1];
    frames.push(...run(e, standAt(at, heading, 0.4)));
  }
  return frames;
}

/** The first route step's wheel path in world terms, and its direction. */
function firstLine(e: ChalklineEngine): { path: Vec2[]; dir: Vec2 } {
  const path = stepPath(e.pitchPlan!, e.routePlan!.steps[0]).map((p) => toWorld(e.pitchFrame!, p));
  return { path, dir: normalize(sub(path[1], path[0])) };
}

describe("done criterion 1: two pinches set out a square 37 x 27 m pitch", () => {
  it("makes every corner 90 degrees within 0.1 and the diagonals equal within 1 cm", () => {
    const e = setOut();
    expect(e.currentMode).toBe("check");
    const f = e.step(pose({ x: 600, z: 60 }, NORTH, 160), DT);
    expect(f.checks).not.toBeNull();
    for (const a of f.checks!.anglesDeg) expect(Math.abs(a - 90)).toBeLessThan(0.1);
    const [d1, d2] = f.checks!.diagonalsCm;
    expect(Math.abs(d1 - d2)).toBeLessThan(1);
    expect(d1).toBeCloseTo(Math.hypot(3700, 2700), 3);
    expect(f.showWholePitch).toBe(true);
    // Facing north at the second pinch put the pitch on the north side (-z).
    expect(e.pitchFrame!.v.z).toBeCloseTo(-1, 9);
  });

  it("refuses a second pinch that is too close, then accepts a good one", () => {
    const e = new ChalklineEngine();
    e.selectFormat("5v5");
    e.pinchGround({ x: 0, y: 0, z: 0 }, pose({ x: 0, z: 60 }, NORTH, 160));
    e.pinchGround({ x: 80, y: 0, z: 0 }, pose({ x: 80, z: 60 }, NORTH, 160));
    expect(e.currentMode).toBe("setOut");
    expect(e.step(pose({ x: 80, z: 60 }, NORTH, 160), DT).error).toMatch(/2 m/);
    e.pinchGround({ x: 400, y: 0, z: 0 }, pose({ x: 400, z: 60 }, NORTH, 160));
    expect(e.currentMode).toBe("check");
    expect(e.step(pose({ x: 400, z: 60 }, NORTH, 160), DT).error).toBeNull();
  });

  it("starts again from the first pinch on Redo, keeping the format", () => {
    const e = setOut();
    e.redo();
    expect(e.currentMode).toBe("setOut");
    expect(e.pitchFrame).toBeNull();
    expect(e.step(pose({ x: 0, z: 0 }, NORTH, 160), DT).formatId).toBe("5v5");
  });
});

describe("done criterion 2: guide lines run half a line width inside each boundary", () => {
  it("puts the near goal line's wheel path 5 cm inside the field", () => {
    const e = setOut();
    const f = e.step(pose({ x: 0, z: 60 }, NORTH, 160), DT);
    const goal = f.strokes.find((s) => s.id === "goal-near")!;
    // The field lies at z <= 0; the outer edge of the goal line is z = 0.
    for (const p of goal.points) expect(p.z).toBeCloseTo(-5, 9);
    const touch = f.strokes.find((s) => s.id === "touch-a")!;
    for (const p of touch.points) expect(p.x).toBeCloseTo(5, 9);
  });
});

describe("done criterion 3: the whole pitch far away, one stretch up close", () => {
  it("shows the whole pitch 15 m from the next line, and only 8 m ahead plus metres left on a line", () => {
    const e = setOut();
    calibrate(e);
    expect(e.currentMode).toBe("mark");
    const { path: first, dir } = firstLine(e);
    const away = add(first[0], { x: 0, z: 1500 });
    let fr = run(e, standAt(away, NORTH, 0.5)).pop()!;
    expect(fr.showWholePitch).toBe(true);
    expect(fr.live).toBeNull();

    run(e, wheelAlong([away, first[0]]));
    run(e, standAt(first[0], dir, 0.6));
    fr = run(e, wheelAlong([first[0], add(first[0], scale(dir, 400))])).pop()!;
    expect(fr.showWholePitch).toBe(false);
    expect(fr.live).not.toBeNull();
    let liveLen = 0;
    for (let i = 1; i < fr.live!.length; i++) liveLen += dist(fr.live![i - 1], fr.live![i]);
    expect(liveLen).toBeLessThanOrEqual(800 + 1e-6);
    expect(liveLen).toBeGreaterThan(700);
    expect(fr.metresLeft!.text).toBe("23 m");
    // Written at the far end of the live stretch, not 23 m away at the line's end.
    expect(dist(fr.metresLeft!.at, fr.live!.at(-1)!)).toBeLessThan(1e-6);
    expect(dist(fr.metresLeft!.at, fr.wheel!)).toBeLessThan(820);
    expect(fr.instruction).toBe("Near goal line: 23 m to go");
    // Painted so far: one stretch from the start to the wheel.
    expect(fr.painted.length).toBe(1);
  });
});

describe("done criterion 4: the nudge shows on the right side and clears", () => {
  it.each([
    ["on the wearer's left (a mirrored frame)", NORTH],
    ["on the wearer's right", SOUTH],
  ])("nudges left when the wheel runs 8 cm right of the line, with the pitch %s, and clears inside 3 cm", (_label, facing) => {
    const e = setOut(facing);
    calibrate(e);
    const { path: first, dir } = firstLine(e);
    run(e, standAt(first[0], dir, 0.6));
    // 8 cm to the right from 2 m to 12 m along the line, then back on it.
    const frames = run(e, wheelAlong([first[0], first[1]], { lateralCm: (s) => (s > 200 && s < 1200 ? 8 : 0) }));
    const firstNudge = frames.findIndex((x) => x.nudge !== null);
    expect(firstNudge).toBeGreaterThan(0);
    expect(frames[firstNudge].nudge).toBe("left");
    // The offset starts at frame 50 (2 m at 4 cm a frame). The nudge follows after the 0.5 s delay,
    // plus the smoother's rise to 5 cm, within 1 s in all.
    const offsetFrame = Math.ceil(200 / (120 * DT));
    expect((firstNudge - offsetFrame) * DT).toBeGreaterThanOrEqual(0.5);
    expect((firstNudge - offsetFrame) * DT).toBeLessThanOrEqual(1.0);
    expect(frames.slice(firstNudge, Math.ceil(1200 / (120 * DT))).every((x) => x.nudge === "left")).toBe(true);
    const backOn = Math.ceil(1200 / (120 * DT));
    const cleared = frames.slice(backOn).findIndex((x) => x.nudge === null);
    expect(cleared).toBeGreaterThanOrEqual(0);
    expect(cleared * DT).toBeLessThan(0.5);
  });

  it("puts the nudge on the line 3 m ahead, inside the view, where the wearer is looking", () => {
    const e = setOut();
    calibrate(e);
    const { path: first, dir } = firstLine(e);
    run(e, standAt(first[0], dir, 0.6));
    const poses = wheelAlong([first[0], first[1]], { lateralCm: (s) => (s > 200 ? 8 : 0) }).slice(0, 150);
    const frames = run(e, poses);
    const k = frames.findIndex((x) => x.nudge !== null);
    const fr = frames[k];
    const head = poses[k];
    expect(fr.lineDir!.x).toBeCloseTo(dir.x, 9);
    expect(fr.lineDir!.z).toBeCloseTo(dir.z, 9);
    // On the line, 3 m on from the wheel's progress.
    const ahead = dist(fr.nudgeAt!, fr.wheel!);
    expect(ahead).toBeGreaterThan(290);
    expect(ahead).toBeLessThan(320);
    expect(inView(head.position, head.forward, { x: fr.nudgeAt!.x, y: 0, z: fr.nudgeAt!.z })).toBe(true);
    // The wheel itself is below the view.
    expect(inView(head.position, head.forward, { x: fr.wheel!.x, y: 0, z: fr.wheel!.z })).toBe(false);
  });
});

describe("the nudge while turning", () => {
  it("hides the nudge while the marker turns a box corner, and brings it back once the wheel settles", () => {
    const e = setOut();
    calibrate(e);
    const plan = e.pitchPlan!;
    const f = e.pitchFrame!;
    const steps = e.routePlan!.steps;
    const k = steps.findIndex((st) => st.id === "penalty-near");
    walkRoute(e, { to: k });
    const path = stepPath(plan, steps[k]).map((p) => toWorld(f, p));
    run(e, standAt(path[0], normalize(sub(path[1], path[0])), 0.6));
    // The whole box walked 8 cm right of the line.
    const frames = run(e, wheelAlong(path, { lateralCm: () => 8 }));
    const side = Math.ceil(dist(path[0], path[1]) / (120 * DT));
    const pause = Math.round(0.6 / DT);
    // Before the first corner: nudging left.
    expect(frames.slice(side - 30, side).every((x) => x.nudge === "left")).toBe(true);
    // Standing and turning at the corner: hidden.
    expect(frames.slice(side, side + pause).every((x) => x.nudge === null)).toBe(true);
    // A second after walking on, still 8 cm right: nudging left again.
    expect(frames.slice(side + pause + 30, side + pause + 90).every((x) => x.nudge === "left")).toBe(true);
  });
});

describe("done criterion 5: the next line lights up, with an edge arrow when out of view", () => {
  it("goes straight on to a line that starts where the last one ended", () => {
    const e = setOut();
    calibrate(e);
    const steps = e.routePlan!.steps;
    // The four boundary lines meet at the corners, so the second is live as the first ends.
    const fr = walkRoute(e, { to: 1 }).pop()!;
    expect(fr.strokes.find((s) => s.id === steps[0].id)!.state).toBe("done");
    expect(fr.strokes.find((s) => s.id === steps[1].id)!.state).toBe("live");
  });

  it("lights the next line when it starts elsewhere, and points to it when you look away", () => {
    const e = setOut();
    calibrate(e);
    const plan = e.pitchPlan!;
    const f = e.pitchFrame!;
    const steps = e.routePlan!.steps;
    // The first step that starts 2 to 12 m from where the previous one ends.
    const k = steps.findIndex((st, i) => {
      if (i === 0) return false;
      const prev = stepPath(plan, steps[i - 1]);
      const gap = dist(prev[prev.length - 1], stepPath(plan, st)[0]);
      return gap > 200 && gap < 1200;
    });
    expect(k).toBeGreaterThan(0);
    const fr = walkRoute(e, { to: k }).pop()!;
    const stateOf = (id: string) => (fr.strokes.find((s) => s.id === id) ?? fr.marks.find((m) => m.id === id))!.state;
    expect(stateOf(steps[k - 1].id)).toBe("done");
    expect(stateOf(steps[k].id)).toBe("next");
    expect(fr.startRing).not.toBeNull();
    expect(fr.nextPath).not.toBeNull();
    expect(fr.instruction).toMatch(/^Next: /);

    // Look directly away from the next start: an edge arrow appears. Look at it: the arrow goes.
    const prevPath = stepPath(plan, steps[k - 1]).map((p) => toWorld(f, p));
    const end = prevPath[prevPath.length - 1];
    const toNext = normalize(sub(fr.startRing!, end));
    const away = run(e, standAt(end, scale(toNext, -1), 0.2)).pop()!;
    expect(away.edgeArrowRad).not.toBeNull();
    const look = run(e, standAt(end, toNext, 0.1)).pop()!;
    expect(look.edgeArrowRad).toBeNull();
  });
});

describe("done criterion 6: the summary matches the walk", () => {
  it("counts every line and spot, the metres marked, and the drift you walked with", () => {
    const e = setOut();
    calibrate(e);
    const last = walkRoute(e, { lateral: () => 2 }).pop()!;
    expect(last.mode).toBe("done");
    expect(last.instruction).toBe("Pitch marked");
    const s = last.summary!;
    expect(s.linesDone).toBe(s.linesTotal);
    expect(s.spotsDone).toBe(s.spotsTotal);
    const plan = e.pitchPlan!;
    expect(s.markedM).toBeGreaterThan(plan.paintedCm / 100 - 0.2 * s.linesTotal);
    expect(s.markedM).toBeLessThanOrEqual(plan.paintedCm / 100 + 0.01);
    // Walked 2 cm right of every line.
    expect(s.meanDriftCm).toBeGreaterThan(1.5);
    expect(s.meanDriftCm).toBeLessThan(3);
    expect(s.p95DriftCm).toBeCloseTo(2, 1);
    expect(s.withinTolerancePct).toBeGreaterThan(99);
    expect(s.text).toMatch(/95% of the paint within 2\.\d cm of the line, (99|100)% inside the 5 cm tolerance\./);
    expect(s.gapM).toBe(0);
    expect(s.checkLines).toEqual([]);
    expect(s.byEyeCount).toBe(0);
    expect(s.text).toMatch(/^7 of 7 lines and 3 of 3 spots\. /);
    expect(s.text).not.toMatch(/Check|by eye/);
    expect(e.summary()).toEqual(s);
  });

  it("names the line to check when tracking skipped part of it", () => {
    const e = setOut();
    calibrate(e);
    const { path: first, dir } = firstLine(e);
    run(e, standAt(first[0], dir, 0.6));
    run(e, wheelAlong([first[0], add(first[0], scale(dir, 500))]));
    // Tracking comes back 10 m further on: the head pose jumps, then the walk goes on.
    const back = add(first[0], scale(dir, 1500));
    run(e, standAt(back, dir, 0.3));
    run(e, wheelAlong([back, first[1]]));
    walkRoute(e, { from: 1, at: first[1], heading: dir });
    const s = e.summary()!;
    expect(s.checkLines).toEqual(["Near goal line"]);
    expect(s.gapM).toBeGreaterThan(9.5);
    expect(s.gapM).toBeLessThan(10.5);
    expect(s.text).toMatch(/Check 10 m on the near goal line: tracking or a detour skipped it\.$/);
    expect(s.linesDone).toBe(s.linesTotal);
  });
});

describe("glances", () => {
  const glance = (s: number): number => (s >= 600 && s < 900 ? 40 : 0);

  it("ignores a 2.5 s look 40 degrees to the side while marking", () => {
    const e = setOut();
    calibrate(e);
    const { path: first, dir } = firstLine(e);
    run(e, standAt(first[0], dir, 0.6));
    const frames = run(e, wheelAlong(first, { yawDeg: glance }));
    expect(frames.every((x) => x.nudge === null)).toBe(true);
    const s = e.stats()!;
    expect(s.gaps).toEqual([]);
    expect(s.strokesDone).toBe(1);
    expect(s.maxAbsLateralCm).toBeLessThan(1);
  });

  it("would nudge for nothing if every look moved the wheel (the filter switched off)", () => {
    const e = setOut(NORTH, "5v5", { heading: { ...DEFAULT_HEADING, gateDeg: 180 } });
    calibrate(e);
    const { path: first, dir } = firstLine(e);
    run(e, standAt(first[0], dir, 0.6));
    const frames = run(e, wheelAlong(first, { yawDeg: glance }));
    expect(frames.some((x) => x.nudge !== null)).toBe(true);
  });
});

describe("a full-size pitch", () => {
  it("marks all 11v11 lines and spots, following the 1 m corner arcs by eye", () => {
    const e = setOut(SOUTH, "11v11");
    calibrate(e);
    const last = walkRoute(e).pop()!;
    expect(last.mode).toBe("done");
    const s = last.summary!;
    expect(s.linesDone).toBe(s.linesTotal);
    expect(s.spotsDone).toBe(s.spotsTotal);
    expect(s.byEyeCount).toBe(4);
    expect(s.text).toMatch(/4 corner arcs followed by eye, not scored\./);
    expect(s.gapM).toBe(0);
    // Straight lines and 9.15 m curves walked dead on: the drift left is the heading filter's lag on
    // curves (about 1.5 cm) and lining up at start rings.
    expect(s.meanDriftCm).toBeLessThan(1);
    expect(s.p95DriftCm).toBeLessThan(2);
    expect(s.withinTolerancePct).toBeGreaterThan(99.5);
  });

  it("shows no nudge and a by-eye instruction on a corner arc", () => {
    const e = setOut(SOUTH, "11v11");
    calibrate(e);
    const steps = e.routePlan!.steps;
    const k = steps.findIndex((st) => st.id.startsWith("corner-"));
    const frames = walkRoute(e, { to: k + 1 });
    const onCorner = frames.filter((x) => /follow the curve by eye/.test(x.instruction));
    expect(onCorner.length).toBeGreaterThan(0);
    expect(onCorner.every((x) => x.nudge === null)).toBe(true);
    expect(e.stats()!.results.find((r) => r.id === steps[k].id)!.byEye).toBe(true);
  });
});

describe("re-anchoring while marking", () => {
  it("moves the pitch onto a corner flag pinched within 1.5 m of where it should be", () => {
    const e = setOut();
    calibrate(e);
    const f0 = e.pitchFrame!;
    const C = { x: e.pitchPlan!.widthCm, z: e.pitchPlan!.lengthCm };
    const observed = add(toWorld(f0, C), { x: 30, z: -20 });
    e.pinchGround({ x: observed.x, y: 0, z: observed.z }, pose(add(observed, { x: 0, z: 90 }), NORTH, 160));
    expect(dist(toWorld(e.pitchFrame!, C), observed)).toBeLessThan(1e-6);
    // A pinch nowhere near a corner changes nothing.
    const before = e.pitchFrame!;
    e.pinchGround({ x: 900, y: 0, z: -1500 }, pose({ x: 900, z: -1400 }, NORTH, 160));
    expect(e.pitchFrame).toEqual(before);
  });

  it("turns the pitch to fit two corner flags", () => {
    const e = setOut();
    calibrate(e);
    const f0 = e.pitchFrame!;
    const B = { x: e.pitchPlan!.widthCm, z: 0 };
    const C = { x: e.pitchPlan!.widthCm, z: e.pitchPlan!.lengthCm };
    const seenB = add(toWorld(f0, B), { x: 0, z: 20 });
    const seenC = add(toWorld(f0, C), { x: 60, z: 0 });
    e.pinchGround({ x: seenB.x, y: 0, z: seenB.z }, pose(seenB, NORTH, 160));
    e.pinchGround({ x: seenC.x, y: 0, z: seenC.z }, pose(seenC, NORTH, 160));
    const f1 = e.pitchFrame!;
    // Rigid: the B-C side keeps its length, so it lies along the two flags, centred between them.
    const mid = scale(add(seenB, seenC), 0.5);
    expect(dist(scale(add(toWorld(f1, B), toWorld(f1, C)), 0.5), mid)).toBeLessThan(1e-6);
    const along = normalize(sub(seenC, seenB));
    expect(normalize(sub(toWorld(f1, C), toWorld(f1, B))).x).toBeCloseTo(along.x, 9);
    expect(dist(toWorld(f1, B), toWorld(f1, C))).toBeCloseTo(e.pitchPlan!.lengthCm, 6);
  });
});

describe("preview shortcut and the set-out check", () => {
  it("can skip calibration and use the stand-in trolley, 90 cm ahead of the camera", () => {
    const e = setOut();
    e.confirmCheck();
    e.useDefaultWheel();
    expect(e.currentMode).toBe("mark");
    expect(e.wheelOffset).toEqual(DEFAULT_WHEEL);
    const eye = { x: 300, z: 200 };
    // The last heading seen was north, at the set-out pinch: standing, a new look is a turn after 0.4 s.
    const fr = run(e, Array.from({ length: 15 }, () => pose(eye, EAST, 160))).pop()!;
    expect(fr.wheel!.x).toBeCloseTo(eye.x + 90, 6);
    expect(fr.wheel!.z).toBeCloseTo(eye.z, 6);
  });

  it("calibrates the wheel from one pinch on corner A", () => {
    const e = setOut();
    calibrate(e);
    expect(e.wheelOffset.forwardCm).toBeCloseTo(DEFAULT_WHEEL.forwardCm, 6);
    expect(e.wheelOffset.rightCm).toBeCloseTo(0, 6);
  });

  it("flips the pitch to the other side of the goal line during the check, and not after", () => {
    const e = setOut();
    const v = e.pitchFrame!.v.z;
    e.flip();
    expect(e.pitchFrame!.v.z).toBeCloseTo(-v, 9);
    calibrate(e);
    const after = e.pitchFrame!;
    e.flip();
    expect(e.pitchFrame).toEqual(after);
  });

  it("gives an instruction for each step", () => {
    const e = new ChalklineEngine();
    const p = pose({ x: 0, z: 0 }, NORTH, 160);
    expect(e.step(p, DT).instruction).toBe("Pick a format");
    e.selectFormat("9v9");
    expect(e.step(p, DT).instruction).toMatch(/corner A/);
    e.pinchGround({ x: 0, y: 0, z: 0 }, p);
    expect(e.step(p, DT).instruction).toMatch(/at least 2 m/);
    e.pinchGround({ x: 600, y: 0, z: 0 }, p);
    expect(e.step(p, DT).instruction).toMatch(/Flip/);
    e.confirmCheck();
    expect(e.step(p, DT).instruction).toMatch(/wheel on corner A/);
    expect(e.stats()).toBeNull();
    expect(e.summary()).toBeNull();
  });
});
