// 2026-12-10 (docs/KART-PERF.md): the order the wide, flat things of a track are drawn in, after
// everything that stands on or lies over them (three.js draws opaque things by material, the first
// made first: the sky and the ground, then the road, the karts and the houses painted over them).
// Drawn last, what is already covered is turned away by the depth test before it is shaded; the
// picture is the same, whatever the order: every one of these loses to what is nearer. Opaque things
// only (three.js draws all the transparent ones after these), by `renderOrder`; 0 is all the rest.

/** Water lying over the grass (a river on a flat track): it hides the ground under it */
export const DRAW_WATER_OVER = 20
/** The grass round the road, level or hilly */
export const DRAW_GROUND = 21
/** The plain a little below a hilly ground, seen only past its edges */
export const DRAW_PLAIN = 22
/** Water below the land (the sea, a river under its banks): the land hides most of it */
export const DRAW_WATER_UNDER = 23
/** The sky, behind it all (trackArt.ts puts it at the very back of the depth buffer) */
export const DRAW_SKY = 24
