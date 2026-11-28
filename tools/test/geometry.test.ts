import { describe, expect, it } from "vitest";
import { FORMATS, LAW1_LIMITS, customFullSize } from "../../Assets/Scripts/Core/Formats";
import { buildPitch, outerCorners, strokeById, markById } from "../../Assets/Scripts/Core/PitchModel";
import { cornerErrorRad, farEndOffset, TRIANGLES } from "../../Assets/Scripts/Core/CornerError";
import { dist, polylineLength } from "../../Assets/Scripts/Core/ChalkMath";

describe("formats match their sources", () => {
  it("uses the FA youth sizes", () => {
    expect([FORMATS["5v5"].lengthM, FORMATS["5v5"].widthM]).toEqual([37, 27]);
    expect([FORMATS["7v7"].lengthM, FORMATS["7v7"].widthM]).toEqual([55, 37]);
    expect([FORMATS["9v9"].lengthM, FORMATS["9v9"].widthM]).toEqual([73, 46]);
    expect(FORMATS["5v5"].penaltyArea).toEqual({ widthM: 15, depthM: 8 });
    expect(FORMATS["9v9"].goalArea).toEqual({ widthM: 13, depthM: 4 });
    expect(FORMATS["9v9"].penaltyMarkM).toBe(8);
  });

  it("derives the 11v11 box widths from Law 1", () => {
    expect(FORMATS["11v11"].penaltyArea?.widthM).toBeCloseTo(40.32, 6);
    expect(FORMATS["11v11"].goalArea?.widthM).toBeCloseTo(18.32, 6);
  });

  it("keeps custom full-size pitches inside the Law 1 limits", () => {
    expect(customFullSize(105, 68).lengthM).toBe(105);
    expect(() => customFullSize(LAW1_LIMITS.lengthM[1] + 1, 68)).toThrow(/Law 1/);
    expect(() => customFullSize(100, LAW1_LIMITS.widthM[0] - 1)).toThrow(/Law 1/);
    expect(() => customFullSize(90, 90)).toThrow(/longer/);
  });
});

describe("pitch geometry", () => {
  const p5 = buildPitch(FORMATS["5v5"], 10);

  it("runs every boundary wheel path half a line width inside the boundary (Law 1: measured from the outside)", () => {
    expect(strokeById(p5, "goal-near").points.every((q) => q.z === 5)).toBe(true);
    expect(strokeById(p5, "goal-far").points.every((q) => q.z === p5.lengthCm - 5)).toBe(true);
    expect(strokeById(p5, "touch-a").points.every((q) => q.x === 5)).toBe(true);
    expect(strokeById(p5, "touch-b").points.every((q) => q.x === p5.widthCm - 5)).toBe(true);
  });

  it("puts the 5v5 penalty area 15 m wide and 8 m deep, measured to its outer edges", () => {
    const box = strokeById(p5, "penalty-near").points;
    const xs = box.map((q) => q.x);
    const zs = box.map((q) => q.z);
    // Outer edges = wheel centre +/- half a line width.
    expect(Math.max(...xs) + 5 - (Math.min(...xs) - 5)).toBeCloseTo(1500, 6);
    expect(Math.max(...zs) + 5).toBeCloseTo(800, 6);
    // The box's sides start at the goal line's inner edge, so no paint is laid twice.
    expect(Math.min(...zs)).toBe(10);
  });

  it("mirrors the far box", () => {
    const near = strokeById(p5, "penalty-near").points;
    const far = strokeById(p5, "penalty-far").points;
    near.forEach((q, i) => {
      expect(far[i].x).toBeCloseTo(q.x, 6);
      expect(far[i].z).toBeCloseTo(p5.lengthCm - q.z, 6);
    });
  });

  it("places the 5v5 penalty marks 6 m out and the centre mark in the middle", () => {
    expect(markById(p5, "penalty-mark-near").at).toEqual({ x: 1350, z: 600 });
    expect(markById(p5, "penalty-mark-far").at).toEqual({ x: 1350, z: 3700 - 600 });
    expect(markById(p5, "centre-mark").at).toEqual({ x: 1350, z: 1850 });
  });

  it("has no circle, arcs or corner arcs at 5v5, as the FA guide gives none", () => {
    expect(p5.strokes.map((s) => s.id).sort()).toEqual(["goal-far", "goal-near", "halfway", "penalty-far", "penalty-near", "touch-a", "touch-b"]);
  });

  it("draws the 11v11 centre circle 9.15 m to the outside of the line", () => {
    const p11 = buildPitch(FORMATS["11v11"], 10);
    const c = strokeById(p11, "centre-circle");
    const centre = markById(p11, "centre-mark").at;
    for (const q of c.points) expect(dist(q, centre) + 5).toBeCloseTo(915, 6);
    expect(c.closed).toBe(true);
    expect(c.points[0]).toEqual(c.points[c.points.length - 1]);
  });

  it("keeps each penalty arc outside the penalty area and on a 9.15 m radius from the mark", () => {
    const p11 = buildPitch(FORMATS["11v11"], 10);
    const near = strokeById(p11, "arc-near").points;
    const mark = markById(p11, "penalty-mark-near").at;
    for (const q of near) {
      expect(q.z).toBeGreaterThanOrEqual(1650 - 1e-6);
      expect(dist(q, mark) + 5).toBeCloseTo(915, 6);
    }
    // Its ends sit exactly on the penalty area's outer edge.
    expect(near[0].z).toBeCloseTo(1650, 6);
    expect(near[near.length - 1].z).toBeCloseTo(1650, 6);
    const far = strokeById(p11, "arc-far").points;
    for (const q of far) expect(q.z).toBeLessThanOrEqual(p11.lengthCm - 1650 + 1e-6);
  });

  it("puts 1 m corner arcs inside the field at all four corners", () => {
    const p11 = buildPitch(FORMATS["11v11"], 10);
    const corners = outerCorners(p11);
    const pairs: Array<[string, { x: number; z: number }]> = [
      ["corner-a", corners.A],
      ["corner-b", corners.B],
      ["corner-c", corners.C],
      ["corner-d", corners.D],
    ];
    for (const [id, c] of pairs) {
      for (const q of strokeById(p11, id).points) {
        expect(dist(q, c) + 5).toBeCloseTo(100, 6);
        expect(q.x).toBeGreaterThanOrEqual(-1e-6);
        expect(q.x).toBeLessThanOrEqual(p11.widthCm + 1e-6);
        expect(q.z).toBeGreaterThanOrEqual(-1e-6);
        expect(q.z).toBeLessThanOrEqual(p11.lengthCm + 1e-6);
      }
    }
  });

  it("can leave corner arcs off", () => {
    const p11 = buildPitch(FORMATS["11v11"], 10, { cornerArcs: false });
    expect(p11.strokes.some((s) => s.id.startsWith("corner-"))).toBe(false);
  });

  it("adds up the painted length", () => {
    const sum = p5.strokes.reduce((s, k) => s + polylineLength(k.points), 0);
    expect(p5.paintedCm).toBeCloseTo(sum, 6);
    // Boundary lines run flag to flag, as a groundsman marks them: 2 x 27 m + 2 x 37 m.
    // The halfway line stops at the touchlines' inner edges: 27 m - 2 x 10 cm.
    // Each penalty area: two 7.85 m sides (from the goal line's inner edge) and a 14.9 m front.
    const boundary = 2 * 2700 + 2 * 3700;
    const halfway = 2700 - 2 * 10;
    const box = 2 * (800 - 5 - 10) + (1500 - 10);
    expect(p5.paintedCm).toBeCloseTo(boundary + halfway + 2 * box, 6);
    expect(p5.paintedCm).toBe(21600);
  });
});

describe("3-4-5 corner error", () => {
  it("matches the table in the roadmap", () => {
    const [m, ft] = TRIANGLES;
    const aM = cornerErrorRad(m.legA, m.legB, 0.01);
    const aFt = cornerErrorRad(ft.legA, ft.legB, 0.01);
    expect((aM * 180) / Math.PI).toBeCloseTo(0.239, 3);
    expect((aFt * 180) / Math.PI).toBeCloseTo(0.078, 3);
    expect(farEndOffset(37, aM) * 100).toBeCloseTo(15.4, 1);
    expect(farEndOffset(100, aM) * 100).toBeCloseTo(41.7, 1);
    expect(farEndOffset(37, aFt) * 100).toBeCloseTo(5.1, 1);
    expect(farEndOffset(100, aFt) * 100).toBeCloseTo(13.7, 1);
  });
});
