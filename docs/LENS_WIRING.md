# Wiring the Lens to the core

The Lens components are thin: they read the head pose and the pinches, call `ChalklineEngine`, and draw what it returns. All logic stays in `Assets/Scripts/Core`, where the Node tests cover it. This is the brief for CLAD; anything marked **check** is a Lens Studio detail to confirm in the editor, not something the core assumes.

## Units and axes

- Centimetres, Y up, the same as Lens Studio's world.
- The ground is the plane `y = frame.groundY` (set by the first set-out pinch). Every 2D point the engine returns is `{x, z}` on that plane; draw it at `y = groundY + 1` so it does not z-fight the ground.
- `HeadPose.forward` is the direction the eyes look. Lens Studio cameras look along their local −Z, so this is the camera transform's back vector. **Check:** walk forward in the preview and confirm the wheel (`frame.wheel`) lands about 90 cm ahead of you, not behind.

## One controller component

`ChalklineController` (a `BaseScriptComponent`) owns one `ChalklineEngine` and runs every frame:

```ts
const head: HeadPose = poseSource.pose();            // camera, or a scripted walk in LEAF and labelled demos
const frame = engine.step(head, getDeltaTime());     // seconds
draw(frame);
```

| Lens event | Engine call |
| --- | --- |
| Format button (5v5, 7v7, 9v9, 11v11) | `selectFormat(id)` |
| A pinch that hits the ground | `pinchGround(hitPoint, head)`: the same call sets out A and B, calibrates the wheel, and re-anchors on a corner flag while marking |
| Flip, during the check | `flip()` |
| Redo | `redo()` |
| "Looks right", after the check | `confirmCheck()` |
| "Use stand-in trolley" (preview only) | `useDefaultWheel()` |
| Next pitch | `selectFormat(id)` again |

**Pinch to ground point.** On the glasses: the [World Query Module](https://developers.snap.com/spectacles/about-spectacles-features/apis/world-query). `require('LensStudio:WorldQueryModule')`, then `createHitTestSessionWithOptions(options)` with `options.filter = true` (smooths jitter) and `options.classification = true` (so you can keep only ground hits), then `hitTest(rayStart, rayEnd, callback)` along the hand's targeting ray. The result carries the hit's world position, normal and classification, or is null when the ray falls outside the view. Keeping only `SurfaceClassification.Ground` hits is semantic hit testing, which needs Experimental APIs turned on in the project settings (and, by the earlier research, Lens Scripting 377 or later). Snap's page says the hit test can be tried in the preview by moving the mouse and tapping; if it doesn't hit the stand-in field there, use a physics ray against the field's collider. **Check** which on day 1 and write it in the README.

**Test hook.** LEAF drives Interaction Kit `Interactable`s; a pinch on open ground is not one. Give the controller a `pinchAt(worldPoint)` method that does what a ground pinch does, for LEAF scenarios only.

**Pose source.** An interface with one method, `pose(): HeadPose`. `CameraPoseSource` reads the camera. `ScriptedPoseSource` replays poses from `ScriptedWalk.routePoses(...)`, several per frame when time is compressed, each with its own `dt`. Anything filmed with the scripted source is labelled "simulated walk" on screen.

## Drawing the frame

| Field | What to draw | Notes |
| --- | --- | --- |
| `strokes[]` with `state` | `todo`: faint, only when `showWholePitch`. `next`: faint. `live`: nothing extra (see `live`). `done`: the FA colour, dimmed | `points` arrays keep their identity until the frame changes (set-out, flip, re-anchor): rebuild those meshes only then |
| `nextPath` | The next line's path, faint | Shown while walking to it, within 12 m |
| `startRing` | A glowing ring about 60 cm across, where the next line starts | The wheel must come within 30 cm |
| `live` | The next 8 m of the current line, bright | Rebuild each frame; it is short |
| `metresLeft` | `text` standing upright on the grass at `at`, the far end of the live stretch, facing the wearer | Up to 8 m from the wheel: about 9 times the size that reads at 1 m. Lying flat it would need about 50 times, because the grass is seen at 10° there |
| `painted` | What has been marked: finished lines plus the marked part of the current one | The current one changes each frame |
| `nudge`, `nudgeAt`, `lineDir` | `left` or `right`, from the wearer's point of view: chevrons on the grass at `nudgeAt`, on that side of the line (the wearer's right is `rightOf(lineDir)`), pointing the way to steer | `nudgeAt` is 3 m ahead of the wheel, where the eyes are: the wheel is about 60° below them, outside the view. Hidden while lining up at a start and for 0.5 s after a turn; the engine handles this |
| `edgeArrowRad` | When not null, an arrow at the edge of the view: 0 points right, π/2 up | The only element locked to the head |
| `checks` | During the check: each corner's angle (A, B, C, D) beside it, the two diagonals along them | Shows the pitch is square |
| `marks[]` | A small cross for each spot (centre, penalty marks) | Same states as strokes |
| `instruction` | Short text low in the view or on the grass by the wheel | One line |
| `summary` | `text` standing about 1.2 m in front of the wearer at waist height, facing them, when marking ends | Inside Snap's 0.6 to 1.6 m comfort range. Bright text, no dark panel: the display is additive |
| `error` | Show it in place of `instruction` | Set-out errors only |

Line ribbons are 12 to 15 cm wide with a soft edge; a 10 cm line 30 m away is a few pixels wide in the narrow view and flickers. Colours: the format's `colour` (red 5v5, yellow 7v7, blue 9v9, white 11v11), the live stretch brighter than the rest.

## Performance

In Node on a laptop the engine step takes about 10 to 20 µs a frame, including a full 11v11 pitch. The meshes are the cost: build the pitch's ribbons once per frame change, and only the live stretch and the current painted stretch each frame.

## What not to do

- Do not reimplement geometry, the marking order, the nudge or the statistics in a component. If something is missing, add it to the core with a test.
- Do not show the stand-in trolley or field on the glasses.
- Do not put a panel in front of the wearer while they mark.
