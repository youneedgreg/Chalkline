import { describe, expect, it } from "vitest";
import { dist, headingOfYaw, rightOf } from "../../Assets/Scripts/Core/ChalkMath";
import {
  DEFAULT_HEADING,
  DEFAULT_WHEEL,
  HeadingFilter,
  NECK_CM,
  WheelSmoother,
  calibrateWheel,
  neckPoint,
  wheelPosition,
} from "../../Assets/Scripts/Core/Wheel";
import { turn } from "./walker";

const DT = 1 / 30;
const EAST = { x: 1, z: 0 };

describe("wheel offset", () => {
  it("calibrates from one pinch and puts the wheel back on it", () => {
    const head = { x: 120, z: -40 };
    const h = headingOfYaw(0.9);
    const wheelAt = { x: head.x + h.x * 95 + rightOf(h).x * 12, z: head.z + h.z * 95 + rightOf(h).z * 12 };
    const off = calibrateWheel(head, h, wheelAt);
    expect(off.forwardCm).toBeCloseTo(95, 9);
    expect(off.rightCm).toBeCloseTo(12, 9);
    expect(dist(wheelPosition(head, h, off), wheelAt)).toBeLessThan(1e-9);
  });

  it("puts the preview trolley 90 cm ahead of the eyes", () => {
    const eye = { x: 0, z: 0 };
    const w = wheelPosition(neckPoint(eye, EAST), EAST, DEFAULT_WHEEL);
    expect(w.x).toBeCloseTo(90, 9);
    expect(w.z).toBeCloseTo(0, 9);
  });

  it("keeps the neck point still when the head turns", () => {
    const neck = { x: 50, z: 70 };
    for (const deg of [0, 20, 45, 90]) {
      const look = turn(EAST, deg);
      const eye = { x: neck.x + look.x * NECK_CM, z: neck.z + look.z * NECK_CM };
      expect(dist(neckPoint(eye, look), neck)).toBeLessThan(1e-9);
    }
  });
});

describe("wheel smoother", () => {
  it("passes the first point, then eases toward the target with a 0.15 s time constant", () => {
    const s = new WheelSmoother(0.15);
    expect(s.step({ x: 0, z: 0 }, DT)).toEqual({ x: 0, z: 0 });
    const p = s.step({ x: 100, z: 0 }, 0.15);
    expect(p.x).toBeCloseTo(100 * (1 - Math.exp(-1)), 9);
    s.reset();
    expect(s.step({ x: 7, z: 8 }, DT)).toEqual({ x: 7, z: 8 });
  });
});

describe("heading filter", () => {
  /** Walk east at `speed` cm/s for `seconds`, looking `yawDeg` off the walking direction. */
  function walk(f: HeadingFilter, from: { x: number; z: number }, seconds: number, speed: number, yawDeg: (t: number) => number) {
    let at = from;
    let h = EAST;
    for (let t = 0; t < seconds - 1e-9; t += DT) {
      at = { x: at.x + speed * DT, z: at.z };
      h = f.step(at, turn(EAST, yawDeg(t)), DT);
    }
    return { at, h };
  }

  it("follows small changes of direction", () => {
    const f = new HeadingFilter();
    f.reset(EAST);
    const { h } = walk(f, { x: 0, z: 0 }, 1, 120, () => 10);
    const ten = turn(EAST, 10);
    expect(h.x).toBeCloseTo(ten.x, 3);
    expect(h.z).toBeCloseTo(ten.z, 3);
    expect(f.turned).toBe(false);
  });

  it("ignores a long glance while walking straight", () => {
    const f = new HeadingFilter();
    f.reset(EAST);
    const { h } = walk(f, { x: 0, z: 0 }, 3, 120, () => 60);
    expect(h).toEqual(EAST);
  });

  it("takes a look as the new direction when the walking turns that way too", () => {
    const f = new HeadingFilter();
    f.reset(EAST);
    // Walking north-east, looking north-east: the body goes where the head looks.
    const ne = turn(EAST, -45);
    let at = { x: 0, z: 0 };
    let h = EAST;
    let turnedAt = -1;
    for (let k = 0; k < 30; k++) {
      at = { x: at.x + ne.x * 4, z: at.z + ne.z * 4 };
      h = f.step(at, ne, DT);
      if (f.turned && turnedAt < 0) turnedAt = k;
    }
    expect(h.x).toBeCloseTo(ne.x, 9);
    expect(turnedAt).toBeGreaterThanOrEqual(0);
  });

  it("turns on the spot after the look is held for 0.4 s", () => {
    const f = new HeadingFilter();
    f.reset(EAST);
    const north = { x: 0, z: -1 };
    const frames: boolean[] = [];
    for (let k = 0; k < 20; k++) {
      f.step({ x: 0, z: 0 }, north, DT);
      frames.push(f.turned);
    }
    const k = frames.indexOf(true);
    expect((k + 1) * DT).toBeCloseTo(DEFAULT_HEADING.turnHoldS, 1);
    expect(frames.filter(Boolean).length).toBe(1);
  });

  it("flags a tracking jump and does not take it as walking", () => {
    const f = new HeadingFilter();
    f.reset(EAST);
    f.step({ x: 0, z: 0 }, EAST, DT);
    f.step({ x: 4, z: 0 }, EAST, DT);
    expect(f.jumped).toBe(false);
    f.step({ x: 504, z: 300 }, EAST, DT);
    expect(f.jumped).toBe(true);
    f.step({ x: 508, z: 300 }, EAST, DT);
    expect(f.jumped).toBe(false);
  });

  it("starts from the first look when it has no heading", () => {
    const f = new HeadingFilter();
    const north = { x: 0, z: -1 };
    expect(f.step({ x: 0, z: 0 }, north, DT)).toEqual(north);
  });
});
