import { scenariosIndex } from "Leaf.lspkg/Scenarios/decorator/ScenarioIndexDecorator";
import { ScenarioMetadata } from "Leaf.lspkg/Scenarios/scenario/ScenarioMetadata";
import { ButtonReachScenario } from "./ButtonReachScenario";
import { DistanceViewScenario } from "./DistanceViewScenario";
import { InsideBoundaryScenario } from "./InsideBoundaryScenario";
import { NextLineScenario } from "./NextLineScenario";
import { NudgeSideScenario } from "./NudgeSideScenario";
import { SetOutSquareScenario } from "./SetOutSquareScenario";
import { SummaryScenario } from "./SummaryScenario";

// One scenario per done criterion (docs/LEAF_SCENARIOS.md), plus a reachability check with LEAF's
// inverse-kinematics body. Criteria 7-10 are added as they are built.
@component
export class LeafIndex extends BaseScriptComponent {
  @scenariosIndex
  static scenariosIndex: ScenarioMetadata[] = [
    { id: "set-out-square", typename: SetOutSquareScenario.getTypeName() },
    { id: "inside-boundary", typename: InsideBoundaryScenario.getTypeName() },
    { id: "distance-view", typename: DistanceViewScenario.getTypeName() },
    { id: "nudge-side", typename: NudgeSideScenario.getTypeName() },
    { id: "next-line", typename: NextLineScenario.getTypeName() },
    { id: "summary", typename: SummaryScenario.getTypeName() },
    { id: "button-reach", typename: ButtonReachScenario.getTypeName() },
  ];
}
