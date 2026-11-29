// The one Lens component that talks to the engine. Every frame it reads the head pose, calls
// ChalklineEngine.step(pose, dt) and draws what comes back. Pinches and buttons become engine calls.
// No pitch logic here: anything new goes into Assets/Scripts/Core with a Node test first.

import { Interactable } from "InteractionKit.lspkg/Components/Interaction/Interactable/Interactable";
import { InteractorEvent } from "InteractionKit.lspkg/Core/Interactor/InteractorEvent";
import { InteractorInputType } from "InteractionKit.lspkg/Core/Interactor/Interactor";
import { InteractionManager } from "InteractionKit.lspkg/Core/InteractionManager/InteractionManager";
import { Vec2 } from "../Core/ChalkMath";
import { ChalklineEngine, EngineFrame, HeadPose } from "../Core/ChalklineEngine";
import { FormatId } from "../Core/Formats";
import { PitchPlan, outerCorners } from "../Core/PitchModel";
import { RoutePlan } from "../Core/Route";
import { PitchFrame, toWorld } from "../Core/SetOut";
import { PitchView } from "./PitchView";
import { CameraPoseSource, PoseSource, ScriptedPoseSource, TimedPose } from "./PoseSources";

const TAG = "[Chalkline]";
/** The stand-in trolley sits this far ahead of the eyes, where the marker's wheel would be. */
const TROLLEY_AHEAD_CM = 90;
/** The chime doesn't repeat sooner than this, however often the edge arrow comes and goes. */
const CHIME_GAP_S = 4;

@component
export class ChalklineController extends BaseScriptComponent {
  @input
  @hint("The world camera (Camera Object)")
  cameraObject: SceneObject;

  @input
  @hint("Unlit, two-sided, alpha-blended material the lines are cloned from")
  lineMaterial: Material;

  @input
  @hint("Parent for everything drawn on the grass")
  drawRoot: SceneObject;

  @input
  @hint("Stand-ins shown in the preview only (field, trolley, label); hidden on the glasses")
  standIns: SceneObject;

  @input
  @hint("The stand-in grass field; pinches on it land on the ground (preview)")
  standInField: SceneObject;

  @input
  @hint("The stand-in trolley, in place of the marker's wheel (preview)")
  standInTrolley: SceneObject;

  @input
  @hint("Scripted poses replayed per preview frame (time compression for simulated walks)")
  posesPerFrame: number = 8;

  @input
  @allowUndefined
  @hint("A short chime, played when the next start is out of view and the edge arrow appears")
  chime: AudioTrackAsset;

  private engine = new ChalklineEngine();
  private cameraT: Transform;
  private cameraPose: CameraPoseSource;
  private scripted: ScriptedPoseSource | null = null;
  private view: PitchView;
  private last: EngineFrame | null = null;
  private pinchB: Vec2 | null = null;
  private cornerCacheFrame: PitchFrame | null = null;
  private cornerCache: Vec2[] | null = null;
  private onDevice = false;
  private worldQuery: HitTestSession | null = null;
  private walkPerFrame: number | null = null;
  private audio: AudioComponent | null = null;
  private arrowWasShown = false;
  private sinceChimeS = Infinity;
  private chimes = 0;

  onAwake(): void {
    this.cameraT = this.cameraObject.getTransform();
    this.cameraPose = new CameraPoseSource(this.cameraT);
    this.view = new PitchView(this.drawRoot, this.lineMaterial, this.cameraT);
    this.onDevice = !global.deviceInfoSystem.isEditor();
    if (this.chime) {
      this.audio = this.sceneObject.createComponent("Component.AudioComponent") as AudioComponent;
      this.audio.audioTrack = this.chime;
    }
    if (this.onDevice && this.standIns) this.standIns.enabled = false;

    if (this.standInField && !this.onDevice) {
      // The field needs a collider and an Interactable for IK's ray (the mouse in the preview) to report where it hit.
      this.ensureFieldCollider();
      let it = this.standInField.getComponent(Interactable.getTypeName()) as Interactable;
      if (!it) it = this.standInField.createComponent(Interactable.getTypeName()) as Interactable;
      this.createEvent("OnStartEvent").bind(() => {
        it.onTriggerStart.add((e: InteractorEvent) => this.onFieldPinch(e));
      });
    }
    this.createEvent("OnStartEvent").bind(() => this.bindGroundPinch());
    this.createEvent("UpdateEvent").bind(() => this.onUpdate());
    print(`${TAG} ready (${this.onDevice ? "device" : "preview"})`);
  }

  // ---- what the buttons and the voice commands call

  selectFormat(id: FormatId): void {
    print(`${TAG} selectFormat ${id}`);
    this.pinchB = null;
    this.engine.selectFormat(id);
  }

  flip(): void {
    print(`${TAG} flip`);
    this.engine.flip();
  }

  redo(): void {
    print(`${TAG} redo`);
    this.pinchB = null;
    this.engine.redo();
  }

  confirmCheck(): void {
    print(`${TAG} confirmCheck`);
    this.engine.confirmCheck();
  }

  useDefaultWheel(): void {
    print(`${TAG} useDefaultWheel`);
    this.engine.useDefaultWheel();
  }

  /**
   * A pinch that hit the ground at `p`. The field's collider and World Query both end here, and LEAF
   * scenarios call it directly (a pinch on open grass is not an Interactable LEAF can press).
   */
  pinchAt(p: vec3): void {
    const before = this.engine.currentMode;
    this.engine.pinchGround({ x: p.x, y: p.y, z: p.z }, this.currentPose());
    if (before === "setOut" && this.engine.currentMode === "check") this.pinchB = { x: p.x, z: p.z };
    print(`${TAG} pinch (${p.x.toFixed(1)}, ${p.y.toFixed(1)}, ${p.z.toFixed(1)}) ${before} -> ${this.engine.currentMode}`);
  }

  // ---- the head: camera, or a scripted walk (tests and labelled "simulated walk" demos)

  /** Hold a scripted head pose instead of the camera. */
  holdPose(pose: HeadPose): void {
    this.ensureScripted(pose).hold(pose);
  }

  /** Replay a walk, `perFrame` steps per preview frame (default `posesPerFrame`). */
  playWalk(poses: TimedPose[], perFrame?: number): void {
    if (poses.length === 0) return;
    this.walkPerFrame = perFrame ?? null;
    this.ensureScripted(poses[0].pose).play(poses);
  }

  /** Back to the real camera. */
  useCamera(): void {
    this.scripted = null;
  }

  get isScripted(): boolean {
    return this.scripted !== null;
  }

  get walkRemaining(): number {
    return this.scripted ? this.scripted.remaining : 0;
  }

  /** The last frame the engine returned. */
  get frame(): EngineFrame | null {
    return this.last;
  }

  get mode(): string {
    return this.engine.currentMode;
  }

  /** Read-only views of the engine's pitch, frame and route, for scripted walks. */
  get pitchPlan(): PitchPlan | null {
    return this.engine.pitchPlan;
  }

  get pitchFrame(): PitchFrame | null {
    return this.engine.pitchFrame;
  }

  get routePlan(): RoutePlan | null {
    return this.engine.routePlan;
  }

  /** How many times the chime has played. */
  get chimeCount(): number {
    return this.chimes;
  }

  /** The pitch's outer corners A, B, C, D in world centimetres, from the engine's frame and plan. */
  get corners(): Vec2[] | null {
    const f = this.engine.pitchFrame;
    const plan = this.engine.pitchPlan;
    if (!f || !plan) return null;
    if (f !== this.cornerCacheFrame) {
      const c = outerCorners(plan);
      this.cornerCache = [c.A, c.B, c.C, c.D].map((p) => toWorld(f, p));
      this.cornerCacheFrame = f;
    }
    return this.cornerCache;
  }

  get cameraTransform(): Transform {
    return this.cameraT;
  }

  // ---- per frame

  private onUpdate(): void {
    const dt = getDeltaTime();
    if (this.scripted && this.scripted.remaining > 0) {
      const n = Math.max(1, Math.floor(this.walkPerFrame ?? this.posesPerFrame));
      for (let i = 0; i < n; i++) {
        const s = this.scripted.next();
        if (!s) break;
        this.last = this.engine.step(s.pose, s.dt);
      }
    } else {
      this.last = this.engine.step(this.currentPose(), dt);
    }
    this.view.draw(this.last, this.corners, this.pinchB, dt);
    this.placeTrolley();
    this.chimeIfNeeded(dt);
  }

  /** Something needs attention out of view: the edge arrow has just appeared. */
  private chimeIfNeeded(dt: number): void {
    this.sinceChimeS += dt;
    const shown = this.last !== null && this.last.edgeArrowRad !== null;
    if (shown && !this.arrowWasShown && this.sinceChimeS >= CHIME_GAP_S) {
      this.chimes++;
      this.sinceChimeS = 0;
      if (this.audio) this.audio.play(1);
      print(`${TAG} chime`);
    }
    this.arrowWasShown = shown;
  }

  private currentPose(): HeadPose {
    return this.poseSource().pose();
  }

  private poseSource(): PoseSource {
    return this.scripted ?? this.cameraPose;
  }

  private ensureScripted(start: HeadPose): ScriptedPoseSource {
    if (!this.scripted) this.scripted = new ScriptedPoseSource(start);
    return this.scripted;
  }

  /** The stand-in trolley: at the engine's wheel while marking, otherwise 90 cm ahead of the eyes. */
  private placeTrolley(): void {
    if (!this.standInTrolley || this.onDevice) return;
    const groundY = this.last && this.last.groundY !== null ? this.last.groundY : this.standInField.getTransform().getWorldPosition().y;
    let at: Vec2;
    if (this.last && this.last.wheel) {
      at = this.last.wheel;
    } else {
      const p = this.currentPose();
      const fl = Math.sqrt(p.forward.x * p.forward.x + p.forward.z * p.forward.z) || 1;
      at = { x: p.position.x + (p.forward.x / fl) * TROLLEY_AHEAD_CM, z: p.position.z + (p.forward.z / fl) * TROLLEY_AHEAD_CM };
    }
    this.standInTrolley.getTransform().setWorldPosition(new vec3(at.x, groundY, at.z));
  }

  // ---- pinches on the ground

  /** A thin box collider the size of the stand-in grass (its first child), so pinches anywhere on it land. */
  private ensureFieldCollider(): void {
    if (this.standInField.getComponent("Physics.ColliderComponent")) return;
    const col = this.standInField.createComponent("Physics.ColliderComponent") as ColliderComponent;
    const grass = this.standInField.getChildrenCount() > 0 ? this.standInField.getChild(0) : null;
    const s = grass ? grass.getTransform().getWorldScale() : new vec3(3300, 1, 4300);
    const box = Shape.createBoxShape();
    box.size = new vec3(s.x, 2, s.z);
    col.shape = box;
    col.fitVisual = false;
  }

  /** Preview: the mouse ray hit the stand-in field's collider. */
  private onFieldPinch(e: InteractorEvent): void {
    const hit = e.interactor ? e.interactor.targetHitInfo : null;
    if (!hit) return;
    this.pinchAt(hit.hit.position);
  }

  /**
   * Glasses: a pinch that targets no Interactable casts a World Query hit test along the hand's ray.
   * In the preview the stand-in field catches the ray first, so this rarely runs there; when it does
   * (a click past the field), the preview's World Query only reaches about 5 m (day-1 check).
   */
  private bindGroundPinch(): void {
    try {
      const wq = require("LensStudio:WorldQueryModule") as WorldQueryModule;
      const opts = HitTestSessionOptions.create();
      opts.filter = true;
      this.worldQuery = wq.createHitTestSessionWithOptions(opts);
    } catch (err) {
      print(`${TAG} World Query unavailable: ${err}`);
      return;
    }
    const interactors = InteractionManager.getInstance().getInteractorsByType(InteractorInputType.All);
    for (const it of interactors) {
      it.onTriggerStart.add((target: Interactable | null) => {
        if (target !== null || !this.worldQuery) return;
        const start = it.startPoint;
        const dir = it.direction;
        if (!start || !dir) return;
        const end = start.add(dir.uniformScale(1500));
        this.worldQuery.hitTest(start, end, (res: WorldQueryHitTestResult | null) => {
          if (res) this.pinchAt(res.position);
        });
      });
    }
  }
}
