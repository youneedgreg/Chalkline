// Done criterion 1: two pinches draw a 37 x 27 m pitch, corners 90 deg +/- 0.1 deg, diagonals equal within 1 cm.

import { Scenario } from "Leaf.lspkg/Scenarios/scenario/Scenario";
import { expect } from "Leaf.lspkg/Utils/common/Expect";
import { findSceneObjectByName, sleep } from "Leaf.lspkg/Utils/common/Utils";
import { angleDeg, groundPos, setOut5v5 } from "./ChalklineLeafHelpers";

@component
export class SetOutSquareScenario extends Scenario {
  async run(): Promise<void> {
    await sleep(1500);
    const c = await setOut5v5();
    expect(c.mode).toBe("check");

    const A = groundPos("Corner A");
    const B = groundPos("Corner B");
    const C = groundPos("Corner C");
    const D = groundPos("Corner D");
    const angles = [angleDeg(D, A, B), angleDeg(A, B, C), angleDeg(B, C, D), angleDeg(C, D, A)];
    const diagAC = A.distance(C);
    const diagBD = B.distance(D);
    const goal = A.distance(B);
    const touch = A.distance(D);
    print(
      `[set-out-square] angles ${angles.map((a) => a.toFixed(4)).join(", ")} deg; diagonals ${diagAC.toFixed(2)} / ${diagBD.toFixed(2)} cm; ` +
        `goal line ${goal.toFixed(2)} cm, touchline ${touch.toFixed(2)} cm`,
    );

    for (const a of angles) expect(Math.abs(a - 90)).toBeLessThan(0.1);
    expect(Math.abs(diagAC - diagBD)).toBeLessThan(1);
    // 5v5: 27 m along the goal line, 37 m to the far goal line.
    expect(Math.abs(goal - 2700)).toBeLessThan(1);
    expect(Math.abs(touch - 3700)).toBeLessThan(1);
    // The pitch lands on the side faced at the second pinch (-z).
    expect(D.z).toBeLessThan(A.z);

    // The check the wearer sees: each corner's label reads 90.0 deg.
    for (const k of ["A", "B", "C", "D"]) {
      const label = findSceneObjectByName(`Angle ${k}`);
      expect(label.enabled).toBe(true);
      expect((label.getComponent("Component.Text") as Text).text).toBe("90.0°");
    }
  }
}
