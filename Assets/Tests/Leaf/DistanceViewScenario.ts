// Done criterion 3: more than 12 m from the next line the whole pitch shows; on a line, only the next
// 8 m plus the metres left. A simulated walk (scripted head poses), as in the Node twin.

import { Scenario } from "Leaf.lspkg/Scenarios/scenario/Scenario";
import { expect } from "Leaf.lspkg/Utils/common/Expect";
import { findSceneObjectByName, sleep } from "Leaf.lspkg/Utils/common/Utils";
import { add, scale } from "../../Scripts/Core/ChalkMath";
import { standAt, wheelAlong } from "../../Scripts/Core/ScriptedWalk";
import { isOn, startMarking, stepLine, textOf, walk } from "./ChalklineLeafHelpers";

@component
export class DistanceViewScenario extends Scenario {
  async run(): Promise<void> {
    await sleep(1500);
    const c = await startMarking();
    const { path, dir } = stepLine(c, 0);
    // 15 m back from the first line's start, on the side away from the pitch (+z), facing it.
    const away = add(path[0], { x: 0, z: 1500 });
    await walk(c, standAt(away, { x: 0, z: -1 }, 0.5), 8);
    const farWhole = isOn("Line goal-far") && isOn("Line touch-a") && isOn("Line touch-b");
    const farLive = isOn("Live stretch");
    print(`[distance-view] 15 m away: whole pitch ${farWhole}, live stretch ${farLive}, start ring ${isOn("Start ring")}`);
    expect(farWhole).toBe(true);
    expect(farLive).toBe(false);

    // Walk to the line, settle, push 4 m along it.
    const poses = wheelAlong([away, path[0]])
      .concat(standAt(path[0], dir, 0.6))
      .concat(wheelAlong([path[0], add(path[0], scale(dir, 400))]));
    await walk(c, poses, 8);
    const live = findSceneObjectByName("Live stretch");
    const mesh = (live.getComponent("Component.RenderMeshVisual") as RenderMeshVisual).mesh;
    const ext = mesh.aabbMax.sub(mesh.aabbMin);
    // Extent along the line (it runs along a world axis here), less nothing: the ribbon's width is across it.
    const along = Math.abs(ext.x * dir.x) + Math.abs(ext.z * dir.z);
    const metres = textOf("Metres left");
    print(
      `[distance-view] on the line: live stretch ${isOn("Live stretch")}, ${along.toFixed(1)} cm long; ` +
        `metres left "${metres}" (shown ${isOn("Metres left")}); far goal line ${isOn("Line goal-far")}`,
    );
    expect(isOn("Live stretch")).toBe(true);
    expect(along).toBeLessThan(801);
    expect(along).toBeGreaterThan(700);
    expect(isOn("Metres left")).toBe(true);
    expect(metres).toBe("23 m");
    expect(isOn("Line goal-far")).toBe(false);
  }
}
