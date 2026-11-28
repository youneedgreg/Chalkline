// Walks whole pitches through the same engine the Lens runs, with and without noise.
// Run: npm run eval:walk
//
// The simulated marker's wheel stays exactly on every line, so any drift the engine reports, and every
// nudge it shows, comes from working out the wheel from the head. The noise profiles are assumptions
// chosen to be plausible, not measurements: real figures need a walk on the glasses.

import { ChalklineEngine, EngineFrame, HeadPose } from "../../Assets/Scripts/Core/ChalklineEngine";
import { Vec2, add, groundHeading, rightOf, scale, sub } from "../../Assets/Scripts/Core/ChalkMath";
import { FORMATS, FormatId } from "../../Assets/Scripts/Core/Formats";
import { NECK_CM } from "../../Assets/Scripts/Core/Wheel";
import { WALK, headFor, pose, routePoses, turn } from "../test/walker";

const DT = WALK.dt;
const EAST = { x: 1, z: 0 };
const NORTH = { x: 0, z: -1 };

interface Noise {
  name: string;
  /** Random error on the tracked eye position each frame, cm (standard deviation). */
  jitterCm: number;
  /** The body swaying side to side as you walk, cm amplitude, at swayHz. */
  swayCm: number;
  swayHz: number;
  /** The head turning side to side as you walk, degrees amplitude, at yawHz. */
  yawSwayDeg: number;
  yawHz: number;
  /** A look away of glanceDeg for glanceS seconds, every glanceEveryS seconds (0 = never). */
  glanceEveryS: number;
  glanceS: number;
  glanceDeg: number;
}

const CLEAN: Noise = { name: "none", jitterCm: 0, swayCm: 0, swayHz: 1, yawSwayDeg: 0, yawHz: 1, glanceEveryS: 0, glanceS: 0, glanceDeg: 0 };
const WALKING: Noise = { ...CLEAN, name: "walking sway + jitter", jitterCm: 1, swayCm: 2, yawSwayDeg: 3 };
const GLANCING: Noise = { ...WALKING, name: "sway + jitter + glances", glanceEveryS: 20, glanceS: 1.5, glanceDeg: 45 };

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function gaussian(r: () => number): number {
  const u = Math.max(r(), 1e-12);
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * r());
}

/** The clean pose with body sway, head sway, glances and tracking jitter laid on, turning about the neck. */
function perturb(p: HeadPose, t: number, n: Noise, r: () => number, glanceSide: number): HeadPose {
  const look0 = groundHeading(p.forward) as Vec2;
  const neck0 = sub({ x: p.position.x, z: p.position.z }, scale(look0, NECK_CM));
  const neck = add(neck0, scale(rightOf(look0), n.swayCm * Math.sin(2 * Math.PI * n.swayHz * t)));
  let yaw = n.yawSwayDeg * Math.sin(2 * Math.PI * n.yawHz * t + 0.7);
  if (n.glanceEveryS > 0 && t % n.glanceEveryS > n.glanceEveryS - n.glanceS) yaw += glanceSide * n.glanceDeg;
  const look = turn(look0, yaw);
  const eye = add(neck, scale(look, NECK_CM));
  return pose({ x: eye.x + gaussian(r) * n.jitterCm, z: eye.z + gaussian(r) * n.jitterCm }, look, WALK.eyeHeightCm);
}

interface Result {
  format: FormatId;
  noise: string;
  minutes: number;
  lines: string;
  spots: string;
  markedM: number;
  liftedM: number;
  gapM: number;
  byEye: number;
  meanCm: number;
  p95Cm: number;
  withinPct: number;
  nudgeOnsetsPerMin: number;
  nudgeSharePct: number;
  usPerFrame: number;
}

function simulate(format: FormatId, noise: Noise, seed: number): Result {
  const e = new ChalklineEngine();
  e.selectFormat(format);
  e.pinchGround({ x: 0, y: 0, z: 0 }, pose({ x: 0, z: 60 }, NORTH, WALK.eyeHeightCm));
  e.pinchGround({ x: 600, y: 0, z: 0 }, pose({ x: 600, z: 60 }, NORTH, WALK.eyeHeightCm));
  e.confirmCheck();
  e.pinchGround({ x: 0, y: 0, z: 0 }, headFor({ x: 0, z: 0 }, EAST, 0));
  const poses = routePoses(e.pitchPlan!, e.pitchFrame!, e.routePlan!.steps);
  const r = mulberry32(seed);
  let glanceSide = 1;
  let lastGlance = -1;
  let markingFrames = 0;
  let nudgeFrames = 0;
  let onsets = 0;
  let prev: EngineFrame | null = null;
  let last: EngineFrame | null = null;
  const t0 = process.hrtime.bigint();
  poses.forEach((p, i) => {
    const t = i * DT;
    const k = noise.glanceEveryS > 0 ? Math.floor(t / noise.glanceEveryS) : 0;
    if (k !== lastGlance) {
      lastGlance = k;
      glanceSide = r() < 0.5 ? -1 : 1;
    }
    const fr = e.step(perturb(p, t, noise, r, glanceSide), DT);
    if (fr.live !== null) {
      markingFrames++;
      if (fr.nudge !== null) nudgeFrames++;
      if (fr.nudge !== null && (prev === null || prev.nudge === null)) onsets++;
    }
    prev = fr;
    last = fr;
  });
  const us = Number(process.hrtime.bigint() - t0) / 1000 / poses.length;
  const s = (last as EngineFrame | null)?.summary ?? e.summary();
  if (!s) throw new Error("no summary");
  const markingMin = (markingFrames * DT) / 60;
  return {
    format,
    noise: noise.name,
    minutes: (poses.length * DT) / 60,
    lines: `${s.linesDone}/${s.linesTotal}`,
    spots: `${s.spotsDone}/${s.spotsTotal}`,
    markedM: s.markedM,
    liftedM: s.liftedM,
    gapM: s.gapM,
    byEye: s.byEyeCount,
    meanCm: s.meanDriftCm,
    p95Cm: s.p95DriftCm,
    withinPct: s.withinTolerancePct,
    nudgeOnsetsPerMin: markingMin > 0 ? onsets / markingMin : 0,
    nudgeSharePct: markingFrames > 0 ? (100 * nudgeFrames) / markingFrames : 0,
    usPerFrame: us,
  };
}

function average(rs: Result[]): Result {
  const avg = (f: (x: Result) => number): number => rs.reduce((a, x) => a + f(x), 0) / rs.length;
  return {
    ...rs[0],
    minutes: avg((x) => x.minutes),
    markedM: avg((x) => x.markedM),
    liftedM: avg((x) => x.liftedM),
    gapM: avg((x) => x.gapM),
    meanCm: avg((x) => x.meanCm),
    p95Cm: avg((x) => x.p95Cm),
    withinPct: avg((x) => x.withinPct),
    nudgeOnsetsPerMin: avg((x) => x.nudgeOnsetsPerMin),
    nudgeSharePct: avg((x) => x.nudgeSharePct),
    usPerFrame: avg((x) => x.usPerFrame),
    lines: rs.map((x) => x.lines).every((l) => l === rs[0].lines) ? rs[0].lines : rs.map((x) => x.lines).join(", "),
  };
}

const rows: Result[] = [];
for (const f of Object.keys(FORMATS) as FormatId[]) rows.push(simulate(f, CLEAN, 1));
for (const f of ["5v5", "11v11"] as FormatId[]) {
  for (const n of [WALKING, GLANCING]) rows.push(average([1, 2, 3].map((seed) => simulate(f, n, seed))));
}

console.log("Noise profiles (assumed, not measured):");
for (const n of [WALKING, GLANCING]) {
  console.log(
    `- ${n.name}: eye jitter ${n.jitterCm} cm (sd), body sway +/-${n.swayCm} cm at ${n.swayHz} Hz, head sway +/-${n.yawSwayDeg} deg at ${n.yawHz} Hz` +
      (n.glanceEveryS > 0 ? `, a ${n.glanceDeg} deg look away for ${n.glanceS} s every ${n.glanceEveryS} s` : ""),
  );
}
console.log("Noisy rows average seeds 1 to 3. The wheel is always truly on the line, so every nudge is a false one.\n");
console.log("| Format | Noise | Walk | Lines | Spots | Marked | Lifted | Gaps | By eye | Mean drift | 95% within | In tolerance | False nudges | Nudge on | Engine step |");
console.log("| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |");
for (const x of rows) {
  console.log(
    `| ${x.format} | ${x.noise} | ${x.minutes.toFixed(1)} min | ${x.lines} | ${x.spots} | ${x.markedM.toFixed(0)} m | ${x.liftedM.toFixed(0)} m | ` +
      `${x.gapM.toFixed(1)} m | ${x.byEye} | ${x.meanCm.toFixed(2)} cm | ${x.p95Cm.toFixed(2)} cm | ${x.withinPct.toFixed(1)}% | ` +
      `${x.nudgeOnsetsPerMin.toFixed(2)}/min | ${x.nudgeSharePct.toFixed(1)}% | ${x.usPerFrame.toFixed(0)} us |`,
  );
}
