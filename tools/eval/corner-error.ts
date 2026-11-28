// Why a tape triangle is the weak point of setting out by hand, and what replaces it.
// Run: npm run eval:corners
//
// Part 1 is pure geometry (see CornerError.ts). Part 2 shows how the length of the A-to-B walk in
// Chalkline's set-out limits how well the goal line points where you meant. Its pinch error is an
// assumption, not a measurement: World Query's accuracy on grass has to be measured on the glasses.

import { TRIANGLES, cornerErrorRad, farEndOffset } from "../../Assets/Scripts/Core/CornerError";
import { FORMATS } from "../../Assets/Scripts/Core/Formats";

const deg = (r: number): number => (r * 180) / Math.PI;
const cm = (m: number): string => (m * 100).toFixed(1);

console.log("## 1. A 1 cm tape slip in the triangle's long side\n");
console.log("| Triangle | Corner off by | Far end out, 37 m line | 55 m | 73 m | 100 m |");
console.log("| --- | --- | --- | --- | --- | --- |");
for (const t of TRIANGLES) {
  const a = cornerErrorRad(t.legA, t.legB, 0.01);
  const row = [37, 55, 73, 100].map((L) => `${cm(farEndOffset(L, a))} cm`);
  console.log(`| ${t.name} | ${deg(a).toFixed(3)} deg | ${row.join(" | ")} |`);
}

console.log("\nThe lines are 10 cm wide and the Football Foundation's accuracy is +/-5 cm, so a 3-4-5 m");
console.log("triangle with a 1 cm slip already puts a 37 m touchline three times outside it.");
console.log("Chalkline's corners are 90 degrees by construction: both axes come from one direction.\n");

console.log("## 2. Chalkline's set-out: how far to walk between the two pinches\n");
console.log("Assumed: each pinch lands within 3 cm of where you meant (to be measured on the glasses).");
console.log("The worst case turns the goal line by atan(6 cm / walk). The pitch stays square; it is the");
console.log("whole pitch that turns, which matters when re-marking over old lines (then re-anchor on flags).\n");
const err = 0.03;
console.log("| Walk from A to B | Goal line turned by | Far corner moved, 5v5 (37 m) | 11v11 (100 m) |");
console.log("| --- | --- | --- | --- |");
for (const walk of [2, 4, 6, 10, 20]) {
  const a = Math.atan((2 * err) / walk);
  console.log(
    `| ${walk} m | ${deg(a).toFixed(2)} deg | ${cm(farEndOffset(FORMATS["5v5"].lengthM, a))} cm | ${cm(farEndOffset(FORMATS["11v11"].lengthM, a))} cm |`,
  );
}
console.log("\nSo the Lens asks for at least 2 m and the video shows a walk of about 6 m.");
