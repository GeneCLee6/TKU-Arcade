// 2026-12-23 (docs/KART-PERF.md §68, owner's trial): where this browser draws its own kart. The
// physics runs in fixed steps (shared/kart/clock.ts) and the picture is drawn between the last two
// (`poseBetween`), so what is seen is 0 to 1 step (0-16.7 ms) behind the newest step: a key's effect
// shows up to a frame late. The trial, `?feel=snappy` (kept for the tab's session), draws the newest
// step carried on by its own velocity for the time since it (`alpha` of a step), which is where the
// kart is now. Only the picture: the steps, the laps, what goes to the room, the camera's own spring
// and the other karts are as ever, and without the trial the pose is the very same as before.
import { poseBetween, STEP_SECONDS, type KartState } from '../../shared/kart/physics.ts'

export { snappyFeel } from '../lib/feelTrial.ts'

export type DrawnPose = ReturnType<typeof poseBetween>

const wrap = (angle: number): number => angle - 2 * Math.PI * Math.round(angle / (2 * Math.PI))

const flying = (state: KartState): boolean => (state.air ?? 0) > 0

/**
 * The kart as drawn: off, exactly `poseBetween(from, to, alpha)`; snappy, `to` moved on by its
 * velocity for `alpha` of a step (x, z), turned on as it turned in the last step (heading), and its
 * height carried on the same way only on the ground (in the air, or landing, the newest height: a
 * guess past a landing would sink it into the road for a frame)
 */
export function drawnPose(from: KartState, to: KartState, alpha: number, snappy: boolean): DrawnPose {
  if (!snappy) return poseBetween(from, to, alpha)
  const lead = Math.min(1, Math.max(0, alpha))
  const seconds = lead * STEP_SECONDS
  const pose = {
    x: to.x + to.vx * seconds,
    z: to.z + to.vz * seconds,
    heading: wrap(to.heading + wrap(to.heading - from.heading) * lead),
  }
  if (to.y === undefined) return pose
  const fromY = from.y ?? to.y
  const grounded = !flying(from) && !flying(to)
  return { ...pose, y: grounded ? to.y + (to.y - fromY) * lead : to.y }
}
