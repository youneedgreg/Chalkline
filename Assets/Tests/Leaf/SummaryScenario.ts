// Done criterion 6: the summary's figures match the walk. A simulated walk of the whole 5v5 route,
// 2 cm right of every line, time-compressed; the figures are read off the summary text in the scene.

import { Scenario } from "Leaf.lspkg/Scenarios/scenario/Scenario";
import { expect } from "Leaf.lspkg/Utils/common/Expect";
import { sleep } from "Leaf.lspkg/Utils/common/Utils";
import { routePoses } from "../../Scripts/Core/ScriptedWalk";
import { isOn, startMarking, textOf, walk } from "./ChalklineLeafHelpers";

@component
export class SummaryScenario extends Scenario {
  async run(): Promise<void> {
    await sleep(1500);
    const c = await startMarking();
    const plan = c.pitchPlan!;
    const poses = routePoses(plan, c.pitchFrame!, c.routePlan!.steps, { walk: { lateralCm: () => 2 } });
    await walk(c, poses, 40, 240);
    expect(c.mode).toBe("done");

    const text = textOf("Summary");
    print(`[summary] ${poses.length} poses walked; summary shown ${isOn("Summary")}: ${text.replace(/\n/g, " ")}`);
    expect(isOn("Summary")).toBe(true);
    expect(/^7 of 7 lines and 3 of 3 spots\./.test(text)).toBe(true);
    const marked = Number((/(\d+) m marked/.exec(text) ?? [])[1]);
    const drift = Number((/Average drift ([\d.]+) cm/.exec(text) ?? [])[1]);
    const pitchM = plan.paintedCm / 100;
    print(`[summary] marked ${marked} m vs the pitch's ${pitchM.toFixed(1)} m; average drift ${drift} cm`);
    expect(Math.abs(marked - pitchM)).toBeLessThan(1.4);
    expect(drift).toBeGreaterThan(1.5);
    expect(drift).toBeLessThan(3);
  }
}
