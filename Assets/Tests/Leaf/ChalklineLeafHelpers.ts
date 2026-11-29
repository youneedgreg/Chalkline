// Shared steps for the Chalkline LEAF scenarios. Everything is measured on the scene (the drawn
// corner markers and line objects), not read back from the engine, so these are an independent
// check of what is drawn. The Node twins live in tools/test/engine.test.ts.

import { DefaultLeafInteractor } from "Leaf.lspkg/Interactors/interactor/DefaultLeafInteractor";
import { findInteractableByName } from "Leaf.lspkg/Interactors/InteractableUtils";
import { findSceneObjectByName, nextFrame, sleep } from "Leaf.lspkg/Utils/common/Utils";
import { HeadPose } from "../../Scripts/Core/ChalklineEngine";
import { Vec2, normalize, sub } from "../../Scripts/Core/ChalkMath";
import { stepPath } from "../../Scripts/Core/Route";
import { toWorld } from "../../Scripts/Core/SetOut";
import { ChalklineController } from "../../Scripts/Lens/ChalklineController";
import { TimedPose } from "../../Scripts/Lens/PoseSources";

/** The scripted walks run at 30 poses a second of simulated time, as in the Node tests. */
export const WALK_DT = 1 / 30;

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

/** Set out 5v5, press Looks right, then Use stand-in trolley: the wheel is 90 cm ahead of the eyes. */
export async function startMarking(): Promise<ChalklineController> {
  const c = await setOut5v5();
  await press("Looks Right Button");
  await press("Use Stand-in Trolley Button");
  if (c.mode !== "mark") throw new Error(`Expected mark, got ${c.mode}`);
  return c;
}

/**
 * The core's scripted poses stand on y = 0; the stand-in field is at GROUND_Y. Lift them onto it so
 * the eyes are 1.6 m above the grass, and give each its share of simulated time.
 */
export function onField(poses: HeadPose[]): TimedPose[] {
  return poses.map((p) => ({ pose: { position: { x: p.position.x, y: p.position.y + GROUND_Y, z: p.position.z }, forward: p.forward }, dt: WALK_DT }));
}

/** Play a simulated walk and wait until every pose has gone through the engine. */
export async function walk(c: ChalklineController, poses: HeadPose[], perFrame: number, maxSeconds = 120): Promise<void> {
  c.playWalk(onField(poses), perFrame);
  const t0 = getTime();
  while (c.walkRemaining > 0) {
    if (getTime() - t0 > maxSeconds) throw new Error(`Walk still running after ${maxSeconds} s (${c.walkRemaining} poses left)`);
    await nextFrame();
  }
  await nextFrame();
}

/** Hold one head pose (lifted onto the field) for `seconds` of preview time. */
export async function holdOnField(c: ChalklineController, p: HeadPose, seconds: number): Promise<void> {
  c.holdPose(onField([p])[0].pose);
  await sleep(seconds * 1000);
}

/** Route step k's wheel path in world terms, and its direction at the start. */
export function stepLine(c: ChalklineController, k: number): { path: Vec2[]; dir: Vec2; id: string } {
  const plan = c.pitchPlan;
  const f = c.pitchFrame;
  const route = c.routePlan;
  if (!plan || !f || !route) throw new Error("No pitch to walk");
  const st = route.steps[k];
  const path = stepPath(plan, st).map((p) => toWorld(f, p));
  const dir = path.length > 1 ? normalize(sub(path[1], path[0])) : { x: 0, z: -1 };
  return { path, dir, id: st.id };
}

export function isOn(name: string): boolean {
  const o = findSceneObjectByName(name);
  if (!o) throw new Error(`${name} not found`);
  return o.enabled;
}

export function textOf(name: string): string {
  const o = findSceneObjectByName(name);
  if (!o) throw new Error(`${name} not found`);
  return (o.getComponent("Component.Text") as Text).text;
}
