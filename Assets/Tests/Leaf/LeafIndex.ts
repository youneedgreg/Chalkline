import { scenariosIndex } from "Leaf.lspkg/Scenarios/decorator/ScenarioIndexDecorator";
import { ScenarioMetadata } from "Leaf.lspkg/Scenarios/scenario/ScenarioMetadata";
import { InsideBoundaryScenario } from "./InsideBoundaryScenario";
import { SetOutSquareScenario } from "./SetOutSquareScenario";

// One scenario per done criterion (docs/LEAF_SCENARIOS.md). Criteria 3-10 are added as they are built.
@component
export class LeafIndex extends BaseScriptComponent {
  @scenariosIndex
  static scenariosIndex: ScenarioMetadata[] = [
    { id: "set-out-square", typename: SetOutSquareScenario.getTypeName() },
    { id: "inside-boundary", typename: InsideBoundaryScenario.getTypeName() },
  ];
}
