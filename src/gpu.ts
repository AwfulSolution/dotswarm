import { HOME_BYTES, type Homes } from "./shape.js";

/** What is wrong with a force, a look or a travel: the line in your code, starting at 1 (0 when it is about no line), and the compiler's words. */
export type Problem = { line: number; message: string; in?: "force" | "look" | "travel" };
/** The journey the dots are on: whether they are, a number that is another one each time, and the point it starts from. */
export type Trip = { on: boolean; luck: number; origin: readonly [number, number] };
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
const before = (declarations: string, travel: string) => `#version 300 es
precision highp float;
layout(location = 0) in vec4 df_state;
layout(location = 1) in vec2 df_home;
layout(location = 2) in vec4 tint;
layout(location = 4) in vec4 df_from;
out vec4 df_next;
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
  bool under = distance(way.xy, df_home) > 0.02 || abs(way.z - 1.0) > 0.01;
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
 */
const journey = (travel: string) => `
uniform vec2 origin; uniform bool df_on; uniform float df_luck;
#line 1 1
${travel}
vec3 df_way(vec4 start, vec2 home, float seed) {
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
layout(location = 3) in vec4 df_before;
layout(location = 4) in vec4 df_from;
uniform vec2 df_shifted;
uniform vec2 resolution;
uniform float since;
uniform float df_time; uniform float df_radius; uniform float df_ratio; uniform float df_fade;
out vec4 df_tint; out float df_width; out float df_soft;
${declarations}
${travel && journey(travel)}
#line 1 0
${look || PLAIN}
void main() {
  vec4 color = mix(df_before, df_color, df_fade);
  float size = df_radius * 2.0;
  ${travel && `size *= df_way(df_from + vec4(df_shifted, 0.0, 0.0), df_home, ${SEED}).z;`}
  look(color, size, df_state.xy, ${SEED}, df_time);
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

  const first = build(drawOf("", "", ""), DISC);
  if (typeof first === "string") return null;
  let drawing: Kit | null = kit(first);
  let moving: Kit | null = null;
  const running = { force: "", look: drawOf("", "", "") }; // the whole source of both

  type Side = { state: WebGLBuffer; reads: WebGLVertexArrayObject; writes: WebGLTransformFeedback };
  // Nothing else draws on this canvas, so these stay as they are.
  gl.clearColor(0, 0, 0, 0);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

  const watch = gl.createQuery();
  let asked = false;
  const homes = gl.createBuffer();
  const starts = gl.createBuffer(); // the state every dot was in when the shape last changed
  let sides: Side[] = [];
  let room = 0;
  let count = 0;
  let now = 0;
  let radius = 1;
  let radiusBefore = 1;
  let shown = 0;
  let tints = new Uint32Array(0);
  let shifted: [number, number] = [0, 0];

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
    gl.bindBuffer(gl.ARRAY_BUFFER, next[0]!.state);
    gl.bufferSubData(gl.ARRAY_BUFFER, room * STATE_BYTES, fresh);
    if (old) {
      gl.bindBuffer(gl.COPY_READ_BUFFER, old.state);
      gl.copyBufferSubData(gl.COPY_READ_BUFFER, gl.ARRAY_BUFFER, 0, 0, room * STATE_BYTES);
      gl.bindBuffer(gl.COPY_READ_BUFFER, null);
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, starts);
    gl.bufferData(gl.ARRAY_BUFFER, size * STATE_BYTES, gl.DYNAMIC_COPY);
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
    gl.bindBuffer(gl.COPY_READ_BUFFER, sides[now]!.state);
    gl.bindBuffer(gl.COPY_WRITE_BUFFER, starts);
    gl.copyBufferSubData(gl.COPY_READ_BUFFER, gl.COPY_WRITE_BUFFER, 0, 0, room * STATE_BYTES);
    gl.bindBuffer(gl.COPY_READ_BUFFER, null);
    gl.bindBuffer(gl.COPY_WRITE_BUFFER, null);
    shifted = [0, 0];
  };

  return {
    /** Swaps in a new force, look and travel, or says what is wrong with one of them and keeps the old ones. */
    code(force: string, look: string, travel: string, declarations: string): Problem | null {
      const sources = { force: before(declarations, travel) + force + after(travel), look: drawOf(declarations, look, travel) };
      const move = sources.force === running.force ? moving! : build(sources.force, NOTHING, "df_next");
      if (typeof move === "string") return problemOf(move, force, travel, "force");
      const draw = sources.look === running.look ? drawing! : build(sources.look, DISC);
      if (typeof draw === "string") {
        if (move !== moving) gl.deleteProgram(move as WebGLProgram);
        return problemOf(draw, look, travel, "look");
      }
      if (move !== moving) {
        if (moving) gl.deleteProgram(moving.program);
        moving = kit(move as WebGLProgram);
      }
      if (draw !== drawing) {
        gl.deleteProgram(drawing!.program);
        drawing = kit(draw as WebGLProgram);
      }
      Object.assign(running, sources);
      return null;
    },
    /**
     * Gives every dot its home. When `still` they are put there at once.
     * New dots split off from those of `before`, or come from all over the canvas when there are none.
     */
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
      mark();
    },
    /** What the last `ask` has found: whether any dot was still moving. Undefined until the card has answered. */
    answer(): boolean | undefined {
      if (!asked || !gl.getQueryParameter(watch, gl.QUERY_RESULT_AVAILABLE)) return undefined;
      asked = false;
      return !!gl.getQueryParameter(watch, gl.QUERY_RESULT);
    },
    /** Moves the dots by one step, and besides that by `shift`, in pixels. `ask` also looks whether any of them still moves. */
    move(width: number, height: number, pointer: readonly [number, number], time: number, since: number, dt: number, uniforms: Uniforms, trip: Trip, shift: readonly [number, number] = [0, 0], ask = false) {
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
    /** `fade` goes from 0, the colours and the size before the last change, to 1, the new ones. */
    draw(width: number, height: number, ratio: number, fade: number, time: number, since: number, uniforms: Uniforms, trip: Trip) {
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.clear(gl.COLOR_BUFFER_BIT);
      if (!count || !drawing) return;
      const { program, at, give } = drawing;
      gl.useProgram(program);
      gl.uniform2f(at("resolution"), width, height);
      shown = radiusBefore + (radius - radiusBefore) * fade;
      gl.uniform1f(at("df_radius"), shown);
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
    },
    /** Frees everything but the context, so the same canvas can be used again. */
    free() {
      drop(sides);
      sides = [];
      count = room = 0;
      gl.deleteQuery(watch);
      gl.deleteBuffer(homes);
      gl.deleteBuffer(starts);
      if (drawing) gl.deleteProgram(drawing.program);
      if (moving) gl.deleteProgram(moving.program);
      drawing = moving = null;
      gl.clear(gl.COLOR_BUFFER_BIT);
    },
  };
}
