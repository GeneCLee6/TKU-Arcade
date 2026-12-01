// 2026-12-01 (docs/KART-PERF.md §20, ROADMAP Q3 fourth round): puffs of steam that rise and thin
// out (Tatun's vents, the works' stacks), all of a set drawn as one instanced mesh where each was a
// mesh with a material of its own: one draw where they were up to fifteen. Each puff carries its
// own opacity (1 times it: the number its material had). Puffs of one colour blended over each
// other give the same colour in any order, so drawing them together changes nothing.
import {
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  MeshBasicMaterial,
  Quaternion,
  Vector3,
  type BufferGeometry,
} from 'three'

export interface Puffs {
  readonly mesh: InstancedMesh
  /** Puff `index` at (x, y, z), `size` across all ways, `opacity` seen */
  set(index: number, x: number, y: number, z: number, size: number, opacity: number): void
  /** After the puffs are set, before the picture */
  done(): void
}

const NO_TURN = new Quaternion()

/** `count` puffs of `geometry` in `colour`, see-through, writing no depth (the material is made here) */
export function createPuffs(geometry: BufferGeometry, colour: string, count: number): Puffs {
  const material = new MeshBasicMaterial({ color: colour, transparent: true, opacity: 1, depthWrite: false })
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float puffOpacity;\nvarying float vPuffOpacity;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPuffOpacity = puffOpacity;')
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vPuffOpacity;')
      .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.a *= vPuffOpacity;')
  }
  material.customProgramCacheKey = () => 'kart-puffs'
  // The geometry is shared by the set (its own copy: the opacities hang on it)
  const own = geometry.clone()
  const opacities = new InstancedBufferAttribute(new Float32Array(count), 1)
  own.setAttribute('puffOpacity', opacities)
  const mesh = new InstancedMesh(own, material, count)
  const matrix = new Matrix4()
  const at = new Vector3()
  const scale = new Vector3()
  return {
    mesh,
    set(index, x, y, z, size, opacity) {
      mesh.setMatrixAt(index, matrix.compose(at.set(x, y, z), NO_TURN, scale.set(size, size, size)))
      opacities.setX(index, opacity)
    },
    done() {
      mesh.instanceMatrix.needsUpdate = true
      opacities.needsUpdate = true
      // Culled and sorted as the set stands now
      mesh.computeBoundingSphere()
    },
  }
}
