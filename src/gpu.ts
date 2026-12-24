import { HOME_BYTES, type Homes } from "./shape.js";

/** What is wrong with a force, a look or a travel: the line in your code, starting at 1 (0 when it is about no line), and the compiler's words. */
export type Problem = { line: number; message: string; in?: "force" | "look" | "travel" };
/** The journey the dots are on: whether they are, a number that is another one each time, and the point it starts from. */
export type Trip = { on: boolean; luck: number; origin: readonly [number, number] };
/** Your own values inside the force: a number becomes `float`, an array of 2, 3 or 4 numbers becomes `vec2`, `vec3` or `vec4`. */
export type Uniforms = Record<string, number | readonly number[]>;

const STATE_BYTES = 16;
const LOOK_BYTES = 8;
const typeOf = (value: number | readonly number[]) => (typeof value === "number" ? "float" : `vec${value.length}`);
/** The declarations of `uniforms`. When this text changes, the force has to be compiled again. */
export const declarationsOf = (uniforms: Uniforms) =>
  Object.entries(uniforms)
    .map(([name, value]) => {
      if (!/^[a-z]\w*$/i.test(name) || /^df_|__/.test(name)) throw new TypeError(`dotswarm: "${name}" can't be the name of a uniform`);
      if (typeof value !== "number" && (value.length < 2 || value.length > 4)) throw new TypeError(`dotswarm: uniform "${name}" needs a number or an array of 2, 3 or 4 numbers`);
      return `uniform ${typeOf(value)} ${name};`;
    })
    .join("\n");

// The user's code sits between these two. `#line 1` makes the compiler count its lines from 1.
const before = (declarations: string, travel: string) => `#version 300 es
precision highp float;
layout(location = 0) in vec4 df_state;
layout(location = 1) in vec2 df_home;
layout(location = 2) in vec4 tint;
layout(location = 4) in vec4 df_from;
out vec4 df_next;
uniform float df_fade;
uniform vec2 resolution;
uniform vec2 df_pointer;
uniform vec2 df_shift;
uniform vec2 df_shifted;
uniform float df_time;
uniform float df_dt;
uniform float since;
uniform bool df_watch;
vec2 from;
${declarations}
${travel && journey(travel)}
#line 1 0
`;
const SEED = "float((uint(gl_VertexID) * 2654435761u) >> 8) / 16777216.0";
// Whatever the force comes up with, a dot that is lost starts again from home: NaN fails every comparison.
// While `df_watch` is on, only dots that still move are put where the card can see them.
// A dot on a journey is where the journey says. The force has it back as soon as it is home.
const after = (travel: string) => `
void main() {
  float seed = ${SEED};
  from = df_from.xy + df_shifted;
  vec2 a = vec2(0.0), v = df_state.zw, p = df_state.xy + df_shift;
  ${travel && `vec3 way = df_way(vec4(from, df_from.zw), df_home, seed);
  bool under = df_on && (distance(way.xy, df_home) > 0.02 || abs(way.z - 1.0) > 0.01 || along < 0.999);
  if (under) {
    if (df_dt > 0.0) v = (way.xy - df_state.xy) / df_dt;
    p = way.xy + df_shift;
    a = vec2(1.0);
  } else`} {
    a = force(df_state.xy, df_state.zw, df_home, df_pointer, seed, df_time);
    v += a * df_dt;
  }
  float speed = length(v);
  if (speed > 6000.0) v *= ${travel ? "under ? 0.0 : " : ""}6000.0 / speed; // a jump leaves no speed behind
  ${travel && "if (!under)"} p += v * df_dt;
  bool fine = abs(p.x) < 1e5 && abs(p.y) < 1e5 && abs(v.x) < 1e5 && abs(v.y) < 1e5;
  df_next = fine ? vec4(p, v) : vec4(df_home, 0.0, 0.0);
  if (df_watch) {
    gl_Position = fine && dot(v, v) < 0.0025 && dot(a, a) < 0.0625 ? vec4(2.0, 2.0, 0.0, 1.0) : vec4(0.0, 0.0, 0.0, 1.0);
    gl_PointSize = 2.0;
  }
}`;
/**
 * The visitor's `travel`, counted as source 1 in the compiler's messages. A dot that was moving when it set out first
 * coasts to a halt, so its journey begins without a jolt. The seed is another one each time, and so are the paths.
 * `along` says how much of its new colour and size a dot has. Without a word from the journey, time decides.
 */
const journey = (travel: string) => `
uniform vec2 origin; uniform bool df_on; uniform float df_luck;
float along;
#line 1 1
${travel}
vec3 df_way(vec4 start, vec2 home, float seed) {
  along = df_fade;
  if (!df_on) return vec3(home, 1.0);
  return travel(start.xy + start.zw * (1.0 - exp(-since * 8.0)) / 8.0, home, fract(seed + df_luck), since);
}`;
const NOTHING = `#version 300 es
precision lowp float; out vec4 c; void main() { c = vec4(0.0); }`;
const PLAIN = "void look(inout vec4 color, inout float size, vec2 pos, float seed, float time) {}";
// What can't be seen is left out.
const drawOf = (declarations: string, look: string, travel: string) => `#version 300 es
precision highp float;
layout(location = 0) in vec4 df_state;
layout(location = 1) in vec2 df_home;
layout(location = 2) in vec4 df_color;
layout(location = 3) in uvec2 df_was;
layout(location = 4) in vec4 df_from;
uniform vec2 df_shifted;
uniform int df_old; uniform int df_stay; uniform float df_looked;
uniform vec2 resolution;
uniform float since;
uniform float df_time; uniform float df_radius; uniform float df_ratio; uniform float df_fade;
out vec4 df_tint; out float df_width; out float df_soft; flat out uvec2 df_shown;
${declarations}
${travel && journey(travel)}
#line 1 0
${look || PLAIN}
void main() {
  vec4 color = df_color;
  float size = df_radius * 2.0, fresh = df_fade, grown = 1.0;
  ${travel && `grown = df_way(df_from + vec4(df_shifted, 0.0, 0.0), df_home, ${SEED}).z; fresh = clamp(along, 0.0, 1.0);`}
  look(color, size, df_state.xy, ${SEED}, df_time);
  // From what it looked like when the last change began to what it looks like now. Those that come begin at nothing,
  // and those that go end there.
  fresh = min(fresh, df_looked);
  if (fresh < 1.0) color = mix(vec4((uvec4(df_was.x) >> uvec4(0, 8, 16, 24)) & 255u) / 255.0, clamp(color, 0.0, 1.0), fresh);
  if (gl_VertexID >= df_stay) size = 0.0;
  if (fresh < 1.0) size = mix(gl_VertexID < df_old ? uintBitsToFloat(df_was.y) : 0.0, size, fresh);
  size *= grown;
  uvec4 bytes = uvec4(clamp(color, 0.0, 1.0) * 255.0 + 0.5);
  df_shown = uvec2(bytes.r | bytes.g << 8 | bytes.b << 16 | bytes.a << 24, floatBitsToUint(max(0.0, size)));
  df_soft = max(0.0, size) * 0.5 * df_ratio;
  df_width = ceil(df_soft * 2.0 + 2.0);
  df_tint = clamp(color, 0.0, 1.0);
  gl_Position = df_tint.a > 0.0 && df_soft > 0.0 ? vec4(df_state.x / resolution.x * 2.0 - 1.0, 1.0 - df_state.y / resolution.y * 2.0, 0.0, 1.0) : vec4(2.0, 2.0, 0.0, 1.0);
  gl_PointSize = df_width;
}`;
const DISC = `#version 300 es
precision highp float;
in vec4 df_tint; in float df_width; in float df_soft; out vec4 color;
void main() {
  float a = clamp(df_soft + 0.5 - length(gl_PointCoord - 0.5) * df_width, 0.0, 1.0) * min(1.0, df_soft * 2.0) * df_tint.a;
  color = vec4(df_tint.rgb * a, a);
}`;

export type Gpu = NonNullable<ReturnType<typeof createGpu>>;

/**
 * Where each dot is and how fast it goes stays in the graphics card's memory. A vertex shader reads one buffer, moves
 * the dots and writes the other (transform feedback), then the two swap places.
 */
export function createGpu(canvas: HTMLCanvasElement) {
  const context = canvas.getContext("webgl2", { alpha: true, antialias: false, depth: false, premultipliedAlpha: true });
  if (!context || context.isContextLost()) return null;
  const gl = context;

  const build = (vertex: string, fragment: string, keep?: string): WebGLProgram | string => {
    const program = gl.createProgram();
    const fail = (log: string | null) => {
      gl.deleteProgram(program);
      return (log || "The shader could not be compiled").replace(/\0/g, "").trim();
    };
    for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]] as const) {
      const shader = gl.createShader(type);
      if (!shader) return fail(null);
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      const works = gl.getShaderParameter(shader, gl.COMPILE_STATUS);
      const log = works ? "" : gl.getShaderInfoLog(shader);
      gl.attachShader(program, shader);
      gl.deleteShader(shader);
      if (!works) return fail(log);
    }
    if (keep) gl.transformFeedbackVaryings(program, [keep], gl.INTERLEAVED_ATTRIBS);
    gl.linkProgram(program);
    return gl.getProgramParameter(program, gl.LINK_STATUS) ? program : fail(gl.getProgramInfoLog(program));
  };

  /** A program, and where its uniforms are. */
  const kit = (program: WebGLProgram) => {
    const places = new Map<string, WebGLUniformLocation | null>();
    const at = (name: string) => {
      if (!places.has(name)) places.set(name, gl.getUniformLocation(program, name));
      return places.get(name)!;
    };
    const give = (uniforms: Uniforms) => {
      for (const name in uniforms) {
        const value = uniforms[name]!;
        if (typeof value === "number") gl.uniform1f(at(name), value);
        else if (value.length === 2) gl.uniform2fv(at(name), value as number[]);
        else if (value.length === 3) gl.uniform3fv(at(name), value as number[]);
        else gl.uniform4fv(at(name), value as number[]);
      }
    };
    return { program, at, give };
  };
  type Kit = ReturnType<typeof kit>;
  const problemOf = (log: string, code: string, travel: string, where: "force" | "look"): Problem => {
    const found = /ERROR:\s*(\d+):(\d+):\s*([^\n]*)/.exec(log);
    const inTravel = !!travel && found?.[1] === "1";
    const last = (inTravel ? travel : code).split("\n").length;
    return { line: found ? Math.min(last, Math.max(1, Number(found[2]))) : 0, message: (found?.[3] ?? log).trim(), in: inTravel ? "travel" : where };
  };

  const buildLook = (source: string) => build(source, DISC, "df_shown");
  const first = buildLook(drawOf("", "", ""));
  if (typeof first === "string") return null;
  let drawing: Kit | null = kit(first);
  let moving: Kit | null = null;
  const running = { force: "", look: drawOf("", "", "") }; // the whole source of both, the ones in waiting if there are any
  let waiting: { moving?: Kit; drawing?: Kit } = {}; // compiled, and used from the next change on

  type Side = { state: WebGLBuffer; reads: WebGLVertexArrayObject; writes: WebGLTransformFeedback };
  // Nothing else draws on this canvas, so these stay as they are.
  gl.clearColor(0, 0, 0, 0);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

  const watch = gl.createQuery();
  let asked = false;
  const homes = gl.createBuffer();
  const starts = gl.createBuffer(); // the state every dot was in when the shape last changed
  const looks = gl.createBuffer(); // and the colour and size it was drawn with
  let sides: Side[] = [];
  let room = 0;
  let count = 0;
  let now = 0;
  let radius = 1;
  let old = 0; // dots with a higher number have come with the last change
  let stay = 0; // and those from this number on leave with it
  let drawn = false; // whether the dots have been drawn as they are set up now
  let shifted: [number, number] = [0, 0];

  const drop = (old: Side[]) => {
    for (const side of old) {
      gl.deleteBuffer(side.state);
      gl.deleteVertexArray(side.reads);
      gl.deleteTransformFeedback(side.writes);
    }
  };

  const copy = (from: WebGLBuffer, to: WebGLBuffer, start: number, at: number, bytes: number) => {
    gl.bindBuffer(gl.COPY_READ_BUFFER, from);
    gl.bindBuffer(gl.COPY_WRITE_BUFFER, to);
    gl.copyBufferSubData(gl.COPY_READ_BUFFER, gl.COPY_WRITE_BUFFER, start, at, bytes);
    gl.bindBuffer(gl.COPY_READ_BUFFER, null);
    gl.bindBuffer(gl.COPY_WRITE_BUFFER, null);
  };

  /** Repeats the first `have` entries of a buffer until there are `want`. */
  const repeat = (buffer: WebGLBuffer, bytes: number, have: number, want: number) => {
    for (; have > 0 && have < want; have *= 2) copy(buffer, buffer, 0, have * bytes, Math.min(have, want - have) * bytes);
  };

  /** What the dots looked like the last time they were drawn, in a buffer of its own. */
  const catchLooks = (): WebGLBuffer | null => {
    if (!count || !drawn || !drawing) return null;
    const caught = gl.createBuffer();
    const writes = gl.createTransformFeedback();
    gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, writes);
    gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, caught);
    gl.bufferData(gl.TRANSFORM_FEEDBACK_BUFFER, count * LOOK_BYTES, gl.DYNAMIC_COPY);
    // Its uniforms still have the values of that time.
    gl.useProgram(drawing.program);
    gl.bindVertexArray(sides[now]!.reads);
    gl.enable(gl.RASTERIZER_DISCARD);
    gl.beginTransformFeedback(gl.POINTS);
    gl.drawArrays(gl.POINTS, 0, count);
    gl.endTransformFeedback();
    gl.disable(gl.RASTERIZER_DISCARD);
    gl.bindVertexArray(null);
    gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, null);
    gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, null);
    gl.deleteTransformFeedback(writes);
    return caught;
  };

  /** From now on with the code that was compiled last. */
  const swap = () => {
    if (waiting.moving) {
      if (moving) gl.deleteProgram(moving.program);
      moving = waiting.moving;
    }
    if (waiting.drawing) {
      gl.deleteProgram(drawing!.program);
      drawing = waiting.drawing;
      drawn = false;
    }
    waiting = {};
  };

  /** Room for more dots. Those that are already there stay where they are. */
  const grow = (size: number) => {
    const last = sides[now];
    const next = [0, 1].map((): Side => {
      const state = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, state);
      gl.bufferData(gl.ARRAY_BUFFER, size * STATE_BYTES, gl.DYNAMIC_COPY);
      const reads = gl.createVertexArray();
      gl.bindVertexArray(reads);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, homes);
      gl.enableVertexAttribArray(1);
      gl.vertexAttribPointer(1, 2, gl.FLOAT, false, HOME_BYTES, 0);
      gl.enableVertexAttribArray(2);
      gl.vertexAttribPointer(2, 4, gl.UNSIGNED_BYTE, true, HOME_BYTES, 8);
      gl.bindBuffer(gl.ARRAY_BUFFER, looks);
      gl.enableVertexAttribArray(3);
      gl.vertexAttribIPointer(3, 2, gl.UNSIGNED_INT, LOOK_BYTES, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, starts);
      gl.enableVertexAttribArray(4);
      gl.vertexAttribPointer(4, 4, gl.FLOAT, false, STATE_BYTES, 0);
      gl.bindVertexArray(null);
      const writes = gl.createTransformFeedback();
      gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, writes);
      gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, state);
      gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, null);
      return { state, reads, writes };
    });
    // Unbinding here matters: a buffer may not be bound elsewhere while transform feedback writes to it.
    gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, null);
    if (last) copy(last.state, next[0]!.state, 0, 0, room * STATE_BYTES);
    for (const [buffer, bytes] of [[starts, STATE_BYTES], [looks, LOOK_BYTES]] as const) {
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bufferData(gl.ARRAY_BUFFER, size * bytes, gl.DYNAMIC_COPY);
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
    drop(sides);
    sides = next;
    now = 0;
    room = size;
  };

  const set = (at: Kit["at"], { on, luck, origin }: Trip) => {
    gl.uniform1i(at("df_on"), on ? 1 : 0);
    gl.uniform1f(at("df_luck"), luck);
    gl.uniform2f(at("origin"), origin[0], origin[1]);
  };

  /** Remembers where the dots are now, and how fast they go. */
  const mark = () => {
    if (!sides[now]) return;
    copy(sides[now]!.state, starts, 0, 0, room * STATE_BYTES);
    shifted = [0, 0];
  };

  return {
    /** Compiles a new force, look and travel, or says what is wrong with one of them. They wait for the next `homes` or `swap`. */
    code(force: string, look: string, travel: string, declarations: string): Problem | null {
      const sources = { force: before(declarations, travel) + force + after(travel), look: drawOf(declarations, look, travel) };
      const move = sources.force === running.force ? null : build(sources.force, NOTHING, "df_next");
      if (typeof move === "string") return problemOf(move, force, travel, "force");
      const draw = sources.look === running.look ? null : buildLook(sources.look);
      if (typeof draw === "string") {
        if (move) gl.deleteProgram(move);
        return problemOf(draw, look, travel, "look");
      }
      if (move) {
        if (waiting.moving) gl.deleteProgram(waiting.moving.program);
        waiting.moving = kit(move);
      }
      if (draw) {
        if (waiting.drawing) gl.deleteProgram(waiting.drawing.program);
        waiting.drawing = kit(draw);
      }
      Object.assign(running, sources);
      return null;
    },
    /** Starts to use the code that was compiled last. Returns whether the dots will look different for it. */
    swap(): boolean {
      const caught = waiting.drawing ? catchLooks() : null;
      swap();
      if (!caught) return false;
      copy(caught, looks, 0, 0, count * LOOK_BYTES);
      gl.deleteBuffer(caught);
      old = count;
      return true;
    },
    /**
     * Gives every dot its home. When `still` they are put there at once. New dots split off from those that are there,
     * or come from all over the canvas when there are none.
     */
    homes(next: Homes, before: Homes | null, width: number, height: number, still: boolean) {
      const caught = catchLooks();
      swap();
      const had = Math.min(count, next.count);
      ({ radius, stay, count } = next);
      gl.bindBuffer(gl.ARRAY_BUFFER, homes);
      gl.bufferData(gl.ARRAY_BUFFER, next.data, gl.STATIC_DRAW);
      gl.bindBuffer(gl.ARRAY_BUFFER, null);
      if (count > room) grow(count);
      if (caught) {
        copy(caught, looks, 0, 0, had * LOOK_BYTES);
        repeat(looks, LOOK_BYTES, had, count);
        gl.deleteBuffer(caught);
      } else if (count) {
        const colors = new Uint32Array(next.data);
        const plain = new Uint32Array(count * 2);
        for (let i = 0; i < count; i++) plain[i * 2] = colors[i * 3 + 2]!;
        gl.bindBuffer(gl.ARRAY_BUFFER, looks);
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, plain);
        gl.bindBuffer(gl.ARRAY_BUFFER, null);
      }
      old = caught ? had : 0;
      if (count && (still || !had)) {
        const place = new Float32Array(next.data);
        const origin = before?.count ? new Float32Array(before.data) : null;
        const states = new Float32Array(count * 4);
        for (let i = 0; i < count; i++) {
          const parent = origin ? (i % before!.count) * 3 : 0;
          states[i * 4] = still ? place[i * 3]! : origin ? origin[parent]! : Math.random() * width;
          states[i * 4 + 1] = still ? place[i * 3 + 1]! : origin ? origin[parent + 1]! : Math.random() * height;
        }
        gl.bindBuffer(gl.ARRAY_BUFFER, sides[now]!.state);
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, states);
        gl.bindBuffer(gl.ARRAY_BUFFER, null);
      } else if (count) repeat(sides[now]!.state, STATE_BYTES, had, count);
      mark();
      drawn = false;
    },
    /** The dots that were left over have shrunk away. */
    trim() {
      count = stay;
    },
    /** What the last `ask` has found: whether any dot was still moving. Undefined until the card has answered. */
    answer(): boolean | undefined {
      if (!asked || !gl.getQueryParameter(watch, gl.QUERY_RESULT_AVAILABLE)) return undefined;
      asked = false;
      return !!gl.getQueryParameter(watch, gl.QUERY_RESULT);
    },
    /** Moves the dots by one step, and besides that by `shift`, in pixels. `ask` also looks whether any of them still moves. */
    move(width: number, height: number, pointer: readonly [number, number], time: number, since: number, fade: number, dt: number, uniforms: Uniforms, trip: Trip, shift: readonly [number, number] = [0, 0], ask = false) {
      if (!moving || !count) return;
      const looks = ask && !asked;
      const { program, at, give } = moving;
      gl.useProgram(program);
      gl.uniform2f(at("resolution"), width, height);
      gl.uniform2f(at("df_pointer"), pointer[0], pointer[1]);
      gl.uniform2f(at("df_shift"), shift[0], shift[1]);
      gl.uniform2f(at("df_shifted"), shifted[0], shifted[1]);
      gl.uniform1f(at("df_time"), time);
      gl.uniform1f(at("since"), since);
      gl.uniform1f(at("df_dt"), dt);
      gl.uniform1f(at("df_fade"), fade);
      gl.uniform1i(at("df_watch"), looks ? 1 : 0);
      set(at, trip);
      give(uniforms);
      gl.bindVertexArray(sides[now]!.reads);
      if (looks) {
        gl.colorMask(false, false, false, false);
        gl.beginQuery(gl.ANY_SAMPLES_PASSED_CONSERVATIVE, watch);
      } else gl.enable(gl.RASTERIZER_DISCARD);
      gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, sides[1 - now]!.writes);
      gl.beginTransformFeedback(gl.POINTS);
      gl.drawArrays(gl.POINTS, 0, count);
      gl.endTransformFeedback();
      gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, null);
      if (looks) {
        gl.endQuery(gl.ANY_SAMPLES_PASSED_CONSERVATIVE);
        gl.colorMask(true, true, true, true);
        asked = true;
      } else gl.disable(gl.RASTERIZER_DISCARD);
      gl.bindVertexArray(null);
      now = 1 - now;
      shifted = [shifted[0] + shift[0], shifted[1] + shift[1]];
    },
    /** `fade` goes from 0, how the dots looked before the last change, to 1. `looked` does the same after a change of nothing but the look. */
    draw(width: number, height: number, ratio: number, fade: number, looked: number, time: number, since: number, uniforms: Uniforms, trip: Trip) {
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.clear(gl.COLOR_BUFFER_BIT);
      if (!count || !drawing) return;
      const { program, at, give } = drawing;
      gl.useProgram(program);
      gl.uniform2f(at("resolution"), width, height);
      gl.uniform1f(at("df_radius"), radius);
      gl.uniform1i(at("df_old"), old);
      gl.uniform1i(at("df_stay"), stay);
      gl.uniform1f(at("df_looked"), looked);
      gl.uniform1f(at("df_ratio"), ratio);
      gl.uniform1f(at("df_fade"), fade);
      gl.uniform1f(at("df_time"), time);
      gl.uniform1f(at("since"), since);
      gl.uniform2f(at("df_shifted"), shifted[0], shifted[1]);
      set(at, trip);
      give(uniforms);
      gl.bindVertexArray(sides[now]!.reads);
      gl.drawArrays(gl.POINTS, 0, count);
      gl.bindVertexArray(null);
      drawn = true;
    },
    /** Frees everything but the context, so the same canvas can be used again. */
    free() {
      drop(sides);
      sides = [];
      count = room = 0;
      gl.deleteQuery(watch);
      gl.deleteBuffer(homes);
      gl.deleteBuffer(starts);
      gl.deleteBuffer(looks);
      if (drawing) gl.deleteProgram(drawing.program);
      if (moving) gl.deleteProgram(moving.program);
      for (const kit of [waiting.moving, waiting.drawing]) if (kit) gl.deleteProgram(kit.program);
      waiting = {};
      drawing = moving = null;
      gl.clear(gl.COLOR_BUFFER_BIT);
    },
  };
}
