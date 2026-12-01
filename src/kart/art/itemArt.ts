// e9-t05, e9-t06a, e9-t06b: the item race's things in the 3D scene, our own look: each item box a
// glowing amber cube stood on its corner with a pale core, bobbing and turning over the road, and a
// shield a clear blue bubble round its kart. The shots (e9-t06b): a hailstone a pale icy ball
// spinning low over the road; a thundercloud three dark puffs with a yellow bolt hanging under them,
// high up; a mud puddle a flat brown disc with a darker middle. Made once per scene; the boxes are
// shown or hidden as the room says they are there, the bubbles and shots pooled and moved every frame.
// 2026-11-20: a mirror a thin silver ring circling its kart with a bright glint on it; a bank of sea
// fog a low ring of big pale puffs churning slowly over the road, as wide as it reaches; a fake box
// the item box's shell over a dull ember core, turning slower and a little lower (the one tell).
import type { ShotItem } from '../../../shared/kart/shots.ts'
import {
  BoxGeometry,
  ConeGeometry,
  TorusGeometry,
  CylinderGeometry,
  Group,
  Euler,
  IcosahedronGeometry,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshLambertMaterial,
  type Scene,
} from 'three'
import { kartScene } from '../../styles/kartTokens.ts'

export interface ItemBoxLook {
  readonly x: number
  readonly z: number
  /** There to be taken now; a box just taken is hidden until it is back */
  readonly shown: boolean
}

/** A shot on the road this frame (e9-t06b), where this browser puts it */
export interface ShotLook {
  readonly n: number
  readonly item: ShotItem
  readonly x: number
  readonly z: number
  /**
   * The road it is on (2026-11-23, shared/kart/shots.ts `shotHeight`): at a crossing, the one it
   * was put on, not the one over it. Left out (a cloud, a flat track), the road under (x, z)
   */
  readonly y?: number
}

export interface ItemArt {
  update(
    boxes: readonly ItemBoxLook[],
    shields: readonly { x: number; z: number }[],
    seconds: number,
    shots?: readonly ShotLook[],
    mirrors?: readonly { x: number; z: number }[],
    /** 2026-12-01: where the camera is, the boxes' shells drawn from the farthest to the nearest */
    eye?: { readonly x: number; readonly y: number; readonly z: number },
  ): void
  dispose(): void
}

const BOX_SIZE = 1.5
const BOX_HEIGHT = 1.4
const SHIELD_RADIUS = 2.1
const HAIL_RADIUS = 0.6
const HAIL_HEIGHT = 0.9
const CLOUD_HEIGHT = 4.2
const PUDDLE_RADIUS = 1.9
const MIRROR_RADIUS = 2.0
/** The fog's puffs: how many round the ring and in the middle */
const FOG_PUFFS = 9

/** A lit material that glows a little in its own colour */
const glowing = (colour: string, glow: number) =>
  new MeshLambertMaterial({ color: colour, emissive: colour, emissiveIntensity: glow })

/** `ground` gives the road's height at a place (a hill track, 2026-11-17): 0 on a flat one */
export function createItemArt(
  scene: Scene,
  ground: (x: number, z: number) => number = () => 0,
): ItemArt {
  const shell = new BoxGeometry(BOX_SIZE, BOX_SIZE, BOX_SIZE)
  const core = new BoxGeometry(BOX_SIZE * 0.45, BOX_SIZE * 0.45, BOX_SIZE * 0.45)
  const bubble = new IcosahedronGeometry(SHIELD_RADIUS, 2)
  const shellMaterial = new MeshLambertMaterial({
    color: kartScene.itemBox,
    emissive: kartScene.itemBox,
    emissiveIntensity: 0.45,
    transparent: true,
    opacity: 0.78,
  })
  const coreMaterial = new MeshLambertMaterial({
    color: kartScene.itemBoxCore,
    emissive: kartScene.itemBoxCore,
    emissiveIntensity: 0.9,
  })
  const shieldMaterial = new MeshLambertMaterial({
    color: kartScene.shield,
    emissive: kartScene.shield,
    emissiveIntensity: 0.35,
    transparent: true,
    opacity: 0.32,
    depthWrite: false,
  })
  // The shots (e9-t06b)
  const hailBall = new IcosahedronGeometry(HAIL_RADIUS, 0)
  const puff = new IcosahedronGeometry(1, 1)
  const bolt = new ConeGeometry(0.35, 1.6, 4)
  const puddleDisc = new CylinderGeometry(PUDDLE_RADIUS, PUDDLE_RADIUS, 0.06, 20)
  const puddleMiddle = new CylinderGeometry(PUDDLE_RADIUS * 0.55, PUDDLE_RADIUS * 0.55, 0.08, 16)
  const hailMaterial = glowing(kartScene.hail, 0.5)
  const cloudMaterial = glowing(kartScene.cloud, 0.15)
  const boltMaterial = glowing(kartScene.bolt, 0.9)
  const puddleMaterial = glowing(kartScene.puddle, 0.05)
  const puddleDeepMaterial = glowing(kartScene.puddleDeep, 0.05)
  // 2026-11-20
  const ring = new TorusGeometry(MIRROR_RADIUS, 0.06, 6, 40)
  const glint = new IcosahedronGeometry(0.22, 0)
  const mirrorMaterial = glowing(kartScene.mirror, 0.6)
  const glintMaterial = glowing(kartScene.mirrorGlint, 1)
  const fogMaterial = new MeshLambertMaterial({
    color: kartScene.seaFog,
    emissive: kartScene.seaFog,
    emissiveIntensity: 0.35,
    transparent: true,
    opacity: 0.55,
    depthWrite: false,
  })
  const decoyCoreMaterial = glowing(kartScene.decoyCore, 0.5)
  const makeShot = (item: ShotItem): Group => {
    const group = new Group()
    if (item === 'fog') {
      // A ring of big puffs, a few in the middle: wide as it reaches (shots.ts's fogRadius)
      for (let i = 0; i < FOG_PUFFS; i++) {
        const middle = i >= FOG_PUFFS - 3
        const angle = (i / (FOG_PUFFS - 3)) * Math.PI * 2
        const mesh = new Mesh(puff, fogMaterial)
        const out = middle ? 1.8 * (i - FOG_PUFFS + 2) : 5.2
        mesh.position.set(Math.sin(angle) * out, middle ? 2.4 : 1.6, Math.cos(angle) * out)
        mesh.scale.set(middle ? 3.2 : 2.6, middle ? 2.2 : 1.8, middle ? 3.2 : 2.6)
        group.add(mesh)
      }
    } else if (item === 'decoy') {
      const outer = new Mesh(shell, shellMaterial)
      outer.rotation.set(Math.PI / 4, 0, Math.atan(Math.SQRT1_2))
      group.add(outer, new Mesh(core, decoyCoreMaterial))
    } else if (item === 'hail') {
      group.add(new Mesh(hailBall, hailMaterial))
    } else if (item === 'cloud') {
      const puffs: [number, number, number, number][] = [
        [-0.9, 0, 0, 1],
        [0.9, 0, 0.1, 1.05],
        [0, 0.45, -0.1, 1.25],
      ]
      for (const [x, y, z, size] of puffs) {
        const mesh = new Mesh(puff, cloudMaterial)
        mesh.position.set(x, y, z)
        mesh.scale.setScalar(size)
        group.add(mesh)
      }
      const strike = new Mesh(bolt, boltMaterial)
      strike.position.set(0, -1.5, 0)
      strike.rotation.z = Math.PI
      group.add(strike)
    } else {
      const deep = new Mesh(puddleMiddle, puddleDeepMaterial)
      deep.position.y = 0.02
      group.add(new Mesh(puddleDisc, puddleMaterial), deep)
    }
    scene.add(group)
    return group
  }
  /** The shots drawn, by their number: made when one first appears, taken away when it is gone */
  const shotGroups = new Map<number, Group>()

  // 2026-12-01 (docs/KART-PERF.md §20): every box's shell one draw and every core another, where
  // each box was two. The shells are see-through and write depth: drawn, as three.js drew them one
  // by one, from the farthest to the nearest (sorted here every frame)
  let shells = new InstancedMesh(shell, shellMaterial, 0)
  let cores = new InstancedMesh(core, coreMaterial, 0)
  /** The road's height under each box, worked out once for where it stands */
  const grounds: { x: number; z: number; y: number }[] = []
  const shown: { index: number; x: number; y: number; z: number; turn: number; away: number }[] = []
  const order: number[] = []
  /** Farthest first; the same distance, as they come */
  const farther = (a: number, b: number) => shown[b]!.away - shown[a]!.away || a - b
  const boxMatrix = new Matrix4()
  const outerMatrix = new Matrix4().makeRotationFromEuler(new Euler(Math.PI / 4, 0, Math.atan(Math.SQRT1_2)))
  const shellMatrix = new Matrix4()
  const ensure = (count: number) => {
    if (count <= shells.instanceMatrix.count) return
    const capacity = Math.max(32, count, shells.instanceMatrix.count * 2)
    for (const old of [shells, cores]) {
      scene.remove(old)
      old.dispose()
    }
    shells = new InstancedMesh(shell, shellMaterial, capacity)
    cores = new InstancedMesh(core, coreMaterial, capacity)
    shells.count = 0
    cores.count = 0
    scene.add(shells, cores)
  }

  const bubbles: Mesh[] = []
  const rings: Group[] = []
  let time = 0

  return {
    update(looks, shields, seconds, shots = [], mirrors = [], eye) {
      time += seconds
      ensure(looks.length)
      let count = 0
      for (let index = 0; index < looks.length; index++) {
        const look = looks[index]!
        if (!look.shown) continue
        let under = grounds[index]
        if (!under || under.x !== look.x || under.z !== look.z) {
          under = { x: look.x, z: look.z, y: ground(look.x, look.z) }
          grounds[index] = under
        }
        // Each a little out of step with the next, so a row does not move as one
        const phase = time * 1.6 + index * 0.7
        const one = (shown[count] ??= { index: 0, x: 0, y: 0, z: 0, turn: 0, away: 0 })
        one.index = index
        one.x = look.x
        one.y = BOX_HEIGHT + Math.sin(phase) * 0.18 + under.y
        one.z = look.z
        one.turn = time * 1.4 + index
        one.away = eye ? (one.x - eye.x) ** 2 + (one.y - eye.y) ** 2 + (one.z - eye.z) ** 2 : 0
        order[count] = count
        count++
      }
      order.length = count
      if (eye) order.sort(farther)
      for (let at = 0; at < count; at++) {
        const one = shown[order[at]!]!
        // The box's own frame (where it bobs, how it turns), then the shell stood on a corner
        boxMatrix.makeRotationY(one.turn).setPosition(one.x, one.y, one.z)
        cores.setMatrixAt(at, boxMatrix)
        shells.setMatrixAt(at, shellMatrix.multiplyMatrices(boxMatrix, outerMatrix))
      }
      shells.count = count
      cores.count = count
      shells.visible = count > 0
      cores.visible = count > 0
      if (count > 0) {
        shells.instanceMatrix.needsUpdate = true
        cores.instanceMatrix.needsUpdate = true
        shells.computeBoundingSphere()
        cores.computeBoundingSphere()
      }

      while (bubbles.length < shields.length) {
        const mesh = new Mesh(bubble, shieldMaterial)
        scene.add(mesh)
        bubbles.push(mesh)
      }
      bubbles.forEach((mesh, index) => {
        const at = shields[index]
        mesh.visible = at !== undefined
        if (!at) return
        mesh.position.set(at.x, 0.9 + ground(at.x, at.z), at.z)
        mesh.rotation.y = time * 0.8
        mesh.scale.setScalar(1 + Math.sin(time * 5) * 0.03)
      })

      // 2026-11-20: a mirror's ring circling its kart, tilted, a glint running round it
      while (rings.length < mirrors.length) {
        const group = new Group()
        const hoop = new Mesh(ring, mirrorMaterial)
        const spark = new Mesh(glint, glintMaterial)
        spark.position.x = MIRROR_RADIUS
        hoop.add(spark)
        group.add(hoop)
        scene.add(group)
        rings.push(group)
      }
      rings.forEach((group, index) => {
        const at = mirrors[index]
        group.visible = at !== undefined
        if (!at) return
        group.position.set(at.x, 1 + ground(at.x, at.z), at.z)
        const hoop = group.children[0]!
        hoop.rotation.set(Math.PI / 2 + Math.sin(time * 2) * 0.35, 0, time * 3)
      })

      const live = new Set<number>()
      for (const shot of shots) {
        live.add(shot.n)
        let group = shotGroups.get(shot.n)
        if (!group) {
          group = makeShot(shot.item)
          shotGroups.set(shot.n, group)
        }
        const base = shot.y ?? ground(shot.x, shot.z)
        if (shot.item === 'hail') {
          group.position.set(shot.x, HAIL_HEIGHT + base, shot.z)
          group.rotation.set(time * 9, time * 7, 0)
        } else if (shot.item === 'cloud') {
          group.position.set(
            shot.x,
            CLOUD_HEIGHT + Math.sin(time * 3 + shot.n) * 0.2 + ground(shot.x, shot.z),
            shot.z,
          )
          group.rotation.y = time * 0.6
        } else if (shot.item === 'fog') {
          group.position.set(shot.x, base, shot.z)
          group.rotation.y = time * 0.25 + shot.n
          group.scale.y = 1 + Math.sin(time * 1.3 + shot.n) * 0.08
        } else if (shot.item === 'decoy') {
          // Like a box, but slower and a little lower
          group.position.set(
            shot.x,
            BOX_HEIGHT - 0.15 + Math.sin(time * 1.1 + shot.n) * 0.1 + base,
            shot.z,
          )
          group.rotation.y = time * 0.9 + shot.n
        } else {
          group.position.set(shot.x, 0.04 + base, shot.z)
        }
      }
      for (const [n, group] of shotGroups) {
        if (live.has(n)) continue
        scene.remove(group)
        shotGroups.delete(n)
      }
    },
    dispose() {
      for (const boxes of [shells, cores]) {
        scene.remove(boxes)
        boxes.dispose()
      }
      for (const mesh of bubbles) scene.remove(mesh)
      for (const group of rings) scene.remove(group)
      for (const group of shotGroups.values()) scene.remove(group)
      shotGroups.clear()
      for (const geometry of [hailBall, puff, bolt, puddleDisc, puddleMiddle, ring, glint]) {
        geometry.dispose()
      }
      for (const material of [
        mirrorMaterial,
        glintMaterial,
        fogMaterial,
        decoyCoreMaterial,
        hailMaterial,
        cloudMaterial,
        boltMaterial,
        puddleMaterial,
        puddleDeepMaterial,
      ]) {
        material.dispose()
      }
      shell.dispose()
      core.dispose()
      bubble.dispose()
      shellMaterial.dispose()
      coreMaterial.dispose()
      shieldMaterial.dispose()
    },
  }
}
