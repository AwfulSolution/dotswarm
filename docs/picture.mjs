// Makes the moving picture in the README: npm run build && node docs/picture.mjs
// Needs img2webp, which comes with libwebp. The clock is stepped by hand, so that every frame is 1/25 of a second after the last.
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { serve } from "../demo/serve.mjs";

const folder = mkdtempSync(join(tmpdir(), "dotswarm-"));
const files = [];
const server = await serve(0);
const browser = await chromium.launch({ channel: "chromium" });
const page = await browser.newPage({ viewport: { width: 1000, height: 500 } });
page.on("pageerror", (error) => console.log("ERR", error.message));
await page.exposeFunction("save", (data) => {
  files.push(join(folder, `${files.length}.jpg`));
  writeFileSync(files.at(-1), Buffer.from(data, "base64"));
});
await page.addInitScript(() => {
  let waiting = [], id = 0, clock = 1000, manual = false;
  const real = requestAnimationFrame.bind(window);
  const cancel = cancelAnimationFrame.bind(window);
  window.requestAnimationFrame = (f) => {
    if (!manual) return real(f);
    waiting.push([++id + 1e6, f]);
    return id + 1e6;
  };
  window.cancelAnimationFrame = (i) => {
    waiting = waiting.filter((one) => one[0] !== i);
    cancel(i);
  };
  window.byHand = () => {
    manual = true;
    clock = performance.now();
  };
  window.step = () => {
    clock += 20;
    const now = waiting;
    waiting = [];
    for (const [, f] of now) f(clock);
  };
});
await page.goto(`http://localhost:${server.address().port}/tests/page.html`);
await page.waitForFunction("window.ready");
await page.evaluate(async () => {
  c.remove();
  const W = 1000, H = 500;
  const canvas = document.body.appendChild(document.createElement("canvas"));
  canvas.style.cssText = `width:${W}px;height:${H}px`;

  // 0 is the word. The others are places in space, worked out from where a dot stands on a plain sheet.
  const force = `mat2 turn(float a) { return mat2(cos(a), sin(a), -sin(a), cos(a)); }

vec2 force(vec2 pos, vec2 vel, vec2 home, vec2 pointer, float seed, float time) {
  vec2 at = home / resolution;
  float far = fract(seed * 977.0);
  vec3 p = vec3(0.0);
  if (scene == 1.0) { // a ring
    vec2 a = at * 6.2832 + vec2(time * 0.35, time * 0.5);
    p = vec3(cos(a.x), sin(a.x), 0.0) * (1.0 + 0.42 * cos(a.y));
    p.z = 0.42 * sin(a.y);
    p.yz *= turn(1.0 + 0.35 * sin(time * 0.6));
    p.xy *= turn(-0.35);
    p *= 0.92;
  } else if (scene == 2.0) { // two strands, and the steps between them
    float x = at.x * 2.0 - 1.0, a = x * 7.0 + time * 1.6;
    float side = far < 0.5 ? 0.0 : 3.1416, tube = at.y * 6.2832;
    p = vec3(x * 2.3, cos(a + side) * 0.62, sin(a + side) * 0.62);
    p += vec3(0.0, cos(tube), sin(tube)) * 0.11;
    if (seed > 0.72) {
      a = (floor(x * 13.0) + 0.5) / 13.0 * 7.0 + time * 1.6;
      p = vec3((floor(x * 13.0) + 0.5) / 13.0 * 2.3 + (far - 0.5) * 0.05, vec2(cos(a), sin(a)) * 0.6 * (at.y * 2.0 - 1.0));
    }
    p.xy *= turn(0.2);
  } else if (scene == 3.0) { // a galaxy
    float r = 0.06 + 1.5 * pow(at.x, 0.8);
    float a = floor(seed * 2.0) * 3.1416 + (at.y - 0.5) * (0.7 + 0.5 * at.x) * (0.5 + far) - log(r) * 2.3 + time * (1.5 - 0.5 * at.x);
    p = vec3(cos(a) * r, sin(a) * r, (far - 0.5) * 0.3 * exp(-r * 2.5));
    p.yz *= turn(1.08);
    p.xy *= turn(0.24);
  }
  if (scene == 0.0) home.y += sin(home.x * 0.012 - time * 2.0) * 4.0;
  else home = resolution * 0.5 + p.xy * resolution.y * 0.92 / (2.9 - p.z);

  // every dot has its own pace, so they travel as a swarm
  float pace = mix(26.0, 90.0, fract(seed * 61.0));
  vec2 pull = (home - pos) * pace - vel * sqrt(pace) * 1.15;

  // the pointer stirs them
  vec2 away = pos - pointer;
  float near = exp(-dot(away, away) / 5000.0);
  return pull + (vec2(-away.y, away.x) * 150.0 + away * 60.0) * near;
}`;
  const light = (q, from, to, colors) => {
    const g = q.createLinearGradient(from, 0, to, 0);
    colors.forEach((color, i) => g.addColorStop(i / (colors.length - 1), color));
    return g;
  };
  const write = (text, size) => (q, w, h) => {
    q.font = `800 ${size}px Menlo`;
    q.textAlign = "center";
    q.textBaseline = "middle";
    const half = q.measureText(text).width / 2;
    q.fillStyle = light(q, w / 2 - half, w / 2 + half, ["#ecfccb", "#a3e635", "#22d3ee"]);
    q.fillText(text, w / 2, h / 2);
  };
  const sheet = (...colors) => (q, w, h) => {
    q.fillStyle = light(q, 0, w, colors);
    q.fillRect(0, 0, w, h);
  };
  const word = { shape: write("dotswarm", 178), uniforms: { scene: 0 }, dotSize: 1.25 };
  const dots = createDots(canvas, { ...word, count: 6000 });
  const problem = dots.set({ force });
  if (problem) throw new Error(`Line ${problem.line}: ${problem.message}`);
  await wait(1500);
  byHand();
  for (let i = 0; i < 150; i++) {
    step();
    if (i % 10 === 0) await wait(0);
  }

  const plan = [
    [2.5, { shape: sheet("#a3e635", "#ecfccb", "#a3e635", "#22d3ee", "#a3e635"), uniforms: { scene: 1 }, dotSize: 0.62 }],
    [4.8, { shape: write("</>", 270), uniforms: { scene: 0 }, dotSize: 1.25 }],
    [6.5, { shape: sheet("#ecfccb", "#a3e635", "#22d3ee"), uniforms: { scene: 2 }, dotSize: 0.8 }],
    [8.7, { shape: sheet("#fefce8", "#d9f99d", "#a3e635", "#22d3ee", "#0e7490"), uniforms: { scene: 3 }, dotSize: 0.72 }],
    [10.9, word],
  ];
  const out = Object.assign(document.createElement("canvas"), { width: 840, height: 420 }); // as wide as GitHub shows it
  const o = out.getContext("2d");
  o.scale(out.width / W, out.height / H);
  o.imageSmoothingQuality = "high";
  const ease = (x) => x * x * (3 - 2 * x);
  // The wave in the word takes 3.14 seconds. After four of them the last frame leads to the first.
  for (let i = 0; i < 314; i++) {
    const t = i / 25;
    if (plan[0]?.[0] <= t) dots.set(plan.shift()[1]);
    let pointer;
    if (t > 0.2 && t < 2.2) {
      const a = ease((t - 0.2) / 2);
      pointer = [-30 + a * (W + 60), H * 0.56 - Math.sin(a * Math.PI * 2) * H * 0.12];
      dots.point(...pointer);
    } else dots.point();
    step();
    step();
    o.fillStyle = "#101113";
    o.fillRect(0, 0, W, H);
    o.drawImage(canvas, 0, 0, W, H);
    if (pointer) {
      o.save();
      o.translate(...pointer);
      o.scale(2, 2);
      o.beginPath();
      for (const [x, y] of [[0, 0], [0, 17], [4, 13.2], [6.8, 19.5], [9.6, 18.3], [6.9, 12.2], [12.2, 12.2]]) o.lineTo(x, y);
      o.closePath();
      o.fillStyle = "#fff";
      o.strokeStyle = "#101113";
      o.lineWidth = 1.4;
      o.fill();
      o.stroke();
      o.restore();
    }
    await save(out.toDataURL("image/jpeg", 0.95).split(",")[1]);
    if (i % 25 === 0) await wait(0);
  }
});
await browser.close();
server.close();
const target = process.argv[2] ?? fileURLToPath(new URL("dotswarm.webp", import.meta.url));
execFileSync("img2webp", ["-loop", "0", "-lossy", "-q", process.argv[3] ?? "25", "-m", "3", "-d", "40", ...files, "-o", target], { stdio: "ignore" });
rmSync(folder, { recursive: true });
