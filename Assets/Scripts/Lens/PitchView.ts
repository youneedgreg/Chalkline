// Draws one EngineFrame. No pitch logic lives here: every point, state and number comes from the
// engine (Assets/Scripts/Core). This file only turns them into ribbons, rings, chevrons and text.

import { Vec2, rightOf } from "../Core/ChalkMath";
import { EngineFrame, LineState } from "../Core/ChalklineEngine";
import { LineColour } from "../Core/Formats";
import { centreOf, chevronMesh, crossMesh, ribbonMesh, ringMesh } from "./Ribbon";

/** Format colours, bright enough for an additive display (black would be invisible). */
const COLOURS: Record<LineColour, vec3> = {
  red: new vec3(1.0, 0.25, 0.2),
  yellow: new vec3(1.0, 0.88, 0.2),
  blue: new vec3(0.3, 0.62, 1.0),
  white: new vec3(1.0, 1.0, 1.0),
};

const TEXT_COLOUR = new vec4(1, 1, 1, 1);
/** Ribbons sit this far above the ground so they don't z-fight it. */
const LIFT_CM = 1;
const GUIDE_WIDTH_CM = 12;
const LIVE_WIDTH_CM = 14;
/** Chalk goes down 10 cm wide (Law 1's maximum is 12 cm). */
const PAINT_WIDTH_CM = 10;
/** The next start: a ring 60 cm across, pulsing once every PULSE_S. */
const START_RING_RADIUS_CM = 30;
const PULSE_S = 1.6;
/** Metres left: about 9 times the size that reads at 1 m, its middle this far above the grass. */
const METRES_SCALE = 9;
const METRES_LIFT_CM = 22;
/** Nudge chevrons: 40 cm across, starting this far to the side of the line. */
const NUDGE_SIZE_CM = 40;
const NUDGE_SIDE_CM = 45;
/** The edge arrow: on a circle this far from the view's centre, at this distance ahead. */
const ARROW_AHEAD_CM = 100;
const ARROW_RADIUS_CM = 18;
/** The summary: 1.2 m ahead of the eyes, at waist height (about 60 cm below them). */
const SUMMARY_AHEAD_CM = 120;
const SUMMARY_BELOW_CM = 60;

interface StrokeObj {
  obj: SceneObject;
  rmv: RenderMeshVisual;
  points: Vec2[] | null;
}

export class PitchView {
  private readonly root: SceneObject;
  private readonly baseMat: Material;
  private readonly camera: Transform;
  private mats = new Map<string, Material>();
  private strokes = new Map<string, StrokeObj>();
  private spots = new Map<string, StrokeObj>();
  private painted: StrokeObj[] = [];
  private live: StrokeObj;
  private nextPath: StrokeObj;
  private corners: SceneObject[] = [];
  private angleLabels: SceneObject[] = [];
  private diagonals: StrokeObj[] = [];
  private diagonalLabels: SceneObject[] = [];
  private pinchDots: SceneObject[] = [];
  private lastCorners: Vec2[] | null = null;
  private startRing: SceneObject;
  private ringMat: Material;
  private metresLeft: SceneObject;
  private nudgeLeft: SceneObject;
  private nudgeRight: SceneObject;
  private edgeArrow: SceneObject;
  private summary: SceneObject;
  private summaryShown = false;
  private clock = 0;

  constructor(root: SceneObject, material: Material, camera: Transform) {
    this.root = root;
    this.baseMat = material;
    this.camera = camera;
    this.live = this.ribbonObj("Live stretch");
    this.nextPath = this.ribbonObj("Next path");
    const ring = ringMesh(12, 6);
    for (const k of ["A", "B", "C", "D"]) {
      this.corners.push(this.meshObj(`Corner ${k}`, ring, this.mat("white", 1)));
      this.angleLabels.push(this.label(`Angle ${k}`, 8));
    }
    for (const k of ["AC", "BD"]) {
      this.diagonals.push(this.ribbonObj(`Diagonal ${k}`));
      this.diagonalLabels.push(this.label(`Diagonal ${k} length`, 8));
    }
    const dot = ringMesh(20, 8);
    for (const k of ["A", "B"]) this.pinchDots.push(this.meshObj(`Pinch ${k}`, dot, this.mat("white", 0.9)));

    // The ring pulses, so it gets a material of its own instead of one per brightness.
    this.ringMat = this.baseMat.clone();
    this.startRing = this.meshObj("Start ring", ringMesh(START_RING_RADIUS_CM, 8, 48), this.ringMat);
    this.metresLeft = this.label("Metres left", METRES_SCALE);
    const chevrons = chevronMesh(NUDGE_SIZE_CM, 8, 2, 30);
    this.nudgeLeft = this.meshObj("Nudge left", chevrons, this.mat("white", 1));
    this.nudgeRight = this.meshObj("Nudge right", chevrons, this.mat("white", 1));
    this.edgeArrow = this.meshObj("Edge arrow", chevronMesh(8, 1.4, 2, 3.5), this.mat("white", 1));
    this.summary = this.label("Summary", 1);
  }

  draw(f: EngineFrame, corners: Vec2[] | null, pinchB: Vec2 | null, dt: number): void {
    this.clock += dt;
    const y = (f.groundY ?? 0) + LIFT_CM;
    const colour: LineColour = f.colour ?? "white";
    this.drawStrokes(f, colour, y);
    this.drawSpots(f, colour, y);
    this.drawPainted(f, y + 0.3);
    this.drawPath(this.nextPath, f.nextPath, GUIDE_WIDTH_CM, y + 0.4, this.mat(colour, 0.35));
    this.drawLive(f, colour, y + 0.5);
    this.drawCorners(f, corners, y);
    this.place(this.pinchDots[0], f.pinchA, y);
    this.place(this.pinchDots[1], f.mode === "setOut" ? null : pinchB, y);
    if (f.mode === "setOut" || f.mode === "pickFormat") this.pinchDots[1].enabled = false;
    this.drawStartRing(f, colour, y + 0.6);
    this.drawMetresLeft(f, y);
    this.drawNudge(f, y + 0.7);
    this.drawEdgeArrow(f);
    this.drawSummary(f);
  }

  // ---- strokes, spots and paint

  private drawStrokes(f: EngineFrame, colour: LineColour, y: number): void {
    const seen = new Set<string>();
    for (const s of f.strokes) {
      seen.add(s.id);
      let o = this.strokes.get(s.id);
      if (!o) {
        o = this.ribbonObj(`Line ${s.id}`);
        this.strokes.set(s.id, o);
      }
      // Points keep their identity until the pitch moves (set-out, flip, re-anchor): rebuild only then.
      if (o.points !== s.points) this.rebuild(o, s.points, GUIDE_WIDTH_CM, y);
      const a = alphaOf(s.state, f);
      o.obj.enabled = a > 0;
      if (a > 0) o.rmv.mainMaterial = this.mat(colour, a);
    }
    this.strokes.forEach((o, id) => {
      if (!seen.has(id)) o.obj.enabled = false;
    });
  }

  /** The centre and penalty spots: a small cross each, in the same states as the lines. */
  private drawSpots(f: EngineFrame, colour: LineColour, y: number): void {
    const seen = new Set<string>();
    for (const m of f.marks) {
      seen.add(m.id);
      let o = this.spots.get(m.id);
      if (!o) {
        const obj = this.meshObj(`Spot ${m.id}`, crossMesh(30, 8), this.mat(colour, 1));
        o = { obj, rmv: obj.getComponent("Component.RenderMeshVisual") as RenderMeshVisual, points: null };
        this.spots.set(m.id, o);
      }
      const a = m.state === "live" ? 1 : alphaOf(m.state, f);
      o.obj.enabled = a > 0;
      if (a > 0) {
        o.obj.getTransform().setWorldPosition(new vec3(m.at.x, y + 0.2, m.at.z));
        o.rmv.mainMaterial = this.mat(colour, a);
      }
    }
    this.spots.forEach((o, id) => {
      if (!seen.has(id)) o.obj.enabled = false;
    });
  }

  /** What has been marked, in chalk white, dimmed. Finished lines keep their points; the current one grows. */
  private drawPainted(f: EngineFrame, y: number): void {
    for (let i = 0; i < f.painted.length; i++) {
      if (!this.painted[i]) this.painted.push(this.ribbonObj(`Painted ${i}`));
      this.drawPath(this.painted[i], f.painted[i], PAINT_WIDTH_CM, y, this.mat("white", 0.5, 1));
    }
    for (let i = f.painted.length; i < this.painted.length; i++) this.painted[i].obj.enabled = false;
  }

  private drawLive(f: EngineFrame, colour: LineColour, y: number): void {
    if (!f.live || f.live.length < 2) {
      this.live.obj.enabled = false;
      return;
    }
    this.rebuild(this.live, f.live, LIVE_WIDTH_CM, y);
    this.live.rmv.mainMaterial = this.mat(colour, 1);
    this.live.obj.enabled = true;
  }

  /** A ribbon that shows `points` when there are any, rebuilt only when the array changes. */
  private drawPath(o: StrokeObj, points: Vec2[] | null, width: number, y: number, m: Material): void {
    if (!points || points.length < 2) {
      o.obj.enabled = false;
      return;
    }
    if (o.points !== points) this.rebuild(o, points, width, y);
    o.rmv.mainMaterial = m;
    o.obj.enabled = true;
  }

  // ---- while marking: the next start, metres left, the nudge, the edge arrow

  private drawStartRing(f: EngineFrame, colour: LineColour, y: number): void {
    this.place(this.startRing, f.startRing, y);
    if (!f.startRing) return;
    const c = COLOURS[colour];
    const a = 0.6 + 0.35 * Math.sin((this.clock * 2 * Math.PI) / PULSE_S);
    this.ringMat.mainPass.baseColor = new vec4(c.x, c.y, c.z, a);
  }

  private drawMetresLeft(f: EngineFrame, y: number): void {
    const m = f.metresLeft;
    this.metresLeft.enabled = m !== null;
    if (m) this.setLabel(this.metresLeft, m.text, new vec3(m.at.x, y + METRES_LIFT_CM, m.at.z));
  }

  /** Two chevrons on the side to steer toward, pointing that way, where the eyes are (3 m past the wheel). */
  private drawNudge(f: EngineFrame, y: number): void {
    const show = f.nudge !== null && f.nudgeAt !== null && f.lineDir !== null;
    this.nudgeLeft.enabled = show && f.nudge === "left";
    this.nudgeRight.enabled = show && f.nudge === "right";
    if (!show || !f.nudgeAt || !f.lineDir) return;
    const r = rightOf(f.lineDir);
    const d = f.nudge === "right" ? r : { x: -r.x, z: -r.z };
    const o = f.nudge === "right" ? this.nudgeRight : this.nudgeLeft;
    const t = o.getTransform();
    t.setWorldPosition(new vec3(f.nudgeAt.x + d.x * NUDGE_SIDE_CM, y, f.nudgeAt.z + d.z * NUDGE_SIDE_CM));
    // The chevrons point along local +x; turn that onto the steering direction.
    t.setWorldRotation(quat.angleAxis(Math.atan2(-d.z, d.x), vec3.up()));
  }

  /** The only head-locked element: an arrow at the edge of the view, pointing at what's out of it. */
  private drawEdgeArrow(f: EngineFrame): void {
    const a = f.edgeArrowRad;
    this.edgeArrow.enabled = a !== null;
    if (a === null) return;
    const cam = this.camera;
    const at = cam
      .getWorldPosition()
      .add(cam.back.uniformScale(ARROW_AHEAD_CM))
      .add(cam.right.uniformScale(Math.cos(a) * ARROW_RADIUS_CM))
      .add(cam.up.uniformScale(Math.sin(a) * ARROW_RADIUS_CM));
    const t = this.edgeArrow.getTransform();
    t.setWorldPosition(at);
    // The chevron mesh lies flat pointing +x; stand it up facing the eyes, then turn it to angle a.
    const standUp = quat.angleAxis(Math.PI / 2, vec3.right());
    t.setWorldRotation(cam.getWorldRotation().multiply(quat.angleAxis(a, vec3.forward())).multiply(standUp));
  }

  /** The summary appears once, 1.2 m ahead at waist height, and stays put so it can be read. */
  private drawSummary(f: EngineFrame): void {
    const s = f.summary;
    this.summary.enabled = s !== null;
    if (!s) {
      this.summaryShown = false;
      return;
    }
    const text = s.text.replace(/\. /g, ".\n").replace(/; /g, ";\n");
    const t = this.summary.getComponent("Component.Text") as Text;
    if (t.text !== text) t.text = text;
    if (this.summaryShown) return;
    const p = this.camera.getWorldPosition();
    const b = this.camera.back;
    const flat = new vec3(b.x, 0, b.z);
    const h = flat.length > 1e-3 ? flat.normalize() : new vec3(0, 0, -1);
    this.setLabel(this.summary, text, p.add(h.uniformScale(SUMMARY_AHEAD_CM)).add(new vec3(0, -SUMMARY_BELOW_CM, 0)));
    this.summaryShown = true;
  }

  // ---- the check: corners, angles, diagonals

  private drawCorners(f: EngineFrame, corners: Vec2[] | null, y: number): void {
    const show = corners !== null && f.mode !== "setOut" && f.mode !== "pickFormat";
    for (let i = 0; i < 4; i++) this.corners[i].enabled = show;
    const checking = show && f.checks !== null;
    for (const l of this.angleLabels) l.enabled = checking;
    for (const d of this.diagonals) d.obj.enabled = checking;
    for (const l of this.diagonalLabels) l.enabled = checking;
    if (!show || !corners) return;

    if (corners !== this.lastCorners) {
      for (let i = 0; i < 4; i++) this.corners[i].getTransform().setWorldPosition(new vec3(corners[i].x, y + 0.5, corners[i].z));
      this.rebuild(this.diagonals[0], [corners[0], corners[2]], 6, y);
      this.rebuild(this.diagonals[1], [corners[1], corners[3]], 6, y);
      this.lastCorners = corners;
    }
    if (!checking || !f.checks) return;
    const c = centreOf(corners);
    for (let i = 0; i < 4; i++) {
      // Each angle stands just inside its corner, 60 cm up, facing the wearer.
      const p = corners[i];
      const dx = c.x - p.x;
      const dz = c.z - p.z;
      const l = Math.sqrt(dx * dx + dz * dz) || 1;
      this.setLabel(this.angleLabels[i], `${f.checks.anglesDeg[i].toFixed(1)}°`, new vec3(p.x + (dx / l) * 150, y + 60, p.z + (dz / l) * 150));
    }
    for (let i = 0; i < 2; i++) {
      // Each diagonal's length stands a third of the way along it, so the two labels don't meet in the middle.
      const a = corners[i];
      const b = corners[i + 2];
      const at = new vec3(a.x + (b.x - a.x) / 3, y + 60, a.z + (b.z - a.z) / 3);
      this.setLabel(this.diagonalLabels[i], `${(f.checks.diagonalsCm[i] / 100).toFixed(2)} m`, at);
    }
    for (const d of this.diagonals) d.rmv.mainMaterial = this.mat("white", 0.35);
  }

  // ---- helpers

  private child(name: string): SceneObject {
    const o = global.scene.createSceneObject(name);
    o.setParent(this.root);
    return o;
  }

  private meshObj(name: string, mesh: RenderMesh, m: Material): SceneObject {
    const o = this.child(name);
    const rmv = o.createComponent("Component.RenderMeshVisual") as RenderMeshVisual;
    rmv.mesh = mesh;
    rmv.mainMaterial = m;
    o.enabled = false;
    return o;
  }

  private ribbonObj(name: string): StrokeObj {
    const obj = this.child(name);
    const rmv = obj.createComponent("Component.RenderMeshVisual") as RenderMeshVisual;
    obj.enabled = false;
    return { obj, rmv, points: null };
  }

  private rebuild(o: StrokeObj, points: Vec2[], width: number, y: number): void {
    const c = centreOf(points);
    o.obj.getTransform().setWorldPosition(new vec3(c.x, y, c.z));
    o.obj.getTransform().setWorldRotation(quat.quatIdentity());
    const m = ribbonMesh(points, width, c);
    if (m) o.rmv.mesh = m;
    o.points = points;
  }

  /** World-space text. At scale 1, size 48 letters are about 3 cm tall: readable at 1 m. */
  private label(name: string, scale: number): SceneObject {
    const o = this.child(name);
    const t = o.createComponent("Component.Text") as Text;
    t.size = 48;
    t.textFill.color = TEXT_COLOUR;
    t.horizontalAlignment = HorizontalAlignment.Center;
    t.verticalAlignment = VerticalAlignment.Center;
    o.getTransform().setLocalScale(new vec3(scale, scale, scale));
    o.enabled = false;
    return o;
  }

  private setLabel(o: SceneObject, text: string, at: vec3): void {
    const t = o.getComponent("Component.Text") as Text;
    if (t.text !== text) t.text = text;
    const tr = o.getTransform();
    tr.setWorldPosition(at);
    // Stand upright and face the wearer (text reads from its +Z side).
    const cam = this.camera.getWorldPosition();
    const to = new vec3(cam.x - at.x, 0, cam.z - at.z);
    if (to.length > 1e-3) tr.setWorldRotation(quat.lookAt(to.normalize(), vec3.up()));
  }

  private place(o: SceneObject, p: Vec2 | null, y: number): void {
    o.enabled = p !== null;
    if (p) o.getTransform().setWorldPosition(new vec3(p.x, y + 0.5, p.z));
  }

  /**
   * A material per colour, brightness and chalkiness, cloned once from the line material.
   * `chalk` 0 is a clean guide with soft edges; 1 is painted chalk (grain, ragged edges).
   */
  private mat(colour: LineColour, alpha: number, chalk = 0): Material {
    const key = `${colour}:${alpha.toFixed(2)}:${chalk}`;
    let m = this.mats.get(key);
    if (!m) {
      m = this.baseMat.clone();
      const c = COLOURS[colour];
      m.mainPass.baseColor = new vec4(c.x, c.y, c.z, alpha);
      m.mainPass.chalk = chalk;
      this.mats.set(key, m);
    }
    return m;
  }
}

/** How bright a guide line is: faint when only the whole-pitch view wants it, dimmed once painted. */
function alphaOf(state: LineState, f: EngineFrame): number {
  if (f.mode === "check" || f.mode === "calibrate") return 0.75;
  const states: Record<LineState, number> = {
    todo: f.showWholePitch ? 0.3 : 0,
    next: 0.45,
    // The live stretch draws the bright part; the rest of the current line stays faint.
    live: 0.3,
    // The chalk (drawPainted) shows what was marked; the guide underneath fades back.
    done: 0.2,
  };
  return states[state];
}

