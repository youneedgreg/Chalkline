// Reachability: a simulated body (LEAF's inverse-kinematics arm and head) presses the set-out buttons the
// way a person would. A trigger that can't converge means a button is out of reach or blocked.

import { createIKInteractor } from "Leaf.lspkg/Interactors/interactor/ik/visualizer/BitmojiAvatar";
import { findInteractableByName } from "Leaf.lspkg/Interactors/InteractableUtils";
import { Scenario } from "Leaf.lspkg/Scenarios/scenario/Scenario";
import { expect } from "Leaf.lspkg/Utils/common/Expect";
import { sleep } from "Leaf.lspkg/Utils/common/Utils";
import { PINCH_A, PINCH_B, controller } from "./ChalklineLeafHelpers";

@component
export class ButtonReachScenario extends Scenario {
  async run(): Promise<void> {
    await sleep(1500);
    const c = controller();
    const ik = createIKInteractor();
    const reach = async (name: string): Promise<void> => {
      const it = findInteractableByName(name);
      if (!it) throw new Error(`Button "${name}" not found`);
      await ik.trigger(it);
      print(`[button-reach] pressed ${name}; mode ${c.mode}`);
      await sleep(500);
    };

    await reach("5v5 Button");
    expect(c.mode).toBe("setOut");
    c.pinchAt(PINCH_A);
    await sleep(100);
    c.pinchAt(PINCH_B);
    await sleep(500);
    expect(c.mode).toBe("check");
    await reach("Looks Right Button");
    expect(c.mode).toBe("calibrate");
    await reach("Use Stand-in Trolley Button");
    expect(c.mode).toBe("mark");
  }
}
