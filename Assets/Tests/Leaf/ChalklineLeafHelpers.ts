// Shared steps for the Chalkline LEAF scenarios. Everything is measured on the scene (the drawn
// corner markers and line objects), not read back from the engine, so these are an independent
// check of what is drawn. The Node twins live in tools/test/engine.test.ts.

import { DefaultLeafInteractor } from "Leaf.lspkg/Interactors/interactor/DefaultLeafInteractor";
import { findInteractableByName } from "Leaf.lspkg/Interactors/InteractableUtils";
import { findSceneObjectByName, sleep } from "Leaf.lspkg/Utils/common/Utils";
import { ChalklineController } from "../../Scripts/Lens/ChalklineController";

/** The stand-in field's top surface (its collider is 2 cm thick around y = -173). */
export const GROUND_Y = -172;

/** The demo set-out: A 13.5 m to the left, B 6 m along the goal line toward +x, the pitch running into -z. */
export const PINCH_A = new vec3(-1350, GROUND_Y, -300);
export const PINCH_B = new vec3(-750, GROUND_Y, -300);

export function controller(): ChalklineController {
  const o = findSceneObjectByName("Chalkline Controller");
  if (!o) throw new Error("Chalkline Controller not found");
  const c = o.getComponent(ChalklineController.getTypeName()) as ChalklineController;
  if (!c) throw new Error("ChalklineController component not found");
  return c;
}

/** Press a UI Kit button by its host object's name. */
export async function press(name: string): Promise<void> {
  const it = findInteractableByName(name);
  if (!it) throw new Error(`Button "${name}" not found`);
  await new DefaultLeafInteractor().trigger(it);
  await sleep(300);
}

/**
 * Picks 5v5 with its button, then pinches A and B standing behind the goal line facing -z (into the
 * pitch side), the way the brief describes. The head is held by the scripted pose source.
 */
export async function setOut5v5(): Promise<ChalklineController> {
  const c = controller();
  await press("5v5 Button");
  if (c.mode !== "setOut") throw new Error(`Expected setOut after 5v5, got ${c.mode}`);
  c.holdPose({ position: { x: -1050, y: GROUND_Y + 160, z: 0 }, forward: { x: 0, y: -0.29, z: -0.957 } });
  await sleep(100);
  c.pinchAt(PINCH_A);
  await sleep(100);
  c.pinchAt(PINCH_B);
  await sleep(500);
  return c;
}

/** World position of a drawn object, flattened to the ground plane. */
export function groundPos(name: string): vec3 {
  const o = findSceneObjectByName(name);
  if (!o) throw new Error(`${name} not found`);
  const p = o.getTransform().getWorldPosition();
  return new vec3(p.x, 0, p.z);
}

/** Interior angle at `at` between the directions to `prev` and `next`, degrees. */
export function angleDeg(prev: vec3, at: vec3, next: vec3): number {
  const a = prev.sub(at).normalize();
  const b = next.sub(at).normalize();
  return (Math.acos(Math.max(-1, Math.min(1, a.dot(b)))) * 180) / Math.PI;
}

/** Distance from p to the line through a and b, positive on the side of `inside`. */
export function signedDistance(p: vec3, a: vec3, b: vec3, inside: vec3): number {
  const u = b.sub(a).normalize();
  const n = new vec3(-u.z, 0, u.x);
  const d = p.sub(a).dot(n);
  const s = inside.sub(a).dot(n);
  return s >= 0 ? d : -d;
}
