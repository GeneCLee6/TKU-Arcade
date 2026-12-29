import type { Object3D } from 'three'

// 2026-12-28 (docs/KART-PERF.md §75): the track's scenery that never moves keeps its matrix. three.js
// works out every object's matrix from its position, turn and scale every frame and multiplies it
// into its parent's (updateMatrixWorld); for the hundreds of pieces of a track that stand still that
// is the same sum to the same answer each frame. Everything the art moves by its position, turn or
// scale (a Ferris wheel, a balloon, a lighthouse's beams) is marked with `moving` where it is made;
// the rest is frozen once the track is built. tests/kart/stillScenery.test.ts runs every track's art
// for a while and fails if anything frozen moves, or any matrix is not what three.js would work out.

/** Marks an object the art moves (position, rotation, quaternion or scale) after it is built */
export function moving<T extends Object3D>(object: T): T {
  object.userData.moves = true
  return object
}

/**
 * Freezes the matrix of every object under `root` (not `root` itself, unless `withRoot`) that is not
 * marked `moving`: worked out once now, then left as it is. Its world matrix is still worked out
 * again whenever an object above it moves. Returns how many it froze
 */
export function freezeStill(root: Object3D, withRoot = false): number {
  let frozen = 0
  root.traverse((object) => {
    if ((object === root && !withRoot) || object.userData.moves === true || !object.matrixAutoUpdate) return
    object.updateMatrix()
    object.matrixAutoUpdate = false
    object.userData.still = true
    frozen++
  })
  return frozen
}
