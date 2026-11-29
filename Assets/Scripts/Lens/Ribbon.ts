// Flat ribbons on the ground: the guide lines, the live stretch, rings, chevrons and crosses. Drawing only:
// the points come from the engine, already in world centimetres.

import { Vec2 } from "../Core/ChalkMath";

/** The centre of a polyline's bounding box; ribbons are built around it so their objects sit on the line. */
export function centreOf(points: Vec2[]): Vec2 {
  let x0 = Infinity;
  let x1 = -Infinity;
  let z0 = Infinity;
  let z1 = -Infinity;
  for (const p of points) {
    x0 = Math.min(x0, p.x);
    x1 = Math.max(x1, p.x);
    z0 = Math.min(z0, p.z);
    z1 = Math.max(z1, p.z);
  }
  return { x: (x0 + x1) / 2, z: (z0 + z1) / 2 };
}

/**
 * A ribbon `widthCm` wide along `points`, lying flat, with vertices relative to `origin`
 * (the object's world position). Joints are mitred, capped so sharp corners don't spike.
 */
export function ribbonMesh(points: Vec2[], widthCm: number, origin: Vec2): RenderMesh | null {
  return stripsMesh([points], widthCm, origin);
}

/** Several flat ribbons in one mesh (a cross, a pair of chevrons). Null if none has two points. */
export function stripsMesh(lines: Vec2[][], widthCm: number, origin: Vec2): RenderMesh | null {
  const mb = new MeshBuilder([
    { name: "position", components: 3 },
    { name: "normal", components: 3 },
    { name: "texture0", components: 2 },
  ]);
  mb.topology = MeshTopology.Triangles;
  mb.indexType = MeshIndexType.UInt16;
  let base = 0;
  const idx: number[] = [];
  for (const points of lines) {
    const n = appendStrip(mb, points, widthCm / 2, origin);
    for (let i = 0; i < n - 1; i++) {
      const a = base + i * 2;
      // One winding; the line material is two-sided, so it shows whichever way the line runs.
      idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
    }
    base += n * 2;
  }
  if (idx.length === 0) return null;
  mb.appendIndices(idx);
  mb.updateMesh();
  return mb.getMesh();
}

/** Appends one strip's vertices (two per point); returns how many points went in, 0 if it was degenerate. */
function appendStrip(mb: MeshBuilder, points: Vec2[], hw: number, origin: Vec2): number {
  const n = points.length;
  if (n < 2) return 0;
  const verts: number[] = [];
  let along = 0;
  for (let i = 0; i < n; i++) {
    const p = points[i];
    const prev = points[Math.max(0, i - 1)];
    const next = points[Math.min(n - 1, i + 1)];
    // Segment directions either side of this point.
    const d0 = dir(prev, p) ?? dir(p, next);
    const d1 = dir(p, next) ?? d0;
    if (!d0 || !d1) return 0;
    // Left normals (seen from above, y up) and the mitre between them.
    const n0 = { x: d0.z, z: -d0.x };
    const n1 = { x: d1.z, z: -d1.x };
    let mx = n0.x + n1.x;
    let mz = n0.z + n1.z;
    const ml = Math.sqrt(mx * mx + mz * mz);
    if (ml < 1e-6) {
      mx = n1.x;
      mz = n1.z;
    } else {
      mx /= ml;
      mz /= ml;
    }
    const cos = mx * n1.x + mz * n1.z;
    const k = hw / Math.max(0.5, cos);
    if (i > 0) along += Math.sqrt((p.x - prev.x) ** 2 + (p.z - prev.z) ** 2);
    const lx = p.x - origin.x;
    const lz = p.z - origin.z;
    verts.push(lx + mx * k, 0, lz + mz * k, 0, 1, 0, 0, along / 100);
    verts.push(lx - mx * k, 0, lz - mz * k, 0, 1, 0, 1, along / 100);
  }
  mb.appendVerticesInterleaved(verts);
  return n;
}

/** Chevrons pointing along local +x, `count` of them `stepCm` apart, each `sizeCm` across. */
export function chevronMesh(sizeCm: number, widthCm: number, count = 1, stepCm = 0): RenderMesh {
  const h = sizeCm / 2;
  const lines: Vec2[][] = [];
  for (let i = 0; i < count; i++) {
    const x = i * stepCm;
    lines.push([{ x: x - h * 0.7, z: -h }, { x, z: 0 }, { x: x - h * 0.7, z: h }]);
  }
  return stripsMesh(lines, widthCm, { x: 0, z: 0 }) as RenderMesh;
}

/** A flat cross on the ground, `sizeCm` across, centred on the object. */
export function crossMesh(sizeCm: number, widthCm: number): RenderMesh {
  const h = sizeCm / 2;
  return stripsMesh(
    [
      [{ x: -h, z: 0 }, { x: h, z: 0 }],
      [{ x: 0, z: -h }, { x: 0, z: h }],
    ],
    widthCm,
    { x: 0, z: 0 },
  ) as RenderMesh;
}

/** A flat ring on the ground, centred on the object. */
export function ringMesh(radiusCm: number, widthCm: number, segments = 40): RenderMesh {
  const pts: Vec2[] = [];
  for (let i = 0; i <= segments; i++) {
    const a = (i / segments) * Math.PI * 2;
    pts.push({ x: radiusCm * Math.cos(a), z: radiusCm * Math.sin(a) });
  }
  return ribbonMesh(pts, widthCm, { x: 0, z: 0 }) as RenderMesh;
}

function dir(a: Vec2, b: Vec2): Vec2 | null {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const l = Math.sqrt(dx * dx + dz * dz);
  return l < 1e-6 ? null : { x: dx / l, z: dz / l };
}
