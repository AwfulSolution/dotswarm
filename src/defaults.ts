import { forces } from "./forces.js";
import type { Uniforms } from "./gpu.js";
import type { Align } from "./shape.js";
import type { Travel } from "./travels.js";

/** Every setting but the shape. */
export const defaults = {
  count: 9000,
  force: forces.push as string,
  look: "",
  travel: "" as string | Travel,
  uniforms: {} as Uniforms,
  dotSize: 1,
  color: "#101113",
  font: "sans-serif",
  weight: 700 as number | string,
  align: "center" as Align,
  lineHeight: 1.15,
};

/** Settings that are given but undefined count as not given. */
export const known = <T extends object>(settings: T): Partial<T> => Object.fromEntries(Object.entries(settings).filter(([, value]) => value !== undefined)) as Partial<T>;
