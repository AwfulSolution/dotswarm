import { defaults, known } from "./defaults.js";
import { forces } from "./forces.js";
import { createGpu, declarationsOf, type Gpu, type Problem, type Trip, type Uniforms } from "./gpu.js";
import { homesAt, homesOf, inOrder, inPlace, textShape, type Align, type Draw, type Homes, type Place, type Places } from "./shape.js";
import { travels, type Travel } from "./travels.js";

export { forces, travels };
export type { Align, Draw, Place, Places, Problem, Travel, Uniforms };

/** What can be changed at any time with `dots.set()`. */
export type DotsSettings = {
  /** What the dots form: text, with \n between its lines, a function that draws on a 2D canvas, or a place for every dot. */
  shape: string | Draw | Places;
  /** How many dots, from 1 to 4,000,000. Default 9000. */
  count?: number;
  /** GLSL code of `vec2 force(vec2 pos, vec2 vel, vec2 home, vec2 pointer, float seed, float time)`. Default `forces.push`. */
  force?: string;
  /** GLSL code of `void look(inout vec4 color, inout float size, vec2 pos, float seed, float time)`, to change how a dot is drawn. Default none. */
  look?: string;
  /**
   * How the dots get to their new places when the shape changes: one of `travels`, or GLSL code of your own for
   * `vec3 travel(vec2 from, vec2 home, float seed, float since)`. The force moves them again once they are there.
   * Default none: the force pulls them over.
   */
  travel?: string | Travel;
  /** Your own values for the force, the look and the travel, declared there for you. `set()` adds to those that are already there. */
  uniforms?: Uniforms;
  /** Size of the dots, relative to the size that just keeps them apart. Default 1. */
  dotSize?: number;
  /** Colour of a text shape, as in CSS. Default "#101113". A drawing brings its own colours. */
  color?: string;
  /** Font family of a text shape, as in CSS. Default "sans-serif". */
  font?: string;
  /** Font weight of a text shape. Default 700. */
  weight?: number | string;
  /** How the lines of a text shape line up. The block as a whole stays in the middle. Default "center". */
  align?: Align;
  /** Distance between the lines of a text shape, relative to the font size. Default 1.15. */
  lineHeight?: number;
};

export type DotsOptions = DotsSettings & {
  /** Where the pointer is followed. Default the canvas; pass `window` (or "window", which is safe on a server) when something lies on top of it, or null to use `point()`. */
  pointerTarget?: HTMLElement | Window | "window" | null;
  /** Upper limit for the pixel ratio of the canvas. Default 2. */
  maxPixelRatio?: number;
  /**
   * Whether to stop drawing once every dot stands still, until something changes. Costs nothing while the page is only
   * being read. Forces and looks that go by the time never rest. Default true.
   */
  rest?: boolean;
  /** Called when a force, a look or a travel doesn't compile, and when the browser takes the graphics card away for good. */
  onProblem?: (problem: Problem) => void;
};

export type Dots = {
  /** Changes some settings and keeps the rest. Returns what is wrong with a new force, look or travel, or null. A bad one is not used; the last good one keeps running. */
  set(settings: Partial<DotsSettings>): Problem | null;
  /** Puts the pointer somewhere, in CSS pixels from the canvas's top left. Without arguments it is gone. */
  point(x?: number, y?: number): void;
  /** Puts every dot in its place at once, without the journey. */
  settle(): void;
  /** Moves every dot at once, in CSS pixels, but not the shape. For when the canvas itself has moved and the dots should seem to stay. */
  shift(x: number, y: number): void;
  /** Frames per second and milliseconds of JavaScript per frame over the last half second. Zeros while nothing moves. */
  readonly stats: { readonly fps: number; readonly ms: number };
  /** Stops everything and frees the memory. The canvas can be used again. */
  destroy(): void;
};

const AWAY = [-1e4, -1e4] as const;
/** Seconds in which the dots take on new colours and sizes, unless their journey sees to it. */
const FADE = 0.6;
/** Seconds after which a journey ends, wherever its dots are. */
const LONGEST = 6;
/** Milliseconds after which a click has nothing to do with what changes now. */
const RECENT = 1000;
const codeOf = (travel: string | Travel) => (typeof travel === "string" ? travel : travel.code);

/** Whether some code uses the time it is given, whatever it calls it. When in doubt, it does. */
const goesByTime = (code: string, name: "force" | "look") => {
  if (!code) return false;
  const bare = code.replace(/\/\*[\s\S]*?\*\/|\/\/.*/g, " ");
  const time = new RegExp(`\\b${name}\\s*\\(([^)]*)\\)\\s*\\{`).exec(bare)?.[1]?.split(",").at(-1)?.trim().split(/\s+/).at(-1);
  if (!time || !/^\w+$/.test(time)) return true;
  return /\b(since|df_\w+)\b/.test(bare) || bare.match(new RegExp(`\\b${time}\\b`, "g"))!.length > 1;
};

/**
 * Fills a canvas with dots that form a shape. The canvas needs a size from CSS.
 * Returns null where WebGL 2 is missing, so show something else then.
 */
export function createDots(canvas: HTMLCanvasElement, options: DotsOptions): Dots | null {
  const { pointerTarget: target = canvas, maxPixelRatio = 2, rest = true, onProblem, ...first } = options;
  const pointerTarget = target === "window" ? window : target;
  const now = { ...defaults, ...known(first) } as Required<DotsSettings>;
  let declarations = declarationsOf(now.uniforms);
  let gpu: Gpu | null = createGpu(canvas);
  if (!gpu) return null;

  const calm = window.matchMedia("(prefers-reduced-motion: reduce)");
  const stats = { fps: 0, ms: 0 };
  let resting = false; // every dot stands still and nothing can move it until something changes
  let changes = 0; // whatever could move a dot or change its look counts here
  let askedAt = 0;
  let askedOf = -1;
  let finger: PointerEvent | null = null; // where the pointer was last seen, not yet looked into
  let pointer: readonly [number, number] = AWAY;
  let width = 0;
  let height = 0;
  let ratio = 1;
  let seen = true;
  let gone = false;
  let request = 0;
  let last = 0;
  let time = 0;
  let turn = 0;
  let changed = -FADE;
  let looked = -FADE; // when nothing but the look has changed
  let given: Uniforms = now.uniforms; // the uniforms in use; new ones wait with the code and the shape they belong to
  const trip = { on: false, luck: 0, origin: [0, 0] } as { -readonly [key in keyof Trip]: Trip[key] };
  let due = true; // the next change of shape is one the dots travel for, not just a canvas of another size
  let pressed: { event: PointerEvent; at: number } | null = null;
  let places: Homes | null = null;
  let lostAt = -Infinity;
  let since = 0;
  let frames = 0;
  let spent = 0;

  let lively = true; // the force or the look goes by the time, so there is never a last picture
  const compile = (force: string, look: string, travel: string | Travel, declared: string) => {
    const problem = gpu ? gpu.code(force, look, codeOf(travel), declared) : null;
    if (problem) onProblem?.(problem);
    else lively = goesByTime(force, "force") || goesByTime(look, "look");
    return problem;
  };

  /** How far something that began at `then` is, from 0 to 1. Without motion it is over at once. */
  const faded = (then: number) => (request ? Math.min(1, (time - then) / FADE) : 1);
  const draw = () => gpu?.draw(width, height, ratio, faded(changed), faded(looked), time, time - changed, given, request ? trip : { ...trip, on: false });

  /** Uses the code and the uniforms that were set last. */
  const commit = () => {
    given = now.uniforms;
    if (gpu?.swap()) looked = time;
  };

  /** Where the visitor has just pressed, or the middle. */
  const originOf = (): Trip["origin"] => {
    if (!pressed || performance.now() - pressed.at > RECENT) return [width / 2, height / 2];
    const box = canvas.getBoundingClientRect();
    return [((pressed.event.clientX - box.left) / box.width) * width, ((pressed.event.clientY - box.top) / box.height) * height];
  };

  const reshape = async () => {
    const mine = ++turn;
    const { shape, font, weight } = now;
    if (typeof shape === "string") await document.fonts.load(`${weight} 40px ${font}`, shape).catch(() => {});
    if (gone || mine !== turn || !gpu) return;
    if (!width || !height) return commit();
    const count = Math.min(4_000_000, Math.max(1, Math.round(now.count) || 1));
    const own = typeof shape === "object";
    const still = calm.matches;
    const fresh = own ? homesAt(shape) : homesOf(typeof shape === "string" ? textShape(shape, now) : shape, width, height, count, now.dotSize);
    const nothing: Homes = { data: new ArrayBuffer(0), count: 0, stay: 0, radius: places?.radius ?? 1 };
    // Whoever hands out the places also says which dot goes where. Where there is no shape, the dots shrink where they are.
    const loose = due && typeof now.travel === "object" ? now.travel.loose : 0;
    const homes = !places || still ? (fresh ?? nothing) : own || !fresh ? inPlace(places, fresh ?? nothing) : inOrder(places, fresh, loose);
    given = now.uniforms;
    gpu.homes(homes, places, width, height, still);
    places = homes.count ? homes : null;
    changed = time;
    Object.assign(trip, { on: due && !!codeOf(now.travel) && !still, luck: Math.random(), origin: originOf() });
    due = false;
    if (!request) draw();
    stir();
  };

  /** The dots that were left over when the shape changed have shrunk away. */
  const trim = () => {
    if (!gpu || !places || places.count === places.stay) return;
    gpu.trim();
    places = places.stay ? { ...places, count: places.stay } : null;
  };

  const frame = (at: number) => {
    request = requestAnimationFrame(frame);
    const dt = Math.min(1 / 30, last ? (at - last) / 1000 : 1 / 60);
    last = at;
    time += dt;
    const start = performance.now();
    if (finger) {
      const box = canvas.getBoundingClientRect();
      pointer = [((finger.clientX - box.left) / box.width) * width, ((finger.clientY - box.top) / box.height) * height];
      finger = null;
    }
    // Now and then the card is asked whether any dot still moves. Its answer takes a frame or two.
    const ask = rest && !lively && time - changed > FADE && time - askedAt > 0.25;
    if (ask) {
      askedAt = time;
      askedOf = changes;
    }
    if (time - changed > LONGEST) trip.on = false;
    if (!trip.on && time - changed > FADE) trim();
    gpu!.move(width, height, pointer, time, time - changed, faded(changed), dt, given, trip, undefined, ask);
    draw();
    if (gpu!.answer() === false && askedOf === changes) {
      pause();
      resting = true;
      return;
    }
    spent += performance.now() - start;
    frames++;
    if (!since) since = at;
    else if (at - since >= 500) {
      stats.fps = (frames * 1000) / (at - since);
      stats.ms = spent / frames;
      since = at;
      frames = spent = 0;
    }
  };

  /** Nothing is worked out while the canvas is off the screen, the tab is in the background or motion is unwanted. */
  const pause = () => {
    cancelAnimationFrame(request);
    request = last = since = frames = spent = stats.fps = stats.ms = 0;
    resting = false;
  };
  const wake = () => {
    pause();
    if (!gone && gpu && seen && !document.hidden && !calm.matches) request = requestAnimationFrame(frame);
  };

  /** Something has changed that may move the dots again. */
  const stir = () => {
    changes++;
    if (resting) wake();
  };

  const fit = () => {
    const [w, h] = [canvas.clientWidth, canvas.clientHeight];
    const r = Math.min(maxPixelRatio, window.devicePixelRatio || 1);
    if (w === width && h === height && r === ratio) return;
    [width, height, ratio] = [w, h, r];
    canvas.width = Math.round(w * r);
    canvas.height = Math.round(h * r);
    // Without a size from CSS a canvas takes its size from its pixels, and would grow with every pass.
    if (canvas.clientWidth !== w) canvas.style.width = `${w}px`;
    if (canvas.clientHeight !== h) canvas.style.height = `${h}px`;
    void reshape();
    // The canvas has just been emptied, and the next frame may come too late.
    draw();
  };

  const follow = (event: Event) => {
    // A mouse can report many times a frame. Its place on the canvas is only worked out when a frame needs it.
    finger = event as PointerEvent;
    stir();
  };
  const leave = () => {
    finger = null;
    if (pointer === AWAY) return;
    pointer = AWAY;
    stir();
  };
  // A finger that lifts leaves too: it has no place on the screen any more.
  const lift = (event: Event) => {
    if ((event as PointerEvent).pointerType !== "mouse") leave();
  };
  const press = (event: Event) => {
    pressed = { event: event as PointerEvent, at: performance.now() };
  };
  const settle = () => {
    wake();
    void reshape();
  };

  const lose = (event: Event) => {
    event.preventDefault();
    gpu = null;
    wake();
    // A force that is too heavy can cost us the graphics card again and again. The second time in a row is the last.
    if (performance.now() - lostAt < 10_000) {
      api.destroy();
      onProblem?.({ line: 0, message: "The browser took the graphics card away twice in a row. The force may be too heavy." });
    }
    lostAt = performance.now();
  };
  const regain = () => {
    gpu = createGpu(canvas);
    if (!gpu) return;
    compile(now.force, now.look, now.travel, declarations);
    settle();
  };

  const sight = new IntersectionObserver((entries) => {
    seen = entries[entries.length - 1]!.isIntersecting;
    wake();
  });
  const size = new ResizeObserver(fit);
  const on: [EventTarget, string, (event: Event) => void][] = [
    [canvas, "webglcontextlost", lose],
    [canvas, "webglcontextrestored", regain],
    [document, "visibilitychange", wake],
    [calm, "change", settle],
    [document, "pointerdown", press],
  ];
  if (pointerTarget) {
    on.push([pointerTarget, "pointermove", follow], [pointerTarget, "pointerdown", follow], [pointerTarget, "pointerup", lift], [pointerTarget, "pointercancel", leave]);
    // The window itself has no "leave"; the document's root does.
    on.push([pointerTarget === window ? document.documentElement : pointerTarget, "pointerleave", leave]);
  }

  const api: Dots = {
    set(settings) {
      if (gone) return null;
      const next = known(settings);
      if (next.uniforms) next.uniforms = { ...now.uniforms, ...next.uniforms };
      const declared = next.uniforms ? declarationsOf(next.uniforms) : declarations;
      let problem: Problem | null = null;
      const { force = now.force, look = now.look, travel = now.travel } = next;
      const others = codeOf(travel) !== codeOf(now.travel);
      if (force !== now.force || look !== now.look || others || declared !== declarations) {
        problem = compile(force, look, travel, declared);
        // The old code was compiled with the old uniforms, so the two stay together.
        if (problem) {
          delete next.force;
          delete next.look;
          delete next.travel;
          delete next.uniforms;
        } else {
          declarations = declared;
        }
      }
      Object.assign(now, next);
      if (["shape", "count", "dotSize", "color", "font", "weight", "align", "lineHeight"].some((key) => key in next)) {
        due = true;
        void reshape();
      } else {
        // Dots that are still on the old kind of journey can't go on with it.
        if (others && !problem) trip.on = false;
        commit();
        // Nothing else would show the change while there is no motion.
        if (!request && !resting) draw();
      }
      stir();
      return problem;
    },
    point(x, y) {
      finger = null;
      pointer = x === undefined || y === undefined ? AWAY : [x, y];
      stir();
    },
    settle() {
      trim();
      if (!gpu || !places) return;
      gpu.homes(places, places, width, height, true);
      changed = looked = time - FADE;
      trip.on = false;
      draw();
      stir();
    },
    shift(x, y) {
      if (!gpu || (!x && !y)) return;
      gpu.move(width, height, pointer, time, time - changed, faded(changed), 0, given, trip, [x, y]);
      if (!request) draw();
      stir();
    },
    stats,
    destroy() {
      if (gone) return;
      gone = true;
      wake();
      sight.disconnect();
      size.disconnect();
      for (const [from, name, run] of on) from.removeEventListener(name, run);
      gpu?.free();
      gpu = null;
    },
  };

  // If the first force is broken, the default one runs instead.
  if (compile(now.force, now.look, now.travel, declarations)) {
    now.force = defaults.force;
    now.look = defaults.look;
    now.travel = defaults.travel;
    gpu.code(now.force, now.look, "", declarations);
  }
  for (const [from, name, run] of on) from.addEventListener(name, run);
  fit();
  sight.observe(canvas);
  size.observe(canvas);
  return api;
}
