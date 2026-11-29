// Done criterion 2: every guide line runs 5 cm inside its boundary (Law 1: lines are measured from the outside).
// Checked on the near goal line and the A-side touchline, as docs/LEAF_SCENARIOS.md describes, plus the other two.

import { Scenario } from "Leaf.lspkg/Scenarios/scenario/Scenario";
import { expect } from "Leaf.lspkg/Utils/common/Expect";
import { sleep } from "Leaf.lspkg/Utils/common/Utils";
import { groundPos, setOut5v5, signedDistance } from "./ChalklineLeafHelpers";

@component
export class InsideBoundaryScenario extends Scenario {
  async run(): Promise<void> {
    await sleep(1500);
    const c = await setOut5v5();
    expect(c.mode).toBe("check");

    const A = groundPos("Corner A");
    const B = groundPos("Corner B");
    const C = groundPos("Corner C");
    const D = groundPos("Corner D");
    const centre = A.add(C).uniformScale(0.5);

    // Each drawn line object sits at its line's midpoint; measure how far inside its boundary that is.
    const cases: Array<[string, vec3, vec3]> = [
      ["Line goal-near", A, B],
      ["Line touch-a", A, D],
      ["Line touch-b", B, C],
      ["Line goal-far", D, C],
    ];
    for (const [name, a, b] of cases) {
      const d = signedDistance(groundPos(name), a, b, centre);
      print(`[inside-boundary] ${name}: ${d.toFixed(3)} cm inside`);
      expect(Math.abs(d - 5)).toBeLessThan(0.1);
    }
  }
}
