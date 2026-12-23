/** Draws the shape on a 2D canvas, in CSS pixels. Whatever is at least half opaque becomes dots, in the colour it has. */
export type Draw = (context: CanvasRenderingContext2D, width: number, height: number) => void;

export type TextStyle = { color: string; font: string; weight: number | string };

/** Bytes per dot in the buffer of homes: x and y as floats, then the colour as four bytes. */
export const HOME_BYTES = 12;

const RTL = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc]/;

/** One line of text, as large as fits, in the middle of the canvas. */
export function textShape(text: string, style: TextStyle): Draw {
  return (c, width, height) => {
    const font = (size: number) => `${style.weight} ${size}px ${style.font}`;
    c.font = font(100);
    const size = Math.min(((width * 0.9) / Math.max(1, c.measureText(text).width)) * 100, height * 0.6);
    c.font = font(size);
    c.direction = RTL.test(text) ? "rtl" : "ltr";
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.fillStyle = style.color;
    c.fillText(text, width / 2, height / 2);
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
    // Shuffled, so that a new shape is made by dots from everywhere and not row by row.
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
    places[i * 3] = x;
    places[i * 3 + 1] = y;
    tints[i * 3 + 2] = colors[Math.floor(y) * width + Math.floor(x)]!;
  }
  return { data, count, radius: Math.max(0.35, step * 0.42) * dotSize };
}
