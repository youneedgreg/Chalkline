// Draws one EngineFrame. No pitch logic lives here: every point, state and number comes from the
// engine (Assets/Scripts/Core). This file only turns them into ribbons, rings and text.

import { Vec2 } from "../Core/ChalkMath";
import { DrawStroke, EngineFrame, LineState } from "../Core/ChalklineEngine";
import { LineColour } from "../Core/Formats";
import { centreOf, ribbonMesh, ringMesh } from "./Ribbon";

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
  private live: StrokeObj;
  private corners: SceneObject[] = [];
  private angleLabels: SceneObject[] = [];
  private diagonals: StrokeObj[] = [];
  private diagonalLabels: SceneObject[] = [];
  private pinchDots: SceneObject[] = [];
  private lastCorners: Vec2[] | null = null;

  constructor(root: SceneObject, material: Material, camera: Transform) {
    this.root = root;
    this.baseMat = material;
    this.camera = camera;
    this.live = this.ribbonObj("Live stretch");
    const ring = ringMesh(12, 6);
    for (const k of ["A", "B", "C", "D"]) {
      const c = this.child(`Corner ${k}`);
      const rmv = c.createComponent("Component.RenderMeshVisual") as RenderMeshVisual;
      rmv.mesh = ring;
      rmv.mainMaterial = this.mat("white", 1);
      c.enabled = false;
      this.corners.push(c);
      this.angleLabels.push(this.label(`Angle ${k}`));
    }
    for (const k of ["AC", "BD"]) {
      const d = this.ribbonObj(`Diagonal ${k}`);
      this.diagonals.push(d);
      this.diagonalLabels.push(this.label(`Diagonal ${k} length`));
    }
    const dot = ringMesh(20, 8);
    for (const k of ["A", "B"]) {
      const p = this.child(`Pinch ${k}`);
      const rmv = p.createComponent("Component.RenderMeshVisual") as RenderMeshVisual;
      rmv.mesh = dot;
      rmv.mainMaterial = this.mat("white", 0.9);
      p.enabled = false;
      this.pinchDots.push(p);
    }
  }

  draw(f: EngineFrame, corners: Vec2[] | null, pinchB: Vec2 | null): void {
    const y = (f.groundY ?? 0) + LIFT_CM;
    const colour: LineColour = f.colour ?? "white";
    this.drawStrokes(f, colour, y);
    this.drawLive(f, colour, y + 0.5);
    this.drawCorners(f, corners, y);
    this.place(this.pinchDots[0], f.pinchA, y);
    this.place(this.pinchDots[1], f.mode === "setOut" ? null : pinchB, y);
    if (f.mode === "setOut" || f.mode === "pickFormat") this.pinchDots[1].enabled = false;
  }

  // ---- strokes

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
      const a = alphaOf(s, f);
      o.obj.enabled = a > 0;
      if (a > 0) o.rmv.mainMaterial = this.mat(colour, a);
    }
    this.strokes.forEach((o, id) => {
      if (!seen.has(id)) o.obj.enabled = false;
    });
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

  private label(name: string): SceneObject {
    const o = this.child(name);
    const t = o.createComponent("Component.Text") as Text;
    t.size = 48;
    t.textFill.color = TEXT_COLOUR;
    t.horizontalAlignment = HorizontalAlignment.Center;
    t.verticalAlignment = VerticalAlignment.Center;
    // World-space text: about 25 cm tall letters, readable from across the corner.
    o.getTransform().setLocalScale(new vec3(8, 8, 8));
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

  /** A material per colour and brightness, cloned once from the line material. */
  private mat(colour: LineColour, alpha: number): Material {
    const key = `${colour}:${alpha.toFixed(2)}`;
    let m = this.mats.get(key);
    if (!m) {
      m = this.baseMat.clone();
      const c = COLOURS[colour];
      m.mainPass.baseColor = new vec4(c.x, c.y, c.z, alpha);
      this.mats.set(key, m);
    }
    return m;
  }
}

/** How bright a guide line is: faint when only the whole-pitch view wants it, dimmed when painted. */
function alphaOf(s: DrawStroke, f: EngineFrame): number {
  if (f.mode === "check" || f.mode === "calibrate") return 0.75;
  const states: Record<LineState, number> = {
    todo: f.showWholePitch ? 0.3 : 0,
    next: 0.45,
    // The live stretch draws the bright part; the rest of the current line stays faint.
    live: 0.3,
    done: 0.6,
  };
  return states[s.state];
}
