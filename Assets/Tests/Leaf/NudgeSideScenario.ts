// Done criterion 4: walking 8 cm off the line shows the nudge on the correct side within 0.5 s (plus the
// smoother's rise: within 1 s in all), and it clears inside 3 cm, within 0.5 s of returning.
// One scripted pose per preview frame, so each sampled frame maps to one step of simulated time.

import { Scenario } from "Leaf.lspkg/Scenarios/scenario/Scenario";
import { expect } from "Leaf.lspkg/Utils/common/Expect";
import { nextFrame, sleep } from "Leaf.lspkg/Utils/common/Utils";
import { standAt, wheelAlong } from "../../Scripts/Core/ScriptedWalk";
import { WALK_DT, isOn, onField, startMarking, stepLine } from "./ChalklineLeafHelpers";

/** Two frames of slack for when the scenario samples relative to the controller's update. */
const SLACK_S = 2 * WALK_DT;

@component
export class NudgeSideScenario extends Scenario {
  async run(): Promise<void> {
    await sleep(1500);
    const c = await startMarking();
    const { path, dir } = stepLine(c, 0);
    const settle = standAt(path[0], dir, 0.6);
    // 8 cm to the right of travel from 2 m to 12 m along the line, then back on it.
    const along = wheelAlong([path[0], path[1]], { lateralCm: (s) => (s > 200 && s < 1200 ? 8 : 0) });
    const poses = settle.concat(along);
    const step = 120 * WALK_DT;
    const offAt = settle.length + Math.ceil(200 / step);
    const backAt = settle.length + Math.ceil(1200 / step);

    c.playWalk(onField(poses), 1);
    const samples: Array<{ i: number; left: boolean; right: boolean }> = [];
    while (c.walkRemaining > 0) {
      await nextFrame();
      samples.push({ i: poses.length - c.walkRemaining - 1, left: isOn("Nudge left"), right: isOn("Nudge right") });
    }

    const firstLeft = samples.find((s) => s.left);
    const anyRight = samples.some((s) => s.right);
    const clear = firstLeft ? samples.find((s) => s.i >= backAt && !s.left) : undefined;
    const showS = firstLeft ? (firstLeft.i - offAt) * WALK_DT : NaN;
    const clearS = clear ? (clear.i - backAt) * WALK_DT : NaN;
    print(
      `[nudge-side] ${samples.length} frames sampled; left nudge after ${showS.toFixed(2)} s of drift, ` +
        `right nudge ever: ${anyRight}; cleared ${clearS.toFixed(2)} s after returning to the line`,
    );
    expect(firstLeft !== undefined).toBe(true);
    expect(anyRight).toBe(false);
    expect(showS).toBeGreaterThan(0.5 - SLACK_S);
    expect(showS).toBeLessThan(1.0 + SLACK_S);
    // Stays on while still 8 cm off.
    expect(samples.filter((s) => firstLeft && s.i > firstLeft.i + 2 && s.i < backAt).every((s) => s.left)).toBe(true);
    expect(clear !== undefined).toBe(true);
    expect(clearS).toBeLessThan(0.5 + SLACK_S);
  }
}
