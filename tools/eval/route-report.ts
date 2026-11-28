// How much walking the planned marking order saves, per format.
// Run: npm run eval:routes
//
// Painted length is fixed by the pitch. What the order changes is the walking done with the marker
// lifted, between lines. The baseline is the AYSO field-setup guide's order, each line walked from
// its nearer end. Times use assumed speeds, stated below, not measurements.

import { FORMATS, FormatId } from "../../Assets/Scripts/Core/Formats";
import { buildPitch } from "../../Assets/Scripts/Core/PitchModel";
import { guideOrderRoute, planRoute } from "../../Assets/Scripts/Core/Route";

const MARK_M_PER_S = 1.0;
const WALK_M_PER_S = 1.4;

console.log(`Assumed speeds: ${MARK_M_PER_S} m/s pushing the marker, ${WALK_M_PER_S} m/s walking with it lifted.\n`);
console.log("| Format | Lines | Spots | Painted | Lifted, guide order | Lifted, Chalkline | Saved | Time, guide | Time, Chalkline |");
console.log("| --- | --- | --- | --- | --- | --- | --- | --- | --- |");
for (const id of Object.keys(FORMATS) as FormatId[]) {
  const plan = buildPitch(FORMATS[id], 10);
  const ours = planRoute(plan, { x: 0, z: 0 });
  const guide = guideOrderRoute(plan, { x: 0, z: 0 });
  const painted = plan.paintedCm / 100;
  const tGuide = painted / MARK_M_PER_S + guide.liftedCm / 100 / WALK_M_PER_S;
  const tOurs = painted / MARK_M_PER_S + ours.liftedCm / 100 / WALK_M_PER_S;
  const saved = 100 * (1 - ours.liftedCm / guide.liftedCm);
  console.log(
    `| ${id} | ${plan.strokes.length} | ${plan.marks.length} | ${painted.toFixed(0)} m | ${(guide.liftedCm / 100).toFixed(0)} m | ` +
      `${(ours.liftedCm / 100).toFixed(0)} m | ${saved.toFixed(0)}% | ${(tGuide / 60).toFixed(1)} min | ${(tOurs / 60).toFixed(1)} min |`,
  );
}

console.log("\nChalkline's order for 5v5:\n");
const p5 = buildPitch(FORMATS["5v5"], 10);
const r5 = planRoute(p5, { x: 0, z: 0 });
console.log(r5.steps.map((s, i) => `${i + 1}. ${s.id}${s.reversed ? " (reversed)" : ""}`).join("\n"));
