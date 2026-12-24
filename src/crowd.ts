/*
 * The other half of the library: for a few thousand dots whose every path matters. Here JavaScript moves the dots, in
 * steps of 1/60 s, and knows at any time where each one is. Nothing in this file needs WebGL 2.
 */

export { createPainter, type Painter, type PainterOptions } from "./painter.js";

/** Where a dot belongs: CSS pixels from wherever you count, and its diameter (0 = not to be seen there). */
export type Spot = { x: number; y: number; size: number };
export type Journey = {
  /** How many times faster than usual. Default 1. */
  pace?: number;
  /** How far a path may bow to either side, as a share of its length. Default 0.3. */
  bend?: number;
  /** How far the dots wander on the way: about the distance between two dots. Default 0, straight to the point. */
  wander?: number;
  /** How hard a dot is pulled along its path, per step. Default 0.14. */
  pull?: number;
  /** How much of its speed a dot keeps from one step to the next. Default 0.7. */
  keep?: number;
};
export type CrowdOptions = {
  /** Steps (60 a second) a dot is on its way. Default 72. */
  travel?: number;
  /** Steps by which the last dots set off after the first. Default 22. */
  late?: number;
  /** Steps the dots take to calm down after the last one has arrived. Default 26. */
  calm?: number;
};

const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (2 - 2 * t) ** 3 / 2);
const smooth = (t: number) => t * t * (3 - 2 * t);

/** Spots as a flat list: x, y and size of the first dot, then of the second, and so on. Quicker for thousands of dots. */
export type FlatSpots = Float64Array | Float32Array | readonly number[];
export type Crowd = ReturnType<typeof createCrowd>;

/** A crowd of dots that travels from one set of spots to the next, each on its own bowed path, wandering on the way. */
export function createCrowd(count: number, { travel = 72, late = 22, calm = 26 }: CrowdOptions = {}) {
  const all = travel + late + calm;
  const x = new Float64Array(count); // where a dot is on its path
  const y = new Float64Array(count);
  const pulled = new Float64Array(count * 4); // its speed (x, y), and the moving point it follows (x, y)
  const paths = new Float64Array(count * 7); // where it set out (x, y), how far it goes (x, y), its bow, its size then, and how much that changes
  const size = new Float64Array(count);
  const roam = new Float32Array(count * 4); // how far each has wandered off (x, y), and how fast (x, y)
  let is = new Float32Array(count * 3); // x, y and size after the last step
  let was = new Float32Array(count * 3); // and after the one before
  // Dots that set off in the same step are equally far along their paths, so that is worked out once for all of them.
  const waves = Math.ceil(late) + 1;
  const wave = new Uint16Array(count); // by how many steps a dot set off after the first
  const ages = new Float64Array(waves).fill(travel);
  const alongs = new Float64Array(waves);
  const sides = new Float64Array(waves);
  const under = new Uint8Array(waves); // whether the wave is still on its way
  let gone = Infinity; // steps since the journey began
  let pace = 1;
  let pull = 0.14;
  let keep = 0.7;
  let wander = 0;
  let resting = false;
  let still = false; // whether the last step left everything at rest
  let unseen = false; // moved by `put` or `shift`, and not asked for with `each` since
  let settled = true;

  /** Up quickly as a journey starts, then down slowly and gently, so the wandering fades out instead of stopping. */
  const looseness = () => {
    if (gone >= all) return 0;
    const along = gone / all;
    return along < 0.15 ? smooth(along / 0.15) : along < 0.45 ? 1 : smooth((1 - along) / 0.55) ** 1.5;
  };
  const note = () => {
    const slack = looseness();
    for (let i = 0; i < count; i++) {
      is[i * 3] = x[i]! + roam[i * 4]! * slack;
      is[i * 3 + 1] = y[i]! + roam[i * 4 + 1]! * slack;
      is[i * 3 + 2] = size[i]!;
    }
    was.set(is);
  };
  /** The spots as a flat list, whichever way they came. */
  const flat = (spots: readonly Spot[] | FlatSpots): FlatSpots => {
    const isFlat = ArrayBuffer.isView(spots) || typeof spots[0] === "number";
    const given = isFlat ? Math.floor(spots.length / 3) : spots.length;
    if (given < count) throw new Error(`dotswarm: ${count} dots need as many spots, not ${given}`);
    if (isFlat) return spots as FlatSpots;
    const list = new Float64Array(count * 3);
    for (let i = 0; i < count; i++) {
      const spot = (spots as readonly Spot[])[i]!;
      list[i * 3] = spot.x;
      list[i * 3 + 1] = spot.y;
      list[i * 3 + 2] = spot.size;
    }
    return list;
  };

  return {
    count,
    /** Where every dot is on its path, without its wandering. Only to be read. */
    x: x as Readonly<Float64Array>,
    y: y as Readonly<Float64Array>,
    /** From 0, just set off, to 1 and more: everything has calmed down. */
    get progress() {
      return gone / all;
    },
    /** Whether every dot has come to the end of its path. It may still be swinging a little. */
    get settled() {
      return settled;
    },
    /** Whether a picture drawn now differs from the one before. */
    get moving() {
      return !resting || gone < all;
    },
    /** Sends every dot to its spot. One that is still under way sets out from where it is. */
    send(spots: readonly Spot[] | FlatSpots, journey: Journey = {}) {
      const list = flat(spots);
      const slack = looseness();
      const { bend = 0.3 } = journey;
      ({ pace = 1, pull = 0.14, keep = 0.7, wander = 0 } = journey);
      gone = 0;
      resting = settled = false;
      ages.fill(travel);
      for (let i = 0; i < count; i++) {
        if (slack) {
          x[i]! += roam[i * 4]! * slack;
          y[i]! += roam[i * 4 + 1]! * slack;
        }
        const k = i * 4;
        const p = i * 7;
        paths[p] = pulled[k + 2]!;
        paths[p + 1] = pulled[k + 3]!;
        paths[p + 2] = list[i * 3]! - pulled[k + 2]!;
        paths[p + 3] = list[i * 3 + 1]! - pulled[k + 3]!;
        const wait = Math.round(Math.random() * late);
        wave[i] = wait;
        ages[wait] = -wait;
        paths[p + 4] = (Math.random() * 2 - 1) * bend;
        paths[p + 5] = size[i]!;
        paths[p + 6] = list[i * 3 + 2]! - size[i]!;
      }
      roam.fill(0);
      note();
    },
    /** Puts every dot on its spot at once. Dots that are still wandering go on with it; `wide` is their new `wander`. */
    put(spots: readonly Spot[] | FlatSpots, wide = wander) {
      const list = flat(spots);
      wander = wide;
      ages.fill(travel);
      for (let i = 0; i < count; i++) {
        const k = i * 4;
        x[i] = pulled[k + 2] = list[i * 3]!;
        y[i] = pulled[k + 3] = list[i * 3 + 1]!;
        pulled[k] = pulled[k + 1] = 0;
        size[i] = list[i * 3 + 2]!;
      }
      resting = false;
      settled = true;
      unseen = true;
      note();
    },
    /** Counts from another point from now on: moves the dots, not the spots. Meant to come right before `send`. */
    shift(dx: number, dy: number) {
      for (let i = 0; i < count; i++) {
        x[i]! += dx;
        y[i]! += dy;
        pulled[i * 4 + 2]! += dx;
        pulled[i * 4 + 3]! += dy;
      }
      unseen = true;
      note();
    },
    /** One step of 1/60 s. Returns whether there is something new to draw. A crowd at rest costs nothing. */
    step(): boolean {
      if (resting) return unseen;
      const stirring = gone < all;
      // The kicks calm down too, so no dot is still darting about as it settles.
      const kick = wander * 0.7 * Math.max(0.15, looseness());
      if (stirring) gone += pace;
      const slack = looseness();
      settled = true;
      for (let w = 0; w < waves; w++) {
        under[w] = ages[w]! < travel ? 1 : 0;
        if (!under[w]) continue;
        settled = false;
        ages[w]! += pace;
        alongs[w] = ease(Math.min(1, Math.max(0, ages[w]! / travel)));
        sides[w] = Math.sin(Math.PI * alongs[w]!);
      }
      let moving = !settled;
      [was, is] = [is, was];
      for (let i = 0; i < count; i++) {
        const k = i * 4;
        const w = wave[i]!;
        if (under[w]) {
          const p = i * 7;
          const along = alongs[w]!;
          const side = sides[w]! * paths[p + 4]!;
          const dx = paths[p + 2]!;
          const dy = paths[p + 3]!;
          pulled[k + 2] = paths[p]! + dx * along - dy * side;
          pulled[k + 3] = paths[p + 1]! + dy * along + dx * side;
          size[i] = paths[p + 5]! + paths[p + 6]! * along;
        }
        const vx = (pulled[k]! + (pulled[k + 2]! - x[i]!) * pull) * keep;
        const vy = (pulled[k + 1]! + (pulled[k + 3]! - y[i]!) * pull) * keep;
        pulled[k] = vx;
        pulled[k + 1] = vy;
        const atX = x[i]! + vx;
        const atY = y[i]! + vy;
        x[i] = atX;
        y[i] = atY;
        if (!moving && Math.abs(vx) + Math.abs(vy) > 0.03) moving = true;
        if (stirring) {
          const sx = (roam[k + 2]! + (Math.random() - 0.5) * kick) * 0.9 - roam[k]! * 0.01;
          const sy = (roam[k + 3]! + (Math.random() - 0.5) * kick) * 0.9 - roam[k + 1]! * 0.01;
          roam[k] = roam[k]! + sx;
          roam[k + 1] = roam[k + 1]! + sy;
          roam[k + 2] = sx;
          roam[k + 3] = sy;
        }
        is[i * 3] = atX + roam[k]! * slack;
        is[i * 3 + 1] = atY + roam[k + 1]! * slack;
        is[i * 3 + 2] = size[i]!;
      }
      resting = !moving && gone >= all;
      // The last step puts every dot exactly on its spot.
      if (resting) was.set(is);
      const changed = !resting || stirring || !still || unseen;
      still = resting;
      return changed;
    },
    /**
     * Calls back with every dot, `share` of the way from the step before the last to the last one. So the dots glide at
     * whatever rate the display runs, though the steps stay 60 a second.
     */
    each(share: number, put: (i: number, x: number, y: number, size: number) => void) {
      unseen = false;
      for (let i = 0, at = 0; i < count; i++, at += 3) {
        const fromX = was[at]!;
        const fromY = was[at + 1]!;
        const fromSize = was[at + 2]!;
        put(i, fromX + (is[at]! - fromX) * share, fromY + (is[at + 1]! - fromY) * share, fromSize + (is[at + 2]! - fromSize) * share);
      }
    },
  };
}
