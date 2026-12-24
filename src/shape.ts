/** Draws the shape on a 2D canvas, in CSS pixels. Whatever is at least half opaque becomes dots, in the colour it has. */
export type Draw = (context: CanvasRenderingContext2D, width: number, height: number) => void;

/** One dot of a shape you work out yourself: its home in CSS pixels, and its colour as red, green, blue and alpha from 0 to 1. */
export type Place = { x: number; y: number; color?: readonly [number, number, number, number?] };
/** A home for every dot, in your order: the same position in two shapes is the same dot. `size` is the diameter in CSS pixels. */
export type Places = { places: readonly Place[]; size: number };

export type Align = "left" | "center" | "right";
export type TextStyle = { color: string; font: string; weight: number | string; align: Align; lineHeight: number };

/** Bytes per dot in the buffer of homes: x and y as floats, then the colour and the colour before it, four bytes each. */
export const HOME_BYTES = 16;

const RTL = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc]/;

/** Text, as large as fits, in the middle of the canvas. Every "\n" starts a new line; each line reads in its own direction. */
export function textShape(text: string, style: TextStyle): Draw {
  return (c, width, height) => {
    const lines = text.split(/\r?\n/);
    const font = (size: number) => `${style.weight} ${size}px ${style.font}`;
    const widest = () => Math.max(1, ...lines.map((line) => c.measureText(line).width));
    c.font = font(100);
    const size = Math.min(((width * 0.9) / widest()) * 100, height * 0.6, (height * 0.9) / (lines.length * style.lineHeight));
    c.font = font(size);
    c.textAlign = style.align;
    c.textBaseline = "middle";
    c.fillStyle = style.color;
    const x = width / 2 + { left: -0.5, center: 0, right: 0.5 }[style.align] * widest();
    lines.forEach((line, i) => {
      c.direction = RTL.test(line) ? "rtl" : "ltr";
      c.fillText(line, x, height / 2 + (i - (lines.length - 1) / 2) * size * style.lineHeight);
    });
  };
}

export type Homes = { data: ArrayBuffer; count: number; radius: number };

/**
 * A home for every dot: an even grid over the shape while the dots are large enough to see, loose sand after that.
 * Returns null when the shape has nothing in it.
 */
export function homesOf(draw: Draw, width: number, height: number, count: number, dotSize: number): Homes | null {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const c = canvas.getContext("2d", { willReadFrequently: true });
  if (!c) return null;
  draw(c, width, height);
  const { data: pixels } = c.getImageData(0, 0, width, height);
  // As signed numbers a pixel is below zero when it is at least half opaque: its alpha is the highest byte.
  const colors = new Int32Array(pixels.buffer);
  let area = 0;
  for (let i = 0; i < colors.length; i++) if (colors[i]! < 0) area++;
  if (!area) return null;

  let step = Math.sqrt(area / count);
  let spots = new Float64Array(0);
  let inside = new Uint32Array(0);
  if (step > 0.9) {
    // The count of grid points inside is only roughly `count`. Too many would leave holes, so the grid is widened until all fit.
    const found = new Float64Array(count * 2);
    for (; ; step *= 1.01) {
      let at = 0;
      search: for (let y = step / 2; y < height; y += step) {
        const row = Math.floor(y) * width;
        for (let x = step / 2; x < width; x += step) {
          if (colors[row + Math.floor(x)]! >= 0) continue;
          at += 2;
          if (at > found.length) break search;
          found[at - 2] = x;
          found[at - 1] = y;
        }
      }
      if (at > found.length) continue;
      spots = found.subarray(0, at);
      break;
    }
    // Shuffled, so that any part of the list covers the whole shape evenly.
    for (let i = spots.length / 2 - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [spots[i * 2], spots[j * 2]] = [spots[j * 2]!, spots[i * 2]!];
      [spots[i * 2 + 1], spots[j * 2 + 1]] = [spots[j * 2 + 1]!, spots[i * 2 + 1]!];
    }
  }

  // Too small for a grid: any pixel of the shape will do.
  if (!spots.length) {
    inside = new Uint32Array(area);
    for (let i = 0, at = 0; i < colors.length; i++) if (colors[i]! < 0) inside[at++] = i;
  }

  const data = new ArrayBuffer(count * HOME_BYTES);
  const places = new Float32Array(data);
  const tints = new Int32Array(data);
  const grid = spots.length / 2;
  for (let i = 0; i < count; i++) {
    let x: number;
    let y: number;
    if (grid) {
      x = spots[(i % grid) * 2]!;
      y = spots[(i % grid) * 2 + 1]!;
    } else {
      const spot = inside[Math.floor(Math.random() * inside.length)]!;
      x = (spot % width) + Math.random() * 0.999;
      y = Math.floor(spot / width) + Math.random() * 0.999;
    }
    places[i * 4] = x;
    places[i * 4 + 1] = y;
    tints[i * 4 + 2] = tints[i * 4 + 3] = colors[Math.floor(y) * width + Math.floor(x)]! | 0xff000000;
  }
  return { data, count, radius: Math.max(0.35, step * 0.42) * dotSize };
}

/** The homes someone else has worked out, as they are. */
export function homesAt({ places, size }: Places): Homes | null {
  if (!places.length) return null;
  const data = new ArrayBuffer(places.length * HOME_BYTES);
  const spots = new Float32Array(data);
  const bytes = new Uint8ClampedArray(data);
  places.forEach(({ x, y, color = [0, 0, 0] }, i) => {
    spots[i * 4] = x;
    spots[i * 4 + 1] = y;
    for (let k = 0; k < 4; k++) bytes[i * HOME_BYTES + 8 + k] = bytes[i * HOME_BYTES + 12 + k] = (color[k] ?? 1) * 255;
  });
  return { data, count: places.length, radius: size / 2 };
}

/** With more dots than this, sorting them would hold up the page. The number has to fit in 20 bits, see `sorted`. */
const ORDERED = 200_000;

/**
 * Sorts dots by one of their coordinates; those that are level keep their order. The coordinate's bits and the dot's
 * number go into one number together, because plain numbers sort many times faster than anything with a comparison.
 */
const sorted = (coordinates: Uint32Array, axis: 0 | 1, order: Uint32Array) => {
  const keys = new Float64Array(order.length);
  for (let i = 0; i < order.length; i++) {
    const bits = coordinates[order[i]! * 4 + axis]!;
    // The bits of a float sort like the float itself, once those of negative ones are turned round.
    keys[i] = (bits >>> 31 ? ~bits >>> 0 : (bits | 0x80000000) >>> 0) * 0x100000 + i;
  }
  keys.sort();
  const before = order.slice();
  for (let i = 0; i < order.length; i++) order[i] = before[keys[i]! % 0x100000]!;
};

/** The homes, each up to half of `loose` shapes away from where it is. */
const loosened = (homes: ArrayBuffer, n: number, loose: number) => {
  const moved = new Float32Array(homes, 0, n * 4).slice();
  let [left, right] = [Infinity, -Infinity];
  for (let i = 0; i < n; i++) {
    left = Math.min(left, moved[i * 4]!);
    right = Math.max(right, moved[i * 4]!);
  }
  const far = (right - left) * loose;
  for (let i = 0; i < n * 4; i += 4) {
    moved[i] = moved[i]! + (Math.random() - 0.5) * far;
    moved[i + 1] = moved[i + 1]! + (Math.random() - 0.5) * far;
  }
  return moved.buffer;
};

/** The first `n` dots, column by column from the left, and from top to bottom in each. Every column has the same number of dots. */
const columns = (homes: ArrayBuffer, n: number, loose: number): Uint32Array => {
  const coordinates = new Uint32Array(loose ? loosened(homes, n, loose) : homes);
  const order = new Uint32Array(n);
  for (let i = 0; i < n; i++) order[i] = i;
  sorted(coordinates, 0, order);
  const size = Math.ceil(Math.sqrt(n));
  for (let i = 0; i < n; i += size) sorted(coordinates, 1, order.subarray(i, i + size));
  return order;
};

/**
 * Hands out the homes of a new shape so that dots on the left stay on the left and dots at the top stay at the top.
 * Without it they would all cross in the middle. `loose` lets some paths cross: how far from its nearest home a dot may
 * be sent, in widths of the shape.
 */
export function inOrder(before: Homes, next: Homes, loose = 0): Homes {
  const n = Math.min(before.count, next.count);
  if (!n || n > ORDERED) return next;
  const from = columns(before.data, n, loose);
  const to = columns(next.data, n, loose);
  const old = new Uint32Array(next.data);
  const data = old.slice();
  for (let i = 0; i < n; i++) for (let k = 0; k < 4; k++) data[from[i]! * 4 + k] = old[to[i]! * 4 + k]!;
  return { ...next, data: data.buffer };
}
