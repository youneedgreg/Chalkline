// The buttons and the one-line instruction. Each button only calls the controller; the engine decides
// what happens. The host objects are authored in the scene; this script adds the UI Kit buttons to
// them, shows the group the current mode needs, and places it about 1 m ahead of the wearer.

import { Button } from "UIKit.lspkg/Scripts/Components/Button/Button";
import { addContentToElement } from "UIKit.lspkg/Scripts/Components/Content/ElementContentFactory";
import { FlexItem } from "UIKit.lspkg/Scripts/Components/Layout2D/Flex/FlexItem";
import { FlexLayout } from "UIKit.lspkg/Scripts/Components/Layout2D/Flex/FlexLayout";
import { FlexAlign, FlexDirection, FlexJustify, FlexWrap } from "UIKit.lspkg/Scripts/Components/Layout2D/Flex/FlexTypes";
import { FormatId } from "../Core/Formats";
import { ChalklineController } from "./ChalklineController";

const TAG = "[Chalkline UI]";
/** Big targets, about 13 x 6.5 cm at 1 m. The view is only about 57 cm wide at 1 m, so the four formats sit 2 x 2. */
const BUTTON_W = 13;
const BUTTON_H = 6.5;
const GAP = 3;
/** Groups sit this far ahead of the eyes and this far below them. */
const AHEAD_CM = 100;
const BELOW_CM = 22;
/** The instruction line sits lower and a little further, out of the way of the grass ahead. */
const TEXT_AHEAD_CM = 120;
const TEXT_BELOW_CM = 45;
/** The instruction follows lazily, only once the head has turned this far from it. */
const FOLLOW_DEG = 25;

type Group = "formats" | "check" | "calibrate" | "none";

@component
export class ChalklineUI extends BaseScriptComponent {
  @input controller: ChalklineController;

  @input formatGroup: SceneObject;
  @input button5v5: SceneObject;
  @input button7v7: SceneObject;
  @input button9v9: SceneObject;
  @input button11v11: SceneObject;

  @input checkGroup: SceneObject;
  @input flipButton: SceneObject;
  @input redoButton: SceneObject;
  @input looksRightButton: SceneObject;

  @input calibrateGroup: SceneObject;
  @input trolleyButton: SceneObject;

  @input instruction: SceneObject;

  private shown: Group | null = null;
  private text: Text;

  onAwake(): void {
    this.text = this.instruction.getComponent("Component.Text") as Text;
    if (!this.text) {
      this.text = this.instruction.createComponent("Component.Text") as Text;
      this.text.size = 48;
      this.text.horizontalAlignment = HorizontalAlignment.Center;
      this.text.textFill.color = new vec4(1, 1, 1, 1);
      this.instruction.getTransform().setLocalScale(new vec3(1.2, 1.2, 1.2));
    }
    this.createEvent("OnStartEvent").bind(() => this.build());
    this.createEvent("LateUpdateEvent").bind(() => this.onLateUpdate());
  }

  private build(): void {
    if (!this.controller) {
      print(`${TAG} no controller wired; buttons disabled`);
      return;
    }
    const c = this.controller;
    this.row(this.formatGroup, 2, 2);
    // Labels name the colour too: the FA marks each format in its own colour.
    this.button(this.button5v5, "5v5 red", () => this.pick("5v5"));
    this.button(this.button7v7, "7v7 yellow", () => this.pick("7v7"));
    this.button(this.button9v9, "9v9 blue", () => this.pick("9v9"));
    this.button(this.button11v11, "11v11 white", () => this.pick("11v11"));
    this.row(this.checkGroup, 3, 1);
    this.button(this.flipButton, "Flip", () => c.flip());
    this.button(this.redoButton, "Redo", () => c.redo());
    this.button(this.looksRightButton, "Looks right", () => c.confirmCheck());
    this.row(this.calibrateGroup, 1, 1, 1.8);
    this.button(this.trolleyButton, "Use stand-in trolley", () => c.useDefaultWheel(), 1.8);
    (this.formatGroup.getComponent(FlexLayout.getTypeName()) as FlexLayout).refreshChildren();
    (this.checkGroup.getComponent(FlexLayout.getTypeName()) as FlexLayout).refreshChildren();
    (this.calibrateGroup.getComponent(FlexLayout.getTypeName()) as FlexLayout).refreshChildren();
    print(`${TAG} buttons ready`);
  }

  private pick(id: FormatId): void {
    this.controller.selectFormat(id);
  }

  /** A grid of `cols` x `rows` buttons, wrapping row by row. */
  private row(group: SceneObject, cols: number, rows: number, widthScale = 1): void {
    const flex = group.createComponent(FlexLayout.getTypeName()) as FlexLayout;
    flex.direction = FlexDirection.Row;
    flex.wrap = FlexWrap.Wrap;
    flex.width = cols * BUTTON_W * widthScale + (cols - 1) * GAP;
    flex.height = rows * BUTTON_H + (rows - 1) * GAP;
    flex.justifyContent = FlexJustify.Center;
    flex.alignItems = FlexAlign.Center;
    flex.columnGap = GAP;
    flex.rowGap = GAP;
  }

  private button(host: SceneObject, label: string, onPress: () => void, widthScale = 1): void {
    const item = host.createComponent(FlexItem.getTypeName()) as FlexItem;
    item.overrideWidth = BUTTON_W * widthScale;
    item.overrideHeight = BUTTON_H;
    const b = host.createComponent(Button.getTypeName()) as Button;
    b.setVariant({ theme: "System3", shape: "Rectangle", style: "Primary" });
    b.size = new vec3(BUTTON_W * widthScale, BUTTON_H, 1);
    b.initialize();
    addContentToElement(host, { text: label, textSize: 40 });
    b.onTriggerUp.add(() => {
      print(`${TAG} pressed ${host.name}`);
      onPress();
    });
  }

  private onLateUpdate(): void {
    if (!this.controller) return;
    const f = this.controller.frame;
    const mode = this.controller.mode;
    const want: Group = mode === "pickFormat" ? "formats" : mode === "check" ? "check" : mode === "calibrate" ? "calibrate" : "none";
    if (want !== this.shown) {
      this.formatGroup.enabled = want === "formats";
      this.checkGroup.enabled = want === "check";
      this.calibrateGroup.enabled = want === "calibrate";
      const g = want === "formats" ? this.formatGroup : want === "check" ? this.checkGroup : want === "calibrate" ? this.calibrateGroup : null;
      // A group appears in front of the wearer and then stays put, so it can be reached.
      if (g) this.placeAhead(g, AHEAD_CM, BELOW_CM);
      this.shown = want;
    }
    // The instruction (or a set-out error in its place).
    const line = f ? (f.error ?? f.instruction) : "";
    if (this.text.text !== line) this.text.text = line;
    this.instruction.enabled = line.length > 0;
    this.followLazily();
  }

  private placeAhead(o: SceneObject, ahead: number, below: number): void {
    const cam = this.controller.cameraTransform;
    const p = cam.getWorldPosition();
    const b = cam.back;
    const flat = new vec3(b.x, 0, b.z);
    const h = flat.length > 1e-3 ? flat.normalize() : new vec3(0, 0, -1);
    const at = p.add(h.uniformScale(ahead)).add(new vec3(0, -below, 0));
    const t = o.getTransform();
    t.setWorldPosition(at);
    // Face the wearer: content reads from its +Z side.
    t.setWorldRotation(quat.lookAt(h.uniformScale(-1), vec3.up()));
  }

  private followLazily(): void {
    const cam = this.controller.cameraTransform;
    const t = this.instruction.getTransform();
    const p = cam.getWorldPosition();
    const b = cam.back;
    const flat = new vec3(b.x, 0, b.z);
    if (flat.length < 1e-3) return;
    const h = flat.normalize();
    const to = t.getWorldPosition().sub(p);
    const toFlat = new vec3(to.x, 0, to.z);
    const far = toFlat.length < 1e-3 || toFlat.normalize().dot(h) < Math.cos((FOLLOW_DEG * Math.PI) / 180);
    if (far || Math.abs(to.y + TEXT_BELOW_CM) > 30) this.placeAhead(this.instruction, TEXT_AHEAD_CM, TEXT_BELOW_CM);
  }
}
