# Chalkline

Mark out a football pitch on your own with Snap Spectacles. Two pinches set it out square on the grass, then only the line ahead glows while you push your line marker.

Built for [Learn AR with SPECS, Round 2](https://learn-specs.devpost.com/) (deadline 7 Dec 2026, 5:00 PM ET).

> **Starter status (27 Nov 2026).** This repo holds Chalkline's tested core logic and its evaluation scripts. The Lens Studio scene, the components that draw the lines and the LEAF scenarios are still to be built with CLAD around this core. Nothing here has run on Spectacles yet.

## For judges

| What | Where |
| --- | --- |
| Demo video (under 3 min) | _YouTube link, added at submission_ |
| Try it in Lens Studio | Open this project in Lens Studio (version below), press Preview, pick **5v5** |
| The core logic | [`Assets/Scripts/Core`](Assets/Scripts/Core): plain TypeScript, no Lens Studio APIs, the same code the Lens runs |
| Proof it works | `cd tools && npm ci && npm test`: 82 tests, including the six done criteria and a full 11v11 walk |
| What was measured | [`docs/RESULTS.md`](docs/RESULTS.md): corner maths, marking order, simulated whole-pitch walks |
| What is real and what is simulated | [the section below](#what-is-real-and-what-is-simulated) |
| Planning docs from the Devpost Learn skill pack | [`devpost/`](devpost/) _(written with `plan-lens` in Lens Studio)_ |

## Who it's for

The volunteer or groundskeeper who sets out youth pitches before Saturday games. Today a new layout takes string lines, pegs, two long tapes and a helper to check each 3-4-5 corner ([Pitchcare](https://pitchcare.com/blogs/news/how-to-series-initial-line-marking-using-3-4-5-triangle), [AYSO field setup](https://wiki.ayso.org/wiki/Field_Setup)).

## What it does

1. **Pick a format.** 5v5, 7v7, 9v9 or 11v11, each in its FA colour.
2. **Set out.** Pinch the grass at corner A, walk along the goal line and pinch it again (at the next corner flag if there is one, at least 2 m on). The pitch lands on the side you face, at real size, with every corner exactly 90°.
3. **Check.** Each corner shows its angle and the diagonals show their lengths. Flip or Redo if needed.
4. **Calibrate the wheel.** Put the marker's wheel on corner A and pinch where it touches.
5. **Mark.** The next line's start glows as a ring. On a line, only the next 8 m glow, with the metres left written on the grass. Drift more than 5 cm for half a second and a nudge shows which way to steer. At the end, the next line lights up, with an arrow at the edge of view when it is behind you.
6. **Done.** A summary on the grass: lines and spots done, metres marked, metres walked with the marker up, average drift and how much paint is inside the ±5 cm tolerance, plus any stretch to re-check.

## How the core works

The Lens feeds `ChalklineEngine` the head pose every frame and the pinches; the engine returns everything to draw. It never touches the scene, so the Node tests drive it exactly as the Lens does.

| Module | Job |
| --- | --- |
| `Formats.ts` | FA youth sizes and IFAB Law 1 dimensions, line width, tolerance |
| `PitchModel.ts` | Every line as the wheel's path: half a line width inside each boundary, because Law 1 measures from the outside of the lines |
| `SetOut.ts` | Two pinches to a square pitch frame; corner checks; re-anchoring on one or two corner flags |
| `Route.ts` | The marking order: greedy, then flips, 2-opt and single moves, against the AYSO guide's order |
| `Wheel.ts` | Where the marker's wheel is, worked out from the head: a neck pivot, a glance filter, smoothing |
| `Marking.ts` | Progress along each line, the nudge, tracking gaps, corner arcs followed by eye, drift statistics |
| `ViewPolicy.ts` | What shows when: the whole pitch far away, one 8 m stretch up close |
| `Fov.ts` | Whether a point is inside the roughly 32° × 37° view, and where the edge arrow points |
| `ChalklineEngine.ts` | The whole flow behind one object: pick, set out, check, calibrate, mark, done |
| `ScriptedWalk.ts` | Scripted head poses that push a wheel along a path, for the tests and for LEAF scenarios |
| `ChalkMath.ts`, `CornerError.ts` | Vector maths and polylines; the 3-4-5 error formula |

Units are centimetres with Y up, as in Lens Studio. See [`docs/LENS_WIRING.md`](docs/LENS_WIRING.md) for how the Lens components call the engine and [`docs/LEAF_SCENARIOS.md`](docs/LEAF_SCENARIOS.md) for the six preview tests.

## Getting started

**Lens Studio.** Use the version the Round 2 resources name: 5.22 or later, or 5.23.2 if CLAD's login check fails. LEAF's docs ask for 5.25 or later, Interaction Kit 4.0.0 or later, LEAF 4.0.0 or later and the Preview set to SPECS 27; a Round 1 entry ran LEAF 2.0.2 on 5.23.2. Use the newest version where both CLAD and LEAF work, and record it here.

1. Create a project from the Spectacles Base Template.
2. Copy this repo's `Assets/Scripts/Core`, `tools`, `docs`, `.github`, `LICENSE` and `README.md` into it. Keep the template's own `AGENTS.md`, `CLAUDE.md` and root `tsconfig.json`, and add this repo's `.gitignore` lines to the template's.
3. Build the scene and components with CLAD, telling it the core already exists (prompts are in the roadmap doc).

**Node tests and evaluations** (Node 22):

```bash
cd tools
npm ci
npm test            # 82 tests
npm run coverage    # fails under 85% of lines; currently about 97%
npm run typecheck
npm run eval:corners && npm run eval:routes && npm run eval:walk
```

## Tests and evaluation

The tests check the six done criteria end to end through the engine, plus the cases that would trip it up on a real field:

- every corner 90° within 0.1°, diagonals equal within 1 cm; lines 5 cm inside each boundary;
- the whole pitch beyond 12 m, an 8 m live stretch up close, the metres left;
- a nudge on the correct side for an 8 cm drift, whichever side of the goal line the pitch is on, cleared inside 3 cm, hidden while lining up or turning a corner, and drawn 3 m ahead where the wearer is looking;
- a 2.5 s glance 40° to the side moves nothing (and, with the glance filter switched off, would have nudged for nothing);
- a tracking jump is reported as a stretch to check, not counted as marked;
- a full 11v11 walk, with the four 1 m corner arcs followed by eye;
- re-anchoring on one and two corner flags.

From [`docs/RESULTS.md`](docs/RESULTS.md): the planned order cuts the walking done with the marker lifted by 67% (5v5) to 84% (11v11) against the AYSO guide's order. In simulated walks with assumed walking sway and tracking jitter, 97% to 99.6% of the paint stayed inside ±5 cm.

## What is real and what is simulated

| Real now | Simulated or unproven |
| --- | --- |
| Pitch geometry from FA and IFAB numbers, checked by tests | Tracking accuracy and drift on real Spectacles over a 100 m line |
| Square corners by construction; the 3-4-5 error maths | World Query's pinch accuracy on grass (the set-out table assumes 3 cm) |
| The marking order and its savings against the AYSO order | Body and head sway while pushing a marker (the walk simulation's noise is assumed) |
| The engine's full flow, run in Node exactly as the Lens runs it | The preview's stand-in field and trolley: labelled as stand-ins, hidden on device |

## The rules Chalkline draws by

- [IFAB Law 1, The Field of Play](https://www.theifab.com/laws/latest/the-field-of-play/): dimensions, lines belonging to the areas they bound, lines at most 12 cm wide.
- [FA Guide to Pitch and Goalpost Dimensions](https://www.thefa.com/-/media/cfa/hampshirefa/files/facilities/pitch-and-goalpost-safety.ashx) and the [FA pitch sizes sheet](https://thefa.com/-/media/cfa/cheshirefa/files/facilities/pitch-size-metric.ashx): youth formats, colours, 3 m run-off.
- [Football Foundation line marking guide](https://footballfoundation.org.uk/support-article/football-pitch-line-marking-guide-accurate-lines-made-simple): 10 cm lines, ±5 cm accuracy for recreational use.

## Built with

TypeScript, Lens Studio, Spectacles Interaction Kit, World Query, CLAD and the Lens Studio MCP, the Devpost Learn skill pack, LEAF, Vitest, GitHub Actions.

## Credits and disclosure

The core logic, tests, evaluation scripts and this README were written with Claude (Anthropic) between 24 and 27 November 2026. Say so in the Devpost submission. The structure (tested plain-TypeScript logic that the Lens components wrap, a "For judges" table) follows Footlight, Round 1's winner.

## License

[MIT](LICENSE) © 2026 Gregory Temwa Odete
