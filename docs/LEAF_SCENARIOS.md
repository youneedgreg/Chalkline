# LEAF scenarios: the six done criteria in the Lens Studio preview

One scenario per done criterion, so each one is checked in the preview as well as in Node. The Node versions are in `tools/test/engine.test.ts`; the scenarios below assert the same things on the scene, which makes them an independent check of what is drawn.

## Setup

- [LEAF's docs](https://docs.lensstudio.com/build-with-ai/clad/tools/test-your-lens-with-leaf?target=specs) ask for Lens Studio 5.25 or later, Interaction Kit 4.0.0 or later, LEAF 4.0.0 or later from the Asset Library, and the Preview set to SPECS 27. A Round 1 entry ran LEAF 2.0.2 on Lens Studio 5.23.2. Record the versions that worked in the README.
- Install with the `/specs-leaf-install-packages` skill, write with `/specs-leaf-write-scenarios`, run with `/specs-leaf-run-in-preview`.
- A scenario extends `Scenario` with an async `run()`, and is registered in the `@scenariosIndex` array of `ScenarioMetadata` entries (`id`, `typename`).
- Buttons are pressed through `DefaultLeafInteractor` (`trigger`); objects are found with `findInteractableByName` and `findSceneObjectByName`; checks use LEAF's `expect` (`toBe`, `toBeCloseTo`, `toBeLessThan` and the rest). Results appear in the Logger as `PASSED: <id>` or `FAILED: <id>`.
- LEAF simulates Interaction Kit input on `Interactable`s. A pinch on open ground is not one, so scenarios call the controller's `pinchAt(worldPoint)` test hook for set-out and calibration pinches.
- LEAF documents no way to move the camera, so the controller's `ScriptedPoseSource` stands in for the head (the pose override). Footlight did the same in Round 1. LEAF's `IKBodyInteractor` simulates a full body; check whether it can walk the head before relying on the override.
- Long walks are time-compressed: several scripted poses per preview frame, each with its own `dt`.

## The scenarios

| Id | Done criterion | Steps | Asserts on the scene |
| --- | --- | --- | --- |
| `set-out-square` | 1. A 37 × 27 m pitch, square | Trigger 5v5; pinch A at the origin; pinch B 6 m along x, facing the pitch side | The four corner markers' world positions give angles of 90° ± 0.1° and diagonals equal within 1 cm, and 3,700 × 2,700 cm sides |
| `inside-boundary` | 2. Lines 5 cm inside | Same set-out | The near goal line ribbon's centre sits 5 cm inside corner A's edge; the A-side touchline's likewise |
| `distance-view` | 3. Whole pitch far, 8 m close | Use the stand-in trolley; stand 15 m from the first line; then walk onto it 4 m | Far: the whole-pitch object is enabled, no live stretch. On the line: the live stretch is at most 8 m long, the metres-left text reads 23 m |
| `nudge-side` | 4. Nudge on the right side | Walk the first line 8 cm right of it from 2 m to 12 m | The left nudge appears within 1 s of the drift starting and the right one never does; it is gone within 0.5 s of returning to the line |
| `next-line` | 5. The next line lights up | Walk the first four lines; at the end of the fourth, look away from the next start | The penalty area's start ring is enabled; the edge arrow is enabled while looking away and disabled when looking at the ring |
| `summary` | 6. The summary matches the walk | Walk the whole 5v5 route, 2 cm right of every line | The summary text reads 7 of 7 lines and 3 of 3 spots, marked metres within 1.4 m of the pitch's 216 m, average drift between 1.5 and 3 cm |

## Reporting

Paste each run's pass and fail lines, with the measured values, into the README's test table. If a scenario fails in the preview but its Node twin passes, the bug is in the Lens wiring, not the core.
