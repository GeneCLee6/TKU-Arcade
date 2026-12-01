// 2026-11-18 (docs/KART-FEEL.md §10): the computer karts on the redrawn tracks (technical.test.ts has
// the tracks themselves). A file of its own (2026-12-01): whole races, run beside the tracks' checks
import { describe, expect, it } from 'vitest'
import { KART_TUNING } from '../../shared/kart/physics.ts'
import { seconds, startTrial, stepTrial, type TrialCourse } from '../../shared/kart/timeTrial.ts'
import { courseOf, type Track } from '../../shared/kart/track.ts'
import { RACE_TRACK_IDS, type RaceTrackId } from '../../shared/kart/tracks/list.ts'
import { raceTrack } from '../../shared/kart/tracks/registry.ts'
import { createBotBrain } from '../../src/kart/bots/brain.ts'
import { createTrackBrain } from '../../src/kart/bots/routes.ts'
import { BOT_SKILLS, DIFFICULTIES } from '../../src/kart/bots/skill.ts'

const load = (id: RaceTrackId): Track => raceTrack(id)!

describe('the computer karts on the technical tracks', () => {
  it('the hard one takes the old street’s shortcut, the others the safe lane', () => {
    const track = load('oldstreet')
    const plain = courseOf(track)
    const course: TrialCourse = { ...plain, checkpoints: plain.checkpoints!, road: track.road }
    const lane = (level: (typeof DIFFICULTIES)[number]) => {
      const skill = BOT_SKILLS[level]
      const brain = createBotBrain(skill, track.road, KART_TUNING, 7, track.jumps, track.walls)
      let trial = startTrial(course)
      // The temple square is inside the fork: nearer it than the island is the shortcut
      let nearest = Infinity
      for (let step = 0; trial.phase !== 'finished' && step < 60 * 60; step++) {
        trial = stepTrial(trial, brain(trial, { speedShare: skill.topSpeedShare }), course)
        const { x, z } = trial.run.kart
        nearest = Math.min(nearest, Math.hypot(x - 356, z + 186))
      }
      return nearest
    }
    expect(lane('hard')).toBeLessThan(80)
    expect(lane('normal')).toBeGreaterThan(90)
    expect(lane('easy')).toBeGreaterThan(90)
    // Three whole races, step by step
  }, 60_000)

  // One track a test (2026-12-01: all fourteen in one ran past its 120 s beside a full run)
  it.each(RACE_TRACK_IDS)(
    'the hard one is quicker than the normal one, and the normal one than the easy one: %s',
    (id) => {
      const track = load(id)
      const plain = courseOf(track)
      const course: TrialCourse = { ...plain, checkpoints: plain.checkpoints!, road: track.road }
      const time = (level: (typeof DIFFICULTIES)[number]) => {
        const skill = BOT_SKILLS[level]
        const brain = createTrackBrain(skill, track, KART_TUNING, 7)
        let trial = startTrial(course)
        for (let step = 0; trial.phase !== 'finished' && step < 300 * 60; step++) {
          trial = stepTrial(trial, brain(trial, { speedShare: skill.topSpeedShare }), course)
        }
        return seconds(trial.steps)
      }
      expect(time('hard'), id).toBeLessThan(time('normal'))
      expect(time('normal'), id).toBeLessThan(time('easy'))
    },
    60_000,
  )
})
