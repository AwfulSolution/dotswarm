// Makes the moving picture in the README: npm run build && node docs/picture.mjs
// Needs img2webp, which comes with libwebp. The clock is stepped by hand, so that every frame is 1/25 of a second after the last.
"use strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { serve } from "../demo/serve.mjs";
const folder = mkdtempSync(join(tmpdir(), "dotswarm-"));
const files = [];
const server = await serve(0);
const b = await chromium.launch({ channel: "chromium" });
const p = await b.newPage({ viewport: { width: 800, height: 460 } });
p.on("pageerror", (e) => console.log("ERR", e.message));
await p.exposeFunction("save", (d) => {
  files.push(join(folder, `${files.length}.jpg`));
  writeFileSync(files.at(-1), Buffer.from(d, "base64"));
});
await p.addInitScript(() => {
  const real = requestAnimationFrame.bind(window);
  let q = [], id = 0, clock = 1e3, manual = false;
  window.requestAnimationFrame = (f) => {
    if (!manual) return real(f);
    q.push([++id + 1e6, f]);
    return id + 1e6;
  };
  const c2 = cancelAnimationFrame.bind(window);
  window.cancelAnimationFrame = (i) => {
    q = q.filter((x) => x[0] !== i);
    c2(i);
  };
  window.byHand = () => {
    manual = true;
    clock = performance.now();
  };
  window.step = () => {
    clock += 20;
    const now = q;
    q = [];
    for (const [, f] of now) f(clock);
  };
});
await p.goto(`http://localhost:${server.address().port}/tests/page.html`);
await p.waitForFunction("window.ready");
await p.evaluate(async () => {
  c.remove();
  const W = 800, H = 400, FULL = 446;
  const k = document.body.appendChild(document.createElement("canvas"));
  k.style.cssText = `width:${W}px;height:${H}px`;
  const lime = "#a3e635", ink = "#101113";
  const head = "vec2 force(vec2 pos, vec2 vel, vec2 home, vec2 pointer, float seed, float time) {\n";
  const spring = head + `vec2 away = pos - pointer;
  return (home - pos) * (16.0 + 10.0 * seed) - vel * 6.6 + normalize(away + 0.001) * exp(-dot(away, away) / 2200.0) * 7000.0; }`;
  const galaxy = head + `float far = fract(sin(seed * 9127.3) * 43758.5), r = 12.0 + pow(far, 0.75) * resolution.x * 0.46;
  float a = floor(seed * 3.0) * 2.0944 - log(r) * 2.6 + time * (2.6 - far * 0.9) + (fract(sin(seed * 3571.9) * 24634.6) - 0.5) * (0.5 + 1.1 * far);
  vec2 disc = vec2(cos(a), sin(a) * 0.42) * r; float tilt = -0.22;
  home = resolution * 0.5 + mat2(cos(tilt), sin(tilt), -sin(tilt), cos(tilt)) * disc;
  return (home - pos) * 46.0 - vel * 9.0; }`;
  const smoke = head + `vec2 q = pos * 0.011; float t = time * 0.7;
  vec2 flow = vec2(sin(q.y * 1.7 + t) + sin(q.y * 3.9 - q.x * 1.3 + t * 1.7) * 0.7 + sin(q.y * 8.3 + q.x * 5.1) * 0.35, cos(q.x * 1.5 - t) + cos(q.x * 4.3 + q.y * 1.1 - t * 1.3) * 0.7 + cos(q.x * 9.1 - q.y * 4.7) * 0.35);
  return (home - pos) * 22.0 * (1.0 - wind) - vel * mix(7.5, 2.2, wind) + (flow + vec2(0.5, -0.3)) * wind * (420.0 + 260.0 * seed); }`;
  const planet = (q, w, h) => {
    const r = h * 0.31;
    q.translate(w / 2, h / 2);
    q.rotate(-0.32);
    const ring = (from, to) => {
      for (const [s, wd, col] of [[1.5, 0.13, lime], [1.74, 0.1, "#ffffff"], [1.95, 0.06, "#7dd3fc"]]) {
        q.strokeStyle = col;
        q.lineWidth = r * wd;
        q.beginPath();
        q.ellipse(0, 0, r * s, r * s * 0.27, 0, from, to);
        q.stroke();
      }
    };
    ring(Math.PI, Math.PI * 2);
    q.save();
    q.beginPath();
    q.arc(0, 0, r, 0, 7);
    q.clip();
    ["#ffd166", "#ff9f5a", "#ffc27a", "#ff7a59", "#ffb347", "#f9565b", "#ff8a5c", "#d63a6a"].forEach((col, i) => {
      q.fillStyle = col;
      q.fillRect(-r, -r + i * r / 4, r * 2, r / 4 + 1);
    });
    const g = q.createRadialGradient(-r * 0.45, -r * 0.5, r * 0.1, -r * 0.1, -r * 0.1, r * 1.35);
    g.addColorStop(0, "rgba(255,255,255,.55)");
    g.addColorStop(0.35, "rgba(255,255,255,0)");
    g.addColorStop(0.6, "rgba(60,10,70,.15)");
    g.addColorStop(1, "rgba(40,8,70,.9)");
    q.fillStyle = g;
    q.fillRect(-r, -r, r * 2, r * 2);
    q.restore();
    ring(0, Math.PI);
  };
  const million = (q, w, h) => {
    const g = q.createLinearGradient(w * 0.05, 0, w * 0.95, 0);
    g.addColorStop(0, lime);
    g.addColorStop(0.5, "#ffffff");
    g.addColorStop(1, "#7dd3fc");
    q.fillStyle = g;
    q.font = "800 128px Helvetica Neue, sans-serif";
    q.textAlign = "center";
    q.textBaseline = "middle";
    q.fillText("1,000,000", w / 2, h / 2);
  };
  const word = { shape: "dot\nswarm", count: 1500 };
  const dots = createDots(k, { ...word, color: lime, font: "Menlo", lineHeight: 1, dotSize: 1.05, force: spring, uniforms: { wind: 0 } });
  await wait(2500);
  byHand();
  for (let i = 0; i < 50; i++) step();
  const first = 'dots.set({ shape: "dot\\nswarm", count: 1_500, force: spring })';
  const plan = [
    [0, null, first, 1500],
    [2.6, { force: galaxy, count: 2e4 }, "dots.set({ force: galaxy, count: 20_000 })", 2e4],
    [4.9, { shape: planet, force: spring }, "dots.set({ shape: planet, force: spring })", 2e4],
    [7.1, { shape: million, count: 1e6, force: smoke }, "dots.set({ shape: number, count: 1_000_000, force: smoke })", 1e6],
    [8.9, "blow", "dots.set({ uniforms: { wind: 1 } })", 1e6],
    [10.8, { ...word, force: spring, uniforms: { wind: 0 } }, first, 1500]
  ];
  const out = document.createElement("canvas");
  out.width = W;
  out.height = FULL;
  const o = out.getContext("2d");
  let text = "", amount = 0, blow = 0;
  const ease = (x) => x * x * (3 - 2 * x);
  const end = 12.8;
  for (let i = 0; i < end * 25; i++) {
    const t = i / 25;
    if (plan.length && t >= plan[0][0]) {
      const [, set, line, num] = plan.shift();
      if (set === "blow") blow = 1e-3;
      else if (set) {
        if (set.uniforms) blow = 0;
        dots.set(set);
      }
      text = line;
      amount = num;
    }
    if (blow) {
      blow = Math.min(1, blow + 0.035);
      dots.set({ uniforms: { wind: blow } });
    }
    let m = null;
    if (t > 0.35 && t < 2.3) {
      const a = ease((t - 0.35) / 1.95);
      m = [-20 + a * (W + 40), H * 0.78 - Math.sin(a * Math.PI) * H * 0.3];
      dots.point(...m);
    } else dots.point();
    step();
    step();
    o.fillStyle = ink;
    o.fillRect(0, 0, W, FULL);
    o.drawImage(k, 0, 0, W, H);
    if (m) {
      o.save();
      o.translate(...m);
      o.scale(1.7, 1.7);
      o.beginPath();
      for (const [x, y] of [[0, 0], [0, 17], [4, 13.2], [6.8, 19.5], [9.6, 18.3], [6.9, 12.2], [12.2, 12.2]]) o.lineTo(x, y);
      o.closePath();
      o.fillStyle = "#fff";
      o.strokeStyle = ink;
      o.lineWidth = 1.4;
      o.fill();
      o.stroke();
      o.restore();
    }
    o.font = "500 15px Menlo";
    o.textBaseline = "middle";
    o.textAlign = "left";
    o.fillStyle = "#fff";
    o.fillText(text, 28, H + 18);
    o.textAlign = "right";
    o.fillStyle = lime;
    o.fillText(amount.toLocaleString("en") + " dots", W - 28, H + 18);
    await save(out.toDataURL("image/jpeg", 0.95).split(",")[1]);
    if (i % 25 === 0) await wait(0);
  }
});
await b.close();
server.close();
execFileSync("img2webp", ["-loop", "0", "-lossy", "-q", "55", "-m", "4", "-d", "40", ...files, "-o", fileURLToPath(new URL("dotswarm.webp", import.meta.url))], { stdio: "ignore" });
