// Done criterion 5: the end of a line lights the next in the computed order, with an edge arrow (and a
// chime) when it is out of view. Walks the route up to the first line that starts away from the last.

import { Scenario } from "Leaf.lspkg/Scenarios/scenario/Scenario";
import { expect } from "Leaf.lspkg/Utils/common/Expect";
import { findSceneObjectByName, sleep } from "Leaf.lspkg/Utils/common/Utils";
import { dist, normalize, scale, sub } from "../../Scripts/Core/ChalkMath";
import { routePoses, standAt } from "../../Scripts/Core/ScriptedWalk";
import { groundPos, holdOnField, isOn, startMarking, stepLine, walk } from "./ChalklineLeafHelpers";

@component
export class NextLineScenario extends Scenario {
  async run(): Promise<void> {
    await sleep(1500);
    const c = await startMarking();
    const steps = c.routePlan!.steps;
    // The first step that starts 2 to 12 m from where the one before it ends.
    let k = -1;
    for (let i = 1; i < steps.length && k < 0; i++) {
      const prev = stepLine(c, i - 1).path;
      const gap = dist(prev[prev.length - 1], stepLine(c, i).path[0]);
      if (gap > 200 && gap < 1200) k = i;
    }
    expect(k).toBeGreaterThan(0);
    const order = steps.map((s) => s.id).join(", ");
    await walk(c, routePoses(c.pitchPlan!, c.pitchFrame!, steps, { to: k }), 30);

    const next = stepLine(c, k);
    const prev = stepLine(c, k - 1).path;
    const end = prev[prev.length - 1];
    const ring = groundPos("Start ring");
    const ringOff = dist({ x: ring.x, z: ring.z }, next.path[0]);
    print(`[next-line] route: ${order}; walked ${k} steps; next is ${next.id}; start ring on ${isOn("Start ring")}, ${ringOff.toFixed(1)} cm from its start`);
    expect(isOn("Start ring")).toBe(true);
    expect(ringOff).toBeLessThan(5);
    if (findSceneObjectByName(`Line ${next.id}`)) expect(isOn(`Line ${next.id}`)).toBe(true);
    expect(isOn(`Line ${steps[k - 1].id}`)).toBe(true);

    // Look at the ring: no arrow. Wait out the chime's gap, then look away: arrow and chime. Look back: it goes.
    const toNext = normalize(sub(next.path[0], end));
    await holdOnField(c, standAt(end, toNext, 0.1)[0], 0.5);
    const lookingAt = isOn("Edge arrow");
    await sleep(4200);
    const chimesBefore = c.chimeCount;
    await holdOnField(c, standAt(end, scale(toNext, -1), 0.1)[0], 0.5);
    const away = isOn("Edge arrow");
    const chimed = c.chimeCount - chimesBefore;
    await holdOnField(c, standAt(end, toNext, 0.1)[0], 0.5);
    const back = isOn("Edge arrow");
    print(`[next-line] edge arrow: looking at the ring ${lookingAt}, looking away ${away} (chimes ${chimed}), looking back ${back}`);
    expect(lookingAt).toBe(false);
    expect(away).toBe(true);
    expect(chimed).toBe(1);
    expect(back).toBe(false);
  }
}
