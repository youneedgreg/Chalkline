import { describe, expect, it } from "vitest";
import { FORMATS } from "../../Assets/Scripts/Core/Formats";
import { buildPitch, strokeById } from "../../Assets/Scripts/Core/PitchModel";
import { checkCorners, flipped, frameFromPinches, isMirrored, reanchor, SetOutError, toLocal, toWorld } from "../../Assets/Scripts/Core/SetOut";
import { guideOrderRoute, liftedCm, planRoute, stepPath } from "../../Assets/Scripts/Core/Route";
import { dist, headingOfYaw, rightOf } from "../../Assets/Scripts/Core/ChalkMath";

const plan5 = buildPitch(FORMATS["5v5"], 10);

describe("two-pinch set-out", () => {
  const A = { x: 120, z: -340 };
  const along = headingOfYaw(0.7);
  const B = { x: A.x + along.x * 900, z: A.z + along.z * 900 };

  it("makes square corners and equal diagonals, whatever the goal line's direction", () => {
    for (const yaw of [0, 0.3, 1.2, 2.5, -2]) {
      const h = headingOfYaw(yaw);
      const b = { x: A.x + h.x * 600, z: A.z + h.z * 600 };
      const f = frameFromPinches(A, b, rightOf(h));
      const c = checkCorners(f, plan5);
      for (const a of c.anglesDeg) expect(Math.abs(a - 90)).toBeLessThan(0.1);
      expect(Math.abs(c.diagonalsCm[0] - c.diagonalsCm[1])).toBeLessThan(1);
      expect(c.diagonalsCm[0]).toBeCloseTo(Math.hypot(3700, 2700), 6);
    }
  });

  it("uses B only for direction: the far corner lands a full goal line from A", () => {
    const f = frameFromPinches(A, B, null);
    expect(dist(toWorld(f, { x: plan5.widthCm, z: 0 }), A)).toBeCloseTo(2700, 6);
  });

  it("puts the pitch on the side the user faces, and Flip moves it", () => {
    const facingLeft = { x: -rightOf(along).x, z: -rightOf(along).z };
    const right = frameFromPinches(A, B, rightOf(along));
    const left = frameFromPinches(A, B, facingLeft);
    expect(right.v.x).toBeCloseTo(rightOf(along).x, 9);
    expect(left.v.x).toBeCloseTo(-rightOf(along).x, 9);
    expect(flipped(right).v.x).toBeCloseTo(left.v.x, 9);
  });

  it("knows when the pitch is on the left, where the wearer's left is the pitch's right", () => {
    const facingLeft = { x: -rightOf(along).x, z: -rightOf(along).z };
    expect(isMirrored(frameFromPinches(A, B, rightOf(along)))).toBe(false);
    expect(isMirrored(frameFromPinches(A, B, facingLeft))).toBe(true);
    expect(isMirrored(flipped(frameFromPinches(A, B, facingLeft)))).toBe(false);
  });

  it("defaults to the right when the user faces along the goal line", () => {
    const f = frameFromPinches(A, B, along);
    expect(f.v.x).toBeCloseTo(rightOf(along).x, 9);
  });

  it("refuses a second pinch closer than 2 m", () => {
    expect(() => frameFromPinches(A, { x: A.x + 50, z: A.z }, null)).toThrow(SetOutError);
  });

  it("round-trips local and world points", () => {
    const f = frameFromPinches(A, B, null);
    const p = { x: 812, z: 2210 };
    const back = toLocal(f, toWorld(f, p));
    expect(back.x).toBeCloseTo(p.x, 9);
    expect(back.z).toBeCloseTo(p.z, 9);
  });

  it("re-anchors on one corner (shift) and on two corners (shift and turn)", () => {
    const f = frameFromPinches(A, B, null);
    const C = { x: plan5.widthCm, z: plan5.lengthCm };
    const drifted = { x: toWorld(f, C).x + 12, z: toWorld(f, C).z - 7 };
    const g = reanchor(f, [C], [drifted]);
    expect(dist(toWorld(g, C), drifted)).toBeLessThan(1e-6);

    // Two observed corners from a frame rotated by 1 degree.
    const rot = frameFromPinches(A, { x: A.x + headingOfYaw(0.7 + Math.PI / 180).x * 900, z: A.z + headingOfYaw(0.7 + Math.PI / 180).z * 900 }, null);
    const Bc = { x: plan5.widthCm, z: 0 };
    const h = reanchor(f, [Bc, C], [toWorld(rot, Bc), toWorld(rot, C)]);
    expect(dist(toWorld(h, Bc), toWorld(rot, Bc))).toBeLessThan(1e-6);
    expect(dist(toWorld(h, C), toWorld(rot, C))).toBeLessThan(1e-6);
  });
});

describe("marking order", () => {
  for (const id of ["5v5", "7v7", "9v9", "11v11"] as const) {
    it(`visits every line and spot once for ${id}`, () => {
      const plan = buildPitch(FORMATS[id], 10);
      const r = planRoute(plan, { x: 0, z: 0 });
      const ids = r.steps.map((s) => s.id).sort();
      const expected = plan.strokes.map((s) => s.id).concat(plan.marks.map((m) => m.id)).sort();
      expect(ids).toEqual(expected);
      expect(r.paintedCm).toBeCloseTo(plan.paintedCm, 6);
      expect(r.liftedCm).toBeCloseTo(liftedCm(plan, r.steps, { x: 0, z: 0 }), 6);
    });

    it(`never walks further with the marker up than the guide's order for ${id}`, () => {
      const plan = buildPitch(FORMATS[id], 10);
      const ours = planRoute(plan, { x: 0, z: 0 });
      const guide = guideOrderRoute(plan, { x: 0, z: 0 });
      expect(ours.liftedCm).toBeLessThanOrEqual(guide.liftedCm + 1e-6);
    });
  }

  it("starts a circle at the point nearest where the wheel arrives", () => {
    const plan = buildPitch(FORMATS["11v11"], 10);
    const r = planRoute(plan, { x: 0, z: 0 });
    const i = r.steps.findIndex((s) => s.id === "centre-circle");
    const prev = stepPath(plan, r.steps[i - 1]);
    const arrive = prev[prev.length - 1];
    const path = stepPath(plan, r.steps[i]);
    const ring = strokeById(plan, "centre-circle").points;
    const nearest = Math.min(...ring.map((p) => dist(p, arrive)));
    expect(dist(path[0], arrive)).toBeCloseTo(nearest, 6);
    expect(path[0]).toEqual(path[path.length - 1]);
  });

  it("is deterministic", () => {
    const a = planRoute(plan5, { x: 0, z: 0 });
    const b = planRoute(plan5, { x: 0, z: 0 });
    expect(a).toEqual(b);
  });
});
