---
status: approved
---

# Design brief: Chalkline

## The one spatial moment
I'm a volunteer marking a youth football pitch on real grass before Saturday's games, pushing a line marker with both hands. I see only the next 8 m of the line glowing on the grass ahead, the metres left standing upright at its far end, and a nudge on the side to steer toward if I drift more than 5 cm.

## Why it belongs on glasses
- Uses: draws in the world, leaves your body free (and what you see changes with where you stand)
- Why it's better than the phone or laptop version: the lines sit on the grass at the real scale of a field, both hands stay on the marker, and the view changes with distance: the whole pitch from far away, only the line ahead once I'm on it. A phone would need a hand and my eyes down. Today the same job takes string, pegs, two long tapes and a helper to check each 3-4-5 corner.

## Product or overlay
- Type: overlay: it responds to the real field and the real marker
- What the real version would sense: where I'm standing and looking (head pose), the grass under my pinches, and the marker wheel's position (calibrated once by a pinch on corner A)
- Stand-in for the preview:
  - A stand-in grass field labelled "stand-in, preview only" and hidden on device. Keep it inside the preview plaza (about 40 m wide); past that the preview world is empty.
  - A stand-in trolley that sits 90 cm ahead of the camera in place of the marker wheel.
  - Pinches land on the field through a World Query hit test. In the preview, hits only come back within about 5 m, so set-out pinches are made close by, or a physics ray hits the stand-in field's collider.
  - Long walks in tests use a scripted head pose (`ScriptedPoseSource`), labelled "simulated walk" whenever it's shown. Scripts can't move the preview camera.
- Already built: the pitch maths (set-out, route, wheel, marking, view policy, field of view) is plain TypeScript in `Assets/Scripts/Core`, with 82 Node tests passing. The Lens calls `ChalklineEngine.step(pose, dt)` and draws what comes back. How to wire it: `docs/LENS_WIRING.md`. Test plan: `docs/LEAF_SCENARIOS.md`. No logic in components: anything new goes into `Assets/Scripts/Core` with a Node test first.

## Where things live
- Where the user is looking during the main task: down at the grass ahead, about 17° below level (eyes about 1.6 m up; the view is about 32° wide × 37° tall)
- Format buttons (5v5, 7v7, 9v9, 11v11): four big buttons in their FA colours (red, yellow, blue, white), about 1 m ahead and a little below eye level (default)
- Corner dots for A and B: where I pinched on the grass
- Whole pitch: on the grass at real size (the demo uses 5v5, 37 × 27 m) with 3 m run-off; each corner shows its angle, and each diagonal its length
- Guide lines: soft ribbons 12–15 cm wide, 1 cm above the grass, in the format's colour, running 5 cm inside each boundary (Law 1)
- Live stretch: the next 8 m of the current line, full brightness
- Painted lines: dimmed, with a chalk texture
- Next start: a 60 cm ring on the grass at the start of the next line, pulsing slowly
- Metres left: text standing upright on the grass at the far end of the live stretch (about 8.9 m ahead), facing me, about 9× the size that reads at 1 m
- Nudge: two chevrons about 3.9 m ahead, on the side to steer toward
- Edge arrow: at the edge of the view, pointing at the next start when it's out of view; the only element fixed to the head
- Summary: standing 1.2 m in front of me at waist height, bright text with no panel
- Flip / Redo / Looks right buttons: beside the set-out pitch, within reach, about 1 m ahead (default)

## Hands and input
- Set out: pinch the grass at corner A, walk along the goal line, pinch again at B (at the next corner flag if there is one, at least 2 m on); the pitch lands on the side I'm facing
- Flip and Redo: buttons, the only two at set-out
- Calibrate the wheel: put the wheel on corner A's dot and pinch
- Re-anchor: pinch a corner flag while marking
- Re-mark an existing pitch: pinch two existing corner flags
- Cone placed (cone mode): pinch
- Add pitch beside (field planner): button, Flip picks the side
- Targets are big and highlight when aimed at.
- Voice: "Next", "Flip", "Redo", "Looks right", "Where next?" through Snap's ASR module. Every command keeps its button, and the buttons carry the demo. ASR works in the preview only when signed in to My Lenses with the Preview mic on, and needs internet.

## When things show
- Format buttons: show at start, hide once a format is picked
- Whole pitch: shows (faint) when I'm more than 12 m from the next line or have stood still for 3 s; hides to just the live stretch once I'm on a line
- Live stretch and metres left: show while I'm on a line
- Nudge: shows after 0.5 s more than 5 cm off the line; clears once I'm back within 3 cm
- Next start ring: shows when a line ends, lighting the next line in the computed order
- Summary: shows when the last line and spot are done
- If something needs attention out of view: a chime plus the edge arrow pointing at the next start

## Done criteria
Each one can be checked in Lens Studio's preview.
1. Two pinches draw a 37 × 27 m pitch: corners 90° ± 0.1°, diagonals equal within 1 cm.
2. Every guide line runs 5 cm inside its boundary.
3. More than 12 m from the next line, the whole pitch shows; on a line, only 8 m plus the metres left.
4. Walking 8 cm off the line shows the nudge on the correct side within 0.5 s; it clears inside 3 cm.
5. The end of a line lights the next in the computed order, with an edge arrow when it's out of view.
6. The summary's figures match the walk.
7. Re-mark: pinching two flags of an existing 5v5 pitch places the guide within 2 cm of the old corners.
8. Cone mode: for 5v5 the cone spots are the corners plus one every 5 m or less, the route visits every one, and the summary counts N of N cones.
9. Field planner: two 5v5 pitches sit 6 m apart (3 m + 3 m run-off), parallel within 0.1°.
10. Voice: each command's button triggers the same engine call as the spoken command.

## Out of scope
- Recognising grass, lines or flags: I pinch.
- Remembering pitches between sessions.
- Two people sharing one Lens.
- GPS, cloud or marking-machine links.
- An LLM in the core.

## Risks and open questions
- World Query in the preview only reaches about 5 m. A far pinch at B (6 m or more) may need the physics ray on the stand-in field.
- From eye height the whole pitch doesn't read as a shape when seen from 15 m back: it shrinks to a sliver on the horizon. Open: how the distance view and its video shot should show it.
- Lens content isn't hidden behind real objects, so the stand-in field can draw over the preview's buildings; keep it inside the plaza.
- Blue (9v9) reads worst on an additive display: check it first.
- Voice depends on a sign-in, the mic and internet; short command words may be misheard. Buttons stay primary.
- Feel unproven (only real glasses can tell): tracking drift over a 37 m line, pinch accuracy on grass, body sway, comfort over a 10-minute walk, whether World Query reaches further on device.
- The core was written before this brief, with Claude Code (24–27 Nov), and has to be disclosed in the README and on Devpost.

## Build notes for CLAD
- Build for SPECS so it runs and can be demonstrated in Lens Studio's preview. No SPECS device is available.
- Use Spectacles Interaction Kit (SIK) and UI Kit for all interactions, so they work with the mouse in Interactive Preview and with LEAF.
- Build any stand-in exactly as described above, and keep it obvious in the scene.
- Use real-world scale in centimeters. Keep content inside the user's view during the main task.
- The display is additive: black renders as transparent. Don't rely on black or very dark content to be seen; keep text light and readable from where the user stands.
- Get the basic flow working first, then add detail.
- Write LEAF scenarios for each done criterion, run them in preview, and report which pass. Say which criteria have no test.
- Don't record, identify, or follow people.

## After the build: judge it
This part is for you, after CLAD finishes.

1. **Does it work?** Ask your agent which LEAF tests passed and which done criteria have no test.
2. **Walk around it.** Open the preview in Interactive Preview. Use WASD to move, Q and E to go down and up, and right-drag (or hold Shift) to look around. Clicking acts as a pinch. Stand where a user would and look at the task.
3. **Ask the three questions.**
   - Does it use what I'm looking at?
   - Does it put something in my space, where it belongs?
   - Does it free my hands or let me keep my eyes up?
   - Would it be just as good on a phone? If so, what would make it need the glasses?
4. **Check comfort.**
   - Everything I need is in view while I do the task. Nothing sits at the edges, behind me, or stuck to my face.
   - Every control is within reach of someone standing there.
   - Text reads easily from where I stand. No dark UI disappearing.
   - Things show when needed and get out of the way.
5. **Label what you know.** Write "logic proven" next to anything the tests and preview show working, and "feel unproven" next to anything only real glasses could tell you (comfort over time, real hand tracking, real recognition).
6. **Fix with design notes, not code.** Tell your agent what to change in design terms, for example: "Move the step card 15 cm lower and next to the pan. Make the Next button twice as big. Re-run the tests." If a fix takes under a minute, like nudging a panel, do it yourself in the scene.
7. **Submit.** Record a video under 3 minutes of your Lens in the preview, public on YouTube. Make your repo public with your Lens Studio project and this `devpost/` folder. Details are on the hackathon site: https://learn-specs.devpost.com/resources
