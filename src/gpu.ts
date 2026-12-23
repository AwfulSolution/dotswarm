import { HOME_BYTES, type Homes } from "./shape.js";

/** What is wrong with a force: the line in your code, starting at 1 (0 when it is about no line), and the compiler's words. */
export type Problem = { line: number; message: string };
/** Your own values inside the force: a number becomes `float`, an array of 2, 3 or 4 numbers becomes `vec2`, `vec3` or `vec4`. */
export type Uniforms = Record<string, number | readonly number[]>;

const STATE_BYTES = 16;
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
const before = (declarations: string) => `#version 300 es
precision highp float;
layout(location = 0) in vec4 df_state;
layout(location = 1) in vec2 df_home;
out vec4 df_next;
uniform vec2 resolution;
uniform vec2 df_pointer;
uniform float df_time;
uniform float df_dt;
${declarations}
#line 1
`;
const AFTER = `
void main() {
  float seed = float((uint(gl_VertexID) * 2654435761u) >> 8) / 16777216.0;
  vec2 v = df_state.zw + force(df_state.xy, df_state.zw, df_home, df_pointer, seed, df_time) * df_dt;
  float speed = length(v);
  if (speed > 6000.0) v *= 6000.0 / speed;
  vec2 p = df_state.xy + v * df_dt;
  // Whatever the force comes up with, a dot that is lost starts again from home. NaN fails every comparison.
  bool fine = abs(p.x) < 1e5 && abs(p.y) < 1e5 && abs(v.x) < 1e5 && abs(v.y) < 1e5;
  df_next = fine ? vec4(p, v) : vec4(df_home, 0.0, 0.0);
}`;
const NOTHING = `#version 300 es
precision lowp float; out vec4 c; void main() { c = vec4(0.0); }`;
const DRAW = `#version 300 es
precision highp float;
layout(location = 0) in vec4 state;
layout(location = 2) in vec4 color;
layout(location = 3) in vec4 before;
uniform vec2 screen; uniform float radius; uniform float fade; out vec3 tint; out float size;
void main() {
  gl_Position = vec4(state.x / screen.x * 2.0 - 1.0, 1.0 - state.y / screen.y * 2.0, 0.0, 1.0);
  size = ceil(radius * 2.0 + 2.0); gl_PointSize = size; tint = mix(before.rgb, color.rgb, fade);
}`;
const DISC = `#version 300 es
precision highp float;
in vec3 tint; in float size; uniform float radius; out vec4 color;
void main() {
  float a = clamp(radius + 0.5 - length(gl_PointCoord - 0.5) * size, 0.0, 1.0) * min(1.0, radius * 2.0);
  color = vec4(tint * a, a);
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

  const drawing = build(DRAW, DISC);
  if (typeof drawing === "string") return null;
  const look = { screen: gl.getUniformLocation(drawing, "screen"), radius: gl.getUniformLocation(drawing, "radius"), fade: gl.getUniformLocation(drawing, "fade") };

  let moving: WebGLProgram | null = null;
  const places = new Map<string, WebGLUniformLocation | null>();
  const at = (name: string) => {
    if (!places.has(name)) places.set(name, gl.getUniformLocation(moving!, name));
    return places.get(name)!;
  };

  type Side = { state: WebGLBuffer; reads: WebGLVertexArrayObject; writes: WebGLTransformFeedback };
  const homes = gl.createBuffer();
  let sides: Side[] = [];
  let room = 0;
  let count = 0;
  let now = 0;
  let radius = 1;
  let radiusBefore = 1;
  let shown = 0;
  let tints = new Uint32Array(0);

  const drop = (old: Side[]) => {
    for (const side of old) {
      gl.deleteBuffer(side.state);
      gl.deleteVertexArray(side.reads);
      gl.deleteTransformFeedback(side.writes);
    }
  };

  /** Room for more dots. Those that are already there stay where they are; `fresh` holds the new ones. */
  const grow = (size: number, fresh: Float32Array<ArrayBuffer>) => {
    const old = sides[now];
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
      gl.enableVertexAttribArray(3);
      gl.vertexAttribPointer(3, 4, gl.UNSIGNED_BYTE, true, HOME_BYTES, 12);
      gl.bindVertexArray(null);
      const writes = gl.createTransformFeedback();
      gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, writes);
      gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, state);
      gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, null);
      return { state, reads, writes };
    });
    // Unbinding here matters: a buffer may not be bound elsewhere while transform feedback writes to it.
    gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, null);
    gl.bindBuffer(gl.ARRAY_BUFFER, next[0]!.state);
    gl.bufferSubData(gl.ARRAY_BUFFER, room * STATE_BYTES, fresh);
    if (old) {
      gl.bindBuffer(gl.COPY_READ_BUFFER, old.state);
      gl.copyBufferSubData(gl.COPY_READ_BUFFER, gl.ARRAY_BUFFER, 0, 0, room * STATE_BYTES);
      gl.bindBuffer(gl.COPY_READ_BUFFER, null);
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
    drop(sides);
    sides = next;
    now = 0;
    room = size;
  };

  return {
    /** Swaps in a new force, or says what is wrong with it and keeps the old one. */
    force(code: string, declarations: string): Problem | null {
      const made = build(before(declarations) + code + AFTER, NOTHING, "df_next");
      if (typeof made === "string") {
        const found = /ERROR:\s*\d+:(\d+):\s*([^\n]*)/.exec(made);
        const last = code.split("\n").length;
        return { line: found ? Math.min(last, Math.max(1, Number(found[1]))) : 0, message: (found?.[2] ?? made).trim() };
      }
      if (moving) gl.deleteProgram(moving);
      moving = made;
      places.clear();
      return null;
    },
    /** Gives every dot its home. Dots that are new start somewhere on the canvas, or at home when `still`. */
    /** New dots split off from those of `before`, or come from all over the canvas when there are none. */
    homes(next: Homes, before: Homes | null, width: number, height: number, still: boolean) {
      // Dots that are already there go from the colour they have to the new one.
      const all = new Uint32Array(next.data);
      const colors = new Uint32Array(next.count);
      const parents = before?.count ? new Uint32Array(before.data) : null;
      for (let i = 0; i < next.count; i++) {
        colors[i] = all[i * 4 + 2]!;
        if (i < tints.length) all[i * 4 + 3] = tints[i]!;
        else if (parents) all[i * 4 + 3] = parents[(i % before!.count) * 4 + 2]!;
      }
      tints = colors;
      radius = next.radius;
      // When there are more dots they start smaller and together cover what the old ones did. A million large ones would be very slow.
      radiusBefore = shown && count ? shown * Math.sqrt(Math.min(1, count / Math.max(1, next.count))) : radius;
      count = next.count;
      gl.bindBuffer(gl.ARRAY_BUFFER, homes);
      gl.bufferData(gl.ARRAY_BUFFER, next.data, gl.STATIC_DRAW);
      gl.bindBuffer(gl.ARRAY_BUFFER, null);
      const place = new Float32Array(next.data);
      const origin = new Float32Array(before?.data ?? new ArrayBuffer(0));
      const first = still ? 0 : room;
      const fresh = new Float32Array(Math.max(0, count - first) * 4);
      for (let i = 0; i < fresh.length / 4; i++) {
        const own = (first + i) * 4;
        const parent = before?.count ? ((first + i) % before.count) * 4 : -1;
        const near = () => (Math.random() - 0.5) * 2.4 * before!.radius;
        fresh[i * 4] = still ? place[own]! : parent < 0 ? Math.random() * width : origin[parent]! + near();
        fresh[i * 4 + 1] = still ? place[own + 1]! : parent < 0 ? Math.random() * height : origin[parent + 1]! + near();
      }
      if (count > room) grow(count, still ? fresh.slice(room * 4) : fresh);
      if (still && count) {
        gl.bindBuffer(gl.ARRAY_BUFFER, sides[now]!.state);
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, fresh);
        gl.bindBuffer(gl.ARRAY_BUFFER, null);
      }
    },
    move(width: number, height: number, pointer: readonly [number, number], time: number, dt: number, uniforms: Uniforms) {
      if (!moving || !count) return;
      gl.useProgram(moving);
      gl.uniform2f(at("resolution"), width, height);
      gl.uniform2f(at("df_pointer"), pointer[0], pointer[1]);
      gl.uniform1f(at("df_time"), time);
      gl.uniform1f(at("df_dt"), dt);
      for (const name in uniforms) {
        const value = uniforms[name]!;
        if (typeof value === "number") gl.uniform1f(at(name), value);
        else if (value.length === 2) gl.uniform2fv(at(name), value as number[]);
        else if (value.length === 3) gl.uniform3fv(at(name), value as number[]);
        else gl.uniform4fv(at(name), value as number[]);
      }
      gl.bindVertexArray(sides[now]!.reads);
      gl.enable(gl.RASTERIZER_DISCARD);
      gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, sides[1 - now]!.writes);
      gl.beginTransformFeedback(gl.POINTS);
      gl.drawArrays(gl.POINTS, 0, count);
      gl.endTransformFeedback();
      gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, null);
      gl.disable(gl.RASTERIZER_DISCARD);
      gl.bindVertexArray(null);
      now = 1 - now;
    },
    /** `fade` goes from 0, the colours and the size before the last change, to 1, the new ones. */
    draw(width: number, height: number, ratio: number, fade: number) {
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      if (!count) return;
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.useProgram(drawing);
      gl.uniform2f(look.screen, width, height);
      shown = radiusBefore + (radius - radiusBefore) * fade;
      gl.uniform1f(look.radius, shown * ratio);
      gl.uniform1f(look.fade, fade);
      gl.bindVertexArray(sides[now]!.reads);
      gl.drawArrays(gl.POINTS, 0, count);
      gl.bindVertexArray(null);
    },
    /** Frees everything but the context, so the same canvas can be used again. */
    free() {
      drop(sides);
      sides = [];
      count = room = 0;
      gl.deleteBuffer(homes);
      gl.deleteProgram(drawing);
      if (moving) gl.deleteProgram(moving);
      moving = null;
      gl.clear(gl.COLOR_BUFFER_BIT);
    },
  };
}
