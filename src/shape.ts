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
  const colors = new Uint32Array(pixels.buffer);
  const filled = (i: number) => pixels[i * 4 + 3]! > 127;
  const inside: number[] = [];
  for (let i = 0; i < width * height; i++) if (filled(i)) inside.push(i);
  if (!inside.length) return null;

  let step = Math.sqrt(inside.length / count);
  let spots: number[] = [];
  if (step > 0.9) {
    // The count of grid points inside is only roughly `count`. Too many would leave holes, so the grid is widened until all fit.
    for (; ; step *= 1.01) {
      spots = [];
      for (let y = step / 2; y < height; y += step) for (let x = step / 2; x < width; x += step) if (filled(Math.floor(y) * width + Math.floor(x))) spots.push(x, y);
      if (spots.length <= count * 2) break;
    }
    // Shuffled, so that any part of the list covers the whole shape evenly.
    for (let i = spots.length / 2 - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [spots[i * 2], spots[j * 2]] = [spots[j * 2]!, spots[i * 2]!];
      [spots[i * 2 + 1], spots[j * 2 + 1]] = [spots[j * 2 + 1]!, spots[i * 2 + 1]!];
    }
  }

  const data = new ArrayBuffer(count * HOME_BYTES);
  const places = new Float32Array(data);
  const tints = new Uint32Array(data);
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
    tints[i * 4 + 2] = tints[i * 4 + 3] = (colors[Math.floor(y) * width + Math.floor(x)]! | 0xff000000) >>> 0;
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

/** With more dots than this, sorting them would hold up the page. */
const ORDERED = 200_000;

/** The first `n` dots, column by column from the left, and from top to bottom in each. Every column has the same number of dots. */
const columns = (places: Float32Array, n: number): Uint32Array => {
  const order = Uint32Array.from({ length: n }, (_, i) => i).sort((a, b) => places[a * 4]! - places[b * 4]!);
  const size = Math.ceil(Math.sqrt(n));
  for (let i = 0; i < n; i += size) order.subarray(i, i + size).sort((a, b) => places[a * 4 + 1]! - places[b * 4 + 1]!);
  return order;
};

/**
 * Hands out the homes of a new shape so that dots on the left stay on the left and dots at the top stay at the top.
 * Without it they would all cross in the middle.
 */
export function inOrder(before: Homes, next: Homes): Homes {
  const n = Math.min(before.count, next.count);
  if (!n || n > ORDERED) return next;
  const from = columns(new Float32Array(before.data), n);
  const to = columns(new Float32Array(next.data), n);
  const old = new Uint32Array(next.data);
  const data = old.slice();
  for (let i = 0; i < n; i++) data.set(old.subarray(to[i]! * 4, to[i]! * 4 + 4), from[i]! * 4);
  return { ...next, data: data.buffer };
}
