export type PainterOptions = {
  /**
   * `"webgl"`: the graphics card, best for large canvases. `"pixels"`: straight into the picture, best for thousands of
   * dots on a small screen. `"sprites"`: for a few dozen dots. Default `"webgl"`, and `"pixels"` where that is missing.
   */
  renderer?: "webgl" | "pixels" | "sprites";
  /** Called when the canvas has lost its picture (the graphics card was away) and wants to be drawn again. */
  onRestore?: () => void;
};
export type Painter = {
  readonly renderer: "webgl" | "pixels" | "sprites";
  /** Starts a new picture. `ratio` is the number of canvas pixels to a CSS pixel; dots are counted from `left`, `top`. */
  begin(ratio: number, left?: number, top?: number): void;
  /** A dot around x, y: CSS pixels from the canvas's top left (or from `left`, `top`), its diameter, and its colour as 0xRRGGBB. */
  dot(x: number, y: number, size: number, color: number): void;
  end(): void;
  destroy(): void;
};

const bgr = (color: number) => ((color & 0xff) << 16) | (color & 0xff00) | ((color >> 16) & 0xff);

/** Written straight into the pixels: one picture handed over costs a phone far less than thousands of drawings. */
function pixelsOn(c: CanvasRenderingContext2D): Painter {
  let ratio = 1;
  let [originX, originY] = [0, 0];
  let [width, height] = [0, 0];
  let image: ImageData | null = null;
  let pixels = new Int32Array(0); // signed, which engines handle as plain integers
  let old = { left: 0, top: 0, right: 0, bottom: 0 }; // what the last picture covered
  let [nowLeft, nowTop, nowRight, nowBottom] = [0, 0, 0, 0]; // and this one so far
  return {
    renderer: "pixels",
    begin(scale, left = 0, top = 0) {
      ratio = scale;
      [originX, originY] = [left, top];
      ({ width, height } = c.canvas);
      if (!image || image.width !== width || image.height !== height) {
        image = c.createImageData(width, height);
        pixels = new Int32Array(image.data.buffer);
      } else for (let row = old.top; row < old.bottom; row++) pixels.fill(0, row * width + old.left, row * width + old.right);
      [nowLeft, nowTop, nowRight, nowBottom] = [width, height, 0, 0];
    },
    // Runs thousands of times a frame, on phones. Whole numbers are kept whole with `| 0`, which halves its time.
    dot(atX, atY, size, rgb) {
      const x = (originX + atX) * ratio;
      const y = (originY + atY) * ratio;
      const radius = (size / 2) * ratio;
      const reach = radius + 0.5;
      const left = Math.max(0, Math.floor(x - reach)) | 0;
      const right = Math.min(width, Math.ceil(x + reach)) | 0;
      const top = Math.max(0, Math.floor(y - reach)) | 0;
      const bottom = Math.min(height, Math.ceil(y + reach)) | 0;
      if (left >= right || top >= bottom) return;
      if (left < nowLeft) nowLeft = left;
      if (right > nowRight) nowRight = right;
      if (top < nowTop) nowTop = top;
      if (bottom > nowBottom) nowBottom = bottom;
      const color = bgr(rgb);
      const outer = reach * reach;
      const inner = radius > 0.5 ? (radius - 0.5) * (radius - 0.5) : 0;
      const most = radius < 0.5 ? radius * 2 : 1; // dots thinner than a pixel are fainter instead
      const full = (most * 255 + 0.5) | 0;
      const into = pixels;
      for (let row = top; row < bottom; row = (row + 1) | 0) {
        const dy = row + 0.5 - y;
        const tall = dy * dy;
        let at = (row * width + left) | 0;
        for (let column = left; column < right; column = (column + 1) | 0, at = (at + 1) | 0) {
          const dx = column + 0.5 - x;
          const far = dx * dx + tall;
          if (far >= outer) continue;
          let alpha = full;
          if (far > inner) {
            const soft = reach - Math.sqrt(far);
            alpha = ((soft < 1 ? soft : 1) * most * 255 + 0.5) | 0;
          }
          if (alpha > into[at]! >>> 24) into[at] = (alpha << 24) | color;
        }
      }
    },
    end() {
      const left = Math.min(old.left, nowLeft);
      const top = Math.min(old.top, nowTop);
      const right = Math.max(old.right, nowRight);
      const bottom = Math.max(old.bottom, nowBottom);
      if (image && right > left && bottom > top) c.putImageData(image, 0, 0, left, top, right - left, bottom - top);
      if (nowRight > nowLeft) old = { left: nowLeft, top: nowTop, right: nowRight, bottom: nowBottom };
      else old = { left: 0, top: 0, right: 0, bottom: 0 };
    },
    destroy() {
      image = null;
      pixels = new Int32Array(0);
    },
  };
}

/** One small picture of a dot in every colour, stamped wherever a dot is. */
function spritesOn(c: CanvasRenderingContext2D): Painter {
  const sprites = new Map<number, HTMLCanvasElement>();
  const spriteOf = (color: number) => {
    let sprite = sprites.get(color);
    if (!sprite) {
      sprite = document.createElement("canvas");
      sprite.width = sprite.height = 32;
      const own = sprite.getContext("2d")!;
      own.fillStyle = `#${color.toString(16).padStart(6, "0")}`;
      own.arc(16, 16, 15, 0, Math.PI * 2);
      own.fill();
      sprites.set(color, sprite);
    }
    return sprite;
  };
  return {
    renderer: "sprites",
    begin(ratio, left = 0, top = 0) {
      c.setTransform(ratio, 0, 0, ratio, 0, 0);
      c.clearRect(0, 0, c.canvas.width / ratio + 1, c.canvas.height / ratio + 1);
      c.translate(left, top);
    },
    dot(x, y, size, color) {
      const whole = (size * 16) / 15; // the picture has a rim
      c.drawImage(spriteOf(color), x - whole / 2, y - whole / 2, whole, whole);
    },
    end() {},
    destroy: () => sprites.clear(),
  };
}

function pointsOn(canvas: HTMLCanvasElement, gl: WebGLRenderingContext, onRestore?: () => void): Painter {
  let program: WebGLProgram;
  let screen: WebGLUniformLocation | null | undefined; // undefined until the first picture
  /** Asks nothing back: the card can take tens of milliseconds to get ready, and the page needn't wait for it. */
  const setUp = () => {
    program = gl.createProgram();
    screen = undefined;
    const add = (type: number, source: string) => {
      const shader = gl.createShader(type)!;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
    };
    add(gl.VERTEX_SHADER, `
      attribute vec3 dot; attribute vec3 tint; uniform vec2 screen; varying vec3 color; varying float radius; varying float size;
      void main() {
        gl_Position = vec4(dot.x / screen.x * 2.0 - 1.0, 1.0 - dot.y / screen.y * 2.0, 0.0, 1.0);
        radius = dot.z; size = ceil(dot.z * 2.0 + 2.0); gl_PointSize = size; color = tint;
      }`);
    add(gl.FRAGMENT_SHADER, `
      precision highp float; varying vec3 color; varying float radius; varying float size;
      void main() {
        float alpha = clamp(radius + 0.5 - length(gl_PointCoord - 0.5) * size, 0.0, 1.0) * min(1.0, radius * 2.0);
        gl_FragColor = vec4(color * alpha, alpha);
      }`);
    gl.bindAttribLocation(program, 0, "dot");
    gl.bindAttribLocation(program, 1, "tint");
    gl.linkProgram(program);
    gl.useProgram(program);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 16, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 3, gl.UNSIGNED_BYTE, true, 16, 12);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  };
  setUp();
  const lost = (event: Event) => event.preventDefault();
  const back = () => {
    setUp();
    onRestore?.();
  };
  canvas.addEventListener("webglcontextlost", lost);
  canvas.addEventListener("webglcontextrestored", back);
  let places = new Float32Array(4096); // x, y, radius, colour
  let tints = new Int32Array(places.buffer);
  let count = 0;
  let ratio = 1;
  let [originX, originY] = [0, 0];
  return {
    renderer: "webgl",
    begin(scale, left = 0, top = 0) {
      ratio = scale;
      [originX, originY] = [left, top];
      count = 0;
    },
    dot(x, y, size, color) {
      if ((count + 1) * 4 > places.length) {
        const more = new Float32Array(places.length * 2);
        more.set(places);
        places = more;
        tints = new Int32Array(places.buffer);
      }
      const at = count++ * 4;
      places[at] = (originX + x) * ratio;
      places[at + 1] = (originY + y) * ratio;
      places[at + 2] = (size / 2) * ratio;
      tints[at + 3] = bgr(color);
    },
    end() {
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.clear(gl.COLOR_BUFFER_BIT);
      if (!count) return;
      if (screen === undefined) screen = gl.getUniformLocation(program, "screen");
      gl.uniform2f(screen, canvas.width, canvas.height);
      gl.bufferData(gl.ARRAY_BUFFER, places.subarray(0, count * 4), gl.DYNAMIC_DRAW);
      gl.drawArrays(gl.POINTS, 0, count);
    },
    destroy() {
      canvas.removeEventListener("webglcontextlost", lost);
      canvas.removeEventListener("webglcontextrestored", back);
    },
  };
}

/**
 * Draws dots that you move yourself, or a crowd's. You set the canvas's `width` and `height`; draw again after that.
 * Returns null where the canvas can't be drawn on. A canvas keeps the renderer it was first used with.
 */
export function createPainter(canvas: HTMLCanvasElement, { renderer = "webgl", onRestore }: PainterOptions = {}): Painter | null {
  if (renderer === "webgl") {
    const gl = canvas.getContext("webgl", { alpha: true, antialias: false, depth: false, premultipliedAlpha: true });
    if (gl) return pointsOn(canvas, gl, onRestore);
  }
  const c = canvas.getContext("2d");
  return c && (renderer === "sprites" ? spritesOn(c) : pixelsOn(c));
}
