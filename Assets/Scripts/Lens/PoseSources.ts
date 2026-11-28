// Where the head is. On the glasses (and in the preview) that is the camera; in LEAF scenarios and
// labelled "simulated walk" demos it is a scripted list of poses, because scripts can't move the
// preview camera (day-1 check, 28 Nov).

import { HeadPose } from "../Core/ChalklineEngine";

export interface PoseSource {
  pose(): HeadPose;
}

/** The camera's pose. Lens Studio cameras look along their local -Z, which is the transform's back vector. */
export class CameraPoseSource implements PoseSource {
  constructor(private readonly cam: Transform) {}

  pose(): HeadPose {
    const p = this.cam.getWorldPosition();
    const f = this.cam.back;
    return { position: { x: p.x, y: p.y, z: p.z }, forward: { x: f.x, y: f.y, z: f.z } };
  }
}

/** One step of a scripted walk: where the head is and how much time it stands for. */
export interface TimedPose {
  pose: HeadPose;
  dt: number;
}

/**
 * Replays scripted poses, several per preview frame when time is compressed. When the list runs out
 * the last pose is held, so a scenario can stand still at the end of a walk.
 */
export class ScriptedPoseSource implements PoseSource {
  private queue: TimedPose[] = [];
  private current: HeadPose;

  constructor(start: HeadPose) {
    this.current = start;
  }

  /** Replace whatever is queued with a new walk. */
  play(poses: TimedPose[]): void {
    this.queue = poses.slice();
  }

  /** Hold one pose until told otherwise. */
  hold(pose: HeadPose): void {
    this.queue = [];
    this.current = pose;
  }

  get remaining(): number {
    return this.queue.length;
  }

  /** Takes the next queued step, or null when the walk is over. */
  next(): TimedPose | null {
    const s = this.queue.shift();
    if (!s) return null;
    this.current = s.pose;
    return s;
  }

  pose(): HeadPose {
    return this.current;
  }
}
