// Where the line marker's wheel is, worked out from the wearer's head.
//
// The glasses track the head, not the marker. The wheel sits a fixed distance ahead of the wearer
// while they push, so one calibration pinch (wheel on a known dot) gives its offset in the wearer's frame.
//
// Two things would throw that off, and both are handled here:
// - Turning the head moves the eyes, because the neck turns behind them. Offsets are measured from a
//   point NECK_CM behind the eyes, which stays put when the head turns.
// - A glance at the next flag is not a turn of the marker. HeadingFilter ignores looks away from the
//   walking direction unless the body goes that way too, or the wearer stands and holds the look.
//
// In the Lens Studio preview a stand-in trolley sits 90 cm ahead of the camera.

import { Vec2, add, clamp, degToRad, dot, length, lerp, normalize, rightOf, scale, sub } from "./ChalkMath";

export interface WheelOffset {
  /** How far ahead of the eyes, along the walking direction. */
  forwardCm: number;
  /** How far to the right of the eyes. */
  rightCm: number;
}

/** How far the eyes sit in front of the neck's turning axis. A rough figure: tune it on the glasses. */
export const NECK_CM = 9;

/** The preview's stand-in trolley: 90 cm ahead of the camera, so 90 + NECK_CM ahead of the neck point. */
export const DEFAULT_WHEEL: WheelOffset = { forwardCm: 90 + NECK_CM, rightCm: 0 };

/** The point on the ground below the neck's turning axis, from the eye position and where the head looks. */
export function neckPoint(eye: Vec2, look: Vec2, neckCm = NECK_CM): Vec2 {
  return sub(eye, scale(look, neckCm));
}

export function wheelPosition(head: Vec2, heading: Vec2, off: WheelOffset): Vec2 {
  return add(head, add(scale(heading, off.forwardCm), scale(rightOf(heading), off.rightCm)));
}

/** The offset that puts the wheel on `wheelAt` for this head position and heading. */
export function calibrateWheel(head: Vec2, heading: Vec2, wheelAt: Vec2): WheelOffset {
  const d = sub(wheelAt, head);
  return { forwardCm: dot(d, heading), rightCm: dot(d, rightOf(heading)) };
}

/**
 * Exponential smoothing for the wheel position. Head tracking jitters; a 0.15 s time constant
 * steadies the nudge without lagging a walking pace by more than a few centimetres.
 */
export class WheelSmoother {
  private last: Vec2 | null = null;

  constructor(private readonly tauS = 0.15) {}

  step(p: Vec2, dt: number): Vec2 {
    if (this.last === null || dt <= 0 || this.tauS <= 0) {
      this.last = p;
      return p;
    }
    const k = 1 - Math.exp(-dt / this.tauS);
    this.last = { x: this.last.x + (p.x - this.last.x) * k, z: this.last.z + (p.z - this.last.z) * k };
    return this.last;
  }

  reset(): void {
    this.last = null;
  }
}

export interface HeadingConfig {
  /** A look further than this from the marker's heading is a glance, not a turn. */
  gateDeg: number;
  /** Inside the gate the heading follows the head with this time constant. */
  followTauS: number;
  /** Standing still, a look held beyond the gate this long is a turn on the spot. */
  turnHoldS: number;
  /** Walking speed is smoothed with this time constant. */
  velocityTauS: number;
  /** Faster than this is walking. */
  movingCmPerS: number;
  /** Faster than this is not a person pushing a marker: tracking jumped. */
  jumpCmPerS: number;
}

export const DEFAULT_HEADING: HeadingConfig = {
  gateDeg: 30,
  // As short as the wheel smoother's: on a 6 m circle walked at 1.2 m/s, a first-order filter lags the
  // turn by rate x tau = 0.2 rad/s x 0.15 s, which puts the wheel 3 cm outside the line.
  followTauS: 0.15,
  turnHoldS: 0.4,
  velocityTauS: 0.3,
  movingCmPerS: 30,
  jumpCmPerS: 400,
};

/** Which way the marker points, from where the head looks and where the wearer walks. */
export class HeadingFilter {
  private h: Vec2 | null = null;
  private beyondS = 0;
  private vel: Vec2 = { x: 0, z: 0 };
  private last: Vec2 | null = null;
  private jump = false;
  private turn = false;

  constructor(private readonly cfg: HeadingConfig = DEFAULT_HEADING) {}

  /** True when the last step saw the wearer move faster than anyone walks (a tracking jump). */
  get jumped(): boolean {
    return this.jump;
  }

  /** True when the last step accepted a new direction in one go (a turn, not a drift). */
  get turned(): boolean {
    return this.turn;
  }

  /** True while the wearer stands looking away and a turn may be coming: the heading is not to be trusted yet. */
  get pendingTurn(): boolean {
    return this.beyondS > 0;
  }

  reset(heading: Vec2 | null = null): void {
    this.h = heading;
    this.beyondS = 0;
    this.vel = { x: 0, z: 0 };
    this.last = null;
    this.jump = false;
    this.turn = false;
  }

  step(ground: Vec2, look: Vec2, dt: number): Vec2 {
    this.jump = false;
    this.turn = false;
    if (this.last !== null && dt > 0) {
      const v = scale(sub(ground, this.last), 1 / dt);
      if (length(v) > this.cfg.jumpCmPerS) {
        this.jump = true;
        this.vel = { x: 0, z: 0 };
      } else {
        this.vel = lerp(this.vel, v, 1 - Math.exp(-dt / this.cfg.velocityTauS));
      }
    }
    this.last = ground;
    if (this.h === null) {
      this.h = look;
      return look;
    }
    const gate = Math.cos(degToRad(this.cfg.gateDeg));
    if (clamp(dot(this.h, look), -1, 1) >= gate) {
      this.beyondS = 0;
      this.h = normalize(lerp(this.h, look, 1 - Math.exp(-dt / this.cfg.followTauS)));
      return this.h;
    }
    const speed = length(this.vel);
    if (speed >= this.cfg.movingCmPerS) {
      // Walking: a look away is a glance, unless the wearer is now walking that way too.
      this.beyondS = 0;
      if (dot(scale(this.vel, 1 / speed), look) >= gate) {
        this.h = look;
        this.turn = true;
      }
      return this.h;
    }
    // Standing: a look held beyond the gate is a turn on the spot, as at a corner.
    this.beyondS += dt;
    if (this.beyondS >= this.cfg.turnHoldS - 1e-9) {
      this.h = look;
      this.beyondS = 0;
      this.turn = true;
    }
    return this.h;
  }
}
