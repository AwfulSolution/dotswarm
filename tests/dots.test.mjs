import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { after, before, describe, test } from "node:test";
import { build } from "esbuild";
import { chromium } from "playwright";
import { serve } from "../demo/serve.mjs";

let browser, server, url;
before(async () => {
  server = await serve(0);
  url = `http://localhost:${server.address().port}`;
  browser = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
});
after(async () => {
  await browser?.close();
  server?.close();
});

/** Runs `inside` in a fresh page and fails on any error the page logs. */
const run = async (inside, options = {}, given = undefined) => {
  const page = await browser.newPage(options);
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => { if (["error", "warning"].includes(message.type()) && !/favicon|404|GPU stall|CONTEXT_LOST/.test(message.text())) errors.push(message.text()); });
  await page.goto(`${url}/tests/page.html`);
  await page.waitForFunction("window.ready");
  const result = await page.evaluate(inside, given);
  await page.close();
  assert.deepEqual(errors, []);
  return result;
};

describe("dotswarm", { concurrency: 3 }, () => {
test("can be imported where there is no browser", async () => {
  const lib = await import("../dist/index.js");
  assert.deepEqual(Object.keys(lib).sort(), ["createDots", "forces", "travels"]);
});

test("every ready-made force compiles", async () => {
  assert.deepEqual(await run(() => { const dots = createDots(c, { shape: "a" }); return Object.values(forces).map((force) => dots.set({ force })); }), [null, null, null, null]);
});

test("text can have several lines", async () => {
  const [top, middle, bottom, left, right] = await run(async () => {
    const dots = createDots(c, { shape: "H\n\nH", count: 4000 });
    await wait(2500);
    const rows = [await look(150, 0, 100, 66), await look(150, 80, 100, 40), await look(150, 134, 100, 66)];
    dots.set({ shape: "HHHH\nI", align: "left" });
    await wait(2500);
    const start = await look(0, 110, 200, 90);
    dots.set({ align: "right" });
    await wait(2500);
    return [...rows, start, await look(200, 110, 200, 90)].map((part) => part.cover);
  });
  assert.ok(top > 0.03 && bottom > 0.03, `${top} ${bottom}`);
  assert.ok(middle < 0.01, `${middle}`);
  assert.ok(left > 0.02 && right > 0.02, `${left} ${right}`);
});

test("dots keep their side when the shape changes", async () => {
  const [moved, grown] = await run(async () => {
    const { homesOf, inOrder } = await import("../dist/shape.js");
    const at = ({ data }, i) => [...new Float32Array(data, i * 12, 2)];
    const wide = homesOf(box(0, 80, 400, 40), 400, 200, 500, 1);
    const tall = homesOf(box(180, 0, 40, 200), 400, 200, 500, 1);
    const more = homesOf(box(180, 0, 40, 200), 400, 200, 900, 1);
    const sorted = (homes) => Array.from({ length: homes.count }, (_, i) => at(homes, i).join()).sort().join(" ");
    const check = (next) => {
      const homes = inOrder(wide, next);
      let wrong = 0;
      for (let i = 0; i < 500; i++) for (let j = 0; j < i; j++) if (at(wide, i)[0] < at(wide, j)[0] - 40 && at(homes, i)[0] > at(homes, j)[0] + 1) wrong++;
      return { wrong, same: sorted(homes) === sorted(next) };
    };
    return [check(tall), check(more)];
  });
  assert.deepEqual(moved, { wrong: 0, same: true });
  assert.deepEqual(grown, { wrong: 0, same: true });
});

test("new dots come out of the shape that is there", async () => {
  const [inside, outside] = await run(async () => {
    const dots = createDots(c, { shape: box(50, 50, 100, 100), count: 500 });
    await wait(1500);
    dots.set({ count: 50000, force: "vec2 force(vec2 pos, vec2 vel, vec2 home, vec2 pointer, float seed, float time) { return vec2(0); }" });
    return [await look(50, 50, 100, 100), await look(200, 0, 200, 200)].map((part) => part.cover);
  });
  assert.ok(inside > 0.3, `${inside}`);
  assert.ok(outside < 0.01, `${outside}`);
});

test("colours change gradually", async () => {
  const [soon, later] = await run(async () => {
    const dots = createDots(c, { shape: box(100, 50, 200, 100, "#f00"), count: 4000 });
    await wait(1500);
    dots.set({ shape: box(100, 50, 200, 100, "#00f") });
    const first = await look(100, 50, 200, 100);
    await wait(1500);
    return [first.color, (await look(100, 50, 200, 100)).color];
  });
  assert.ok(soon[0] > 60, `${soon}`);
  assert.ok(later[0] < 5 && later[2] > 250, `${later}`);
});

/** A page with React and the component, bundled the way an app would do it. */
const react = async (inside, before = () => {}) => {
  const { outputFiles } = await build({ stdin: { contents: `export * from "react"; export { createRoot } from "react-dom/client"; export { flushSync } from "react-dom"; export { Dots } from "./dist/react.js";`, resolveDir: new URL("..", import.meta.url).pathname }, bundle: true, write: false, format: "iife", globalName: "R", logLevel: "error", define: { "process.env.NODE_ENV": '"development"' } });
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => { if (message.type() === "error" && !/favicon|404/.test(message.text())) errors.push(message.text()); });
  await page.addInitScript(before);
  await page.goto(`${url}/tests/page.html`);
  await page.waitForFunction("window.ready");
  await page.addScriptTag({ content: outputFiles[0].text });
  const result = await page.evaluate(inside);
  await page.close();
  assert.deepEqual(errors, []);
  return result;
};

test("the React component draws, follows its props, and cleans up", async () => {
  const result = await react(async () => {
    c.remove();
    const host = document.body.appendChild(document.createElement("div"));
    host.style.cssText = "width:400px;height:200px";
    const root = R.createRoot(host);
    const left = box(0, 0, 200, 200, "#f00"), right = box(200, 0, 200, 200, "#00f");
    const made = [];
    const show = (props) => R.flushSync(() => root.render(R.createElement(R.StrictMode, null, R.createElement(R.Dots, { count: 4000, uniforms: { wind: [0, 0] }, onReady: (dots) => made.push(dots), ...props }))));
    show({ shape: left });
    await wait(2500);
    const canvas = host.querySelector("canvas");
    const first = await look(0, 0, 200, 200, canvas);
    const sets = [];
    const last = made.at(-1), set = last.set;
    last.set = (changes) => { sets.push(Object.keys(changes)); return set(changes); };
    show({ shape: left });
    show({ shape: right });
    await wait(2500);
    const second = await look(200, 0, 200, 200, canvas);
    const problems = [];
    show({ shape: right, force: "oops", onProblem: (problem) => problems.push(problem.line) });
    show({ shape: "two\nlines" });
    const label = canvas.getAttribute("aria-label");
    const kept = host.querySelector("canvas") === canvas;
    root.unmount();
    return { first, second, sets: sets.slice(0, 1), problems, label, kept, left: host.childElementCount };
  });
  assert.ok(result.first.cover > 0.4 && result.first.color[0] > 250, JSON.stringify(result.first));
  assert.ok(result.second.cover > 0.4 && result.second.color[2] > 250, JSON.stringify(result.second));
  assert.deepEqual(result.sets, [["shape"]]);
  assert.equal(result.problems.length, 1);
  assert.equal(result.label, "two lines");
  assert.equal(result.kept, true);
  assert.equal(result.left, 0);
});

test("the React component shows the fallback without WebGL 2", async () => {
  const text = await react(async () => {
    const host = document.body.appendChild(document.createElement("div"));
    R.createRoot(host).render(R.createElement(R.Dots, { shape: "hi", fallback: R.createElement("h1", null, "hi") }));
    await wait(300);
    return host.innerHTML;
  }, () => { HTMLCanvasElement.prototype.getContext = () => null; });
  assert.equal(text, "<h1>hi</h1>");
});

test("the React component renders on a server", async () => {
  const [{ createElement }, { renderToString }, { Dots }] = await Promise.all([import("react"), import("react-dom/server"), import("../dist/react.js")]);
  assert.match(renderToString(createElement(Dots, { shape: "a\nb", className: "big", pointerTarget: "window" })), /^<canvas role="img" aria-label="a b" class="big"/);
});

test("every force and look in the guides compiles", async () => {
  for (const file of ["README.md", "llms.txt"]) {
    const text = await readFile(new URL(`../${file}`, import.meta.url), "utf8");
    const code = [...text.matchAll(/```glsl\n([\s\S]*?)```/g)].map((match) => match[1]);
    assert.ok(code.length, file);
    code.push(...[...text.matchAll(/look: `\n([\s\S]*?)`/g)].map((match) => match[1]));
    const page = await browser.newPage();
    await page.goto(`${url}/tests/page.html`);
    await page.waitForFunction("window.ready");
    const problems = await page.evaluate((code) => { const dots = createDots(c, { shape: "a", uniforms: { strength: 1, wind: [0, 0] } }); return code.map((code) => dots.set(code.includes("void look(") ? { look: code } : code.includes("vec3 travel(") ? { travel: code } : { force: code })); }, code);
    assert.deepEqual(problems, code.map(() => null), file);
    await page.close();
  }
});

test("dots gather in the drawing and take its colours", async () => {
  const [left, right, empty] = await run(async () => {
    createDots(c, { shape: (context) => { box(20, 40, 120, 120, "#f00")(context); box(260, 40, 120, 120, "#00f")(context); }, count: 4000 });
    await wait(2500);
    return [await look(20, 40, 120, 120), await look(260, 40, 120, 120), await look(150, 0, 100, 200)];
  });
  assert.ok(left.cover > 0.3 && right.cover > 0.3, `${left.cover} ${right.cover}`);
  assert.ok(left.color[0] > 240 && left.color[2] < 15 && right.color[2] > 240 && right.color[0] < 15);
  assert.ok(empty.cover < 0.005, String(empty.cover));
});

test("a new text moves the dots there", async () => {
  const [before, blank, back] = await run(async () => {
    const dots = createDots(c, { shape: "hello", color: "#080" });
    await wait(2000);
    const before = await look(0, 0, 400, 200);
    dots.set({ shape: "" });
    await wait(1200);
    const blank = await look(0, 0, 400, 200);
    dots.set({ shape: "سلام" });
    await wait(2000);
    return [before, blank, await look(0, 0, 400, 200)];
  });
  assert.ok(before.cover > 0.03 && before.color[1] > 120);
  assert.equal(blank.cover, 0);
  assert.ok(back.cover > 0.03);
});

test("a broken force is reported by line and the last good one keeps running", async () => {
  const { problem, told, cover, first } = await run(async () => {
    const told = [];
    const dots = createDots(c, { shape: box(100, 50, 200, 100), onProblem: (problem) => told.push(problem.line) });
    const problem = dots.set({ force: forces.push.replace("return spring", "retrn spring") });
    await wait(2000);
    const { cover } = await look(100, 50, 200, 100);
    dots.destroy();
    const first = [];
    createDots(c, { shape: box(100, 50, 200, 100), force: "nonsense", onProblem: (problem) => first.push(problem.line) });
    await wait(2000);
    return { problem, told, cover, first: [first, (await look(100, 50, 200, 100)).cover > 0.3] };
  });
  assert.equal(problem.line, 8);
  assert.match(problem.message, /retrn/);
  assert.deepEqual(told, [8]);
  assert.ok(cover > 0.3);
  assert.deepEqual(first, [[1], true]);
});

test("dots a force has lost come home", async () => {
  const cover = await run(async () => {
    const head = "vec2 force(vec2 pos, vec2 vel, vec2 home, vec2 pointer, float seed, float time) {";
    const dots = createDots(c, { shape: box(100, 50, 200, 100) });
    dots.set({ force: `${head} return vec2(0.0 / (time * 0.0)); }` });
    await wait(300);
    dots.set({ force: forces.push });
    await wait(1500);
    return (await look(100, 50, 200, 100)).cover;
  });
  assert.ok(cover > 0.3);
});

test("dots make way for the pointer and return", async () => {
  const [calm, pushed, moved, after] = await run(async () => {
    const dots = createDots(c, { shape: box(100, 50, 200, 100) });
    await wait(2000);
    const calm = (await look(180, 80, 40, 40)).cover;
    c.dispatchEvent(new PointerEvent("pointermove", { clientX: 200, clientY: 100, pointerType: "mouse" }));
    await wait(1000);
    const pushed = (await look(180, 80, 40, 40)).cover;
    c.dispatchEvent(new PointerEvent("pointerleave"));
    dots.point(120, 100);
    await wait(1200);
    const moved = (await look(110, 80, 20, 40)).cover;
    dots.point();
    await wait(1500);
    return [calm, pushed, moved, (await look(180, 80, 40, 40)).cover];
  });
  assert.ok(calm > 0.3 && pushed < 0.05 && moved < 0.05 && after > 0.3, [calm, pushed, moved, after].join());
});

test("uniforms reach the force, and set() adds to them", async () => {
  const result = await run(async () => {
    const force = `vec2 force(vec2 pos, vec2 vel, vec2 home, vec2 pointer, float seed, float time) {
      return (home + shift * amount - pos) * 40.0 - vel * 9.0;
    }`;
    const dots = createDots(c, { shape: box(20, 50, 100, 100), force, uniforms: { shift: [1, 0], amount: 0 } });
    await wait(1800);
    const before = (await look(260, 50, 100, 100)).cover;
    const problem = dots.set({ uniforms: { amount: 240 } });
    await wait(1800);
    const names = ["df_x", "a b"].map((name) => { try { dots.set({ uniforms: { [name]: 1 } }); return "fine"; } catch (error) { return error.name; } });
    return [before, problem, (await look(260, 50, 100, 100)).cover > 0.3, names];
  });
  assert.deepEqual(result, [0, null, true, ["TypeError", "TypeError"]]);
});

test("people who asked for less motion see the finished shape, standing still", async () => {
  const page = await browser.newPage({ reducedMotion: "reduce", viewport: { width: 400, height: 200 } });
  await page.goto(`${url}/tests/page.html`);
  await page.waitForFunction("window.ready");
  // A picture that is drawn once can't be read back from the canvas, so this looks at the screen.
  const screen = async () => {
    const shot = (await page.screenshot()).toString("base64");
    const dark = await page.evaluate(async (shot) => {
      const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${shot}`)).blob());
      const context = new OffscreenCanvas(400, 200).getContext("2d");
      context.drawImage(image, 0, 0);
      const part = (x, y, w, h) => { const { data } = context.getImageData(x, y, w, h); let sum = 0; for (let i = 0; i < data.length; i += 4) sum += 1 - data[i] / 255; return sum / (w * h); };
      return [part(100, 50, 200, 100), part(0, 0, 80, 40)];
    }, shot);
    return { shot, dark };
  };
  await page.evaluate(() => { window.dots = createDots(c, { shape: box(100, 50, 200, 100), force: forces.burst }); return wait(200); });
  const first = await screen();
  await page.evaluate(() => wait(400));
  const later = await screen();
  await page.evaluate(() => { dots.set({ shape: box(0, 0, 80, 40), count: 12000 }); return wait(200); });
  const next = await screen();
  assert.ok(first.dark[0] > 0.3 && first.dark[1] === 0, first.dark.join());
  assert.equal(later.shot, first.shot);
  assert.ok(next.dark[0] === 0 && next.dark[1] > 0.3, next.dark.join());
  assert.deepEqual(await page.evaluate(() => ({ ...dots.stats })), { fps: 0, ms: 0 });
  await page.close();
});

test("destroy stops everything, and the canvas can be used again", async () => {
  const [gone, again] = await run(async () => {
    for (let i = 0; i < 3; i++) createDots(c, { shape: "a" }).destroy();
    await wait(200);
    const gone = (await look(0, 0, 400, 200)).cover;
    createDots(c, { shape: box(100, 50, 200, 100) });
    await wait(2000);
    return [gone, (await look(100, 50, 200, 100)).cover];
  });
  assert.equal(gone, 0);
  assert.ok(again > 0.3);
});

test("a canvas without a size from CSS keeps its size", async () => {
  const size = await run(async () => {
    const canvas = document.body.appendChild(document.createElement("canvas"));
    canvas.style.cssText = "width:auto;height:auto";
    createDots(canvas, { shape: "a" });
    await wait(500);
    return [canvas.clientWidth, canvas.clientHeight, canvas.width];
  }, { deviceScaleFactor: 2 });
  assert.deepEqual(size, [300, 150, 600]);
});

test("comes back after the browser took the graphics card away", async (t) => {
  const [cover, problems, restored, seen] = await run(async () => {
    const problems = [];
    createDots(c, { shape: box(100, 50, 200, 100), onProblem: (problem) => problems.push(problem.message) });
    await wait(300);
    const lose = c.getContext("webgl2").getExtension("WEBGL_lose_context");
    lose.loseContext();
    await wait(200);
    const start = performance.now();
    let restored = null;
    c.addEventListener("webglcontextrestored", () => { restored = Math.round(performance.now() - start); });
    lose.restoreContext();
    // A slow computer needs longer. The second loss has to follow within 10 seconds of the first.
    let cover = 0;
    for (const end = performance.now() + 8000; cover <= 0.3 && performance.now() < end; await wait(100)) ({ cover } = await look(100, 50, 200, 100));
    const seen = Math.round(performance.now() - start);
    lose.loseContext();
    await wait(200);
    return [cover, problems.length, restored, seen];
  });
  t.diagnostic(`context back after ${restored} ms, dots after ${seen} ms`);
  assert.ok(cover > 0.3, String(cover));
  assert.equal(problems, 1);
});

test("dots can be given their places, one by one", async () => {
  const [left, right, hidden, swapped] = await run(async () => {
    const red = [1, 0, 0], blue = [0, 0, 1];
    const at = (x, color) => ({ x, y: 100, color });
    const dots = createDots(c, { shape: { places: [at(50, red), at(350, blue), at(200, [0, 0, 0, 0])], size: 40 } });
    dots.settle();
    await wait(200); // until the loop runs, a picture is gone before it can be read
    const first = [await look(30, 80, 40, 40), await look(330, 80, 40, 40), await look(180, 80, 40, 40)];
    // The first dot stays the first dot, so they cross.
    dots.set({ shape: { places: [at(350, red), at(50, blue), at(200, red)], size: 40 } });
    await wait(2500);
    return [...first, await look(330, 80, 40, 40)];
  });
  assert.ok(left.cover > 0.6 && right.cover > 0.6, `${left.cover} ${right.cover}`);
  assert.deepEqual([left.color, right.color, swapped.color], [[255, 0, 0], [0, 0, 255], [255, 0, 0]]);
  assert.equal(hidden.cover, 0);
});

test("a look changes colour and size, and its mistakes are reported by line", async () => {
  const [left, right, problem, after] = await run(async () => {
    const dots = createDots(c, {
      shape: box(0, 0, 400, 200),
      uniforms: { edge: 200 },
      look: `void look(inout vec4 color, inout float size, vec2 pos, float seed, float time) {
        if (pos.x < edge) color = vec4(1.0, 0.0, 0.0, 1.0);
        else size = 0.0;
      }`,
    });
    dots.settle();
    await wait(200);
    const sides = [await look(20, 20, 160, 160), await look(220, 20, 160, 160)];
    const problem = dots.set({ look: "\nvoid look(inout vec4 color, inout float size, vec2 pos, float seed, float time) { oops; }" });
    return [...sides, problem, await look(20, 20, 160, 160)];
  });
  assert.deepEqual(left.color, [255, 0, 0]);
  assert.equal(right.cover, 0);
  assert.equal(problem.in, "look");
  assert.equal(problem.line, 2);
  assert.deepEqual(after.color, [255, 0, 0]);
});

test("a force knows where a dot came from, how long ago, and its colour", async () => {
  const [half, end, others] = await run(async () => {
    const at = (x, green) => ({ places: [{ x, y: 100, color: [0, green, 0] }], size: 40 });
    const dots = createDots(c, {
      shape: at(50, 1),
      uniforms: { most: 0.5 },
      force: `vec2 force(vec2 pos, vec2 vel, vec2 home, vec2 pointer, float seed, float time) {
        vec2 goal = mix(from, home, min(most, since * 4.0) * tint.g);
        return (goal - pos) * 400.0 - vel * 40.0;
      }`,
    });
    dots.settle();
    dots.set({ shape: at(350, 1) });
    await wait(1200);
    const half = (await look(180, 80, 40, 40)).cover;
    dots.set({ uniforms: { most: 1 } });
    await wait(900);
    const end = (await look(330, 80, 40, 40)).cover;
    dots.set({ shape: at(50, 0) });
    await wait(900);
    return [half, end, (await look(330, 80, 40, 40)).cover];
  });
  assert.ok(half > 0.6 && end > 0.6 && others > 0.6, `${half} ${end} ${others}`);
});

test("shift moves the dots but not their shape, also in the middle of a journey", async () => {
  const [moved, back, still] = await run(async () => {
    const dots = createDots(c, { shape: { places: [{ x: 100, y: 100 }], size: 40 }, uniforms: { pull: 0 }, force: `vec2 force(vec2 pos, vec2 vel, vec2 home, vec2 pointer, float seed, float time) { return (mix(from, home, pull) - pos) * 400.0 - vel * 40.0; }` });
    dots.settle();
    dots.shift(200, 0);
    await wait(500);
    const moved = (await look(280, 80, 40, 40)).cover;
    dots.set({ uniforms: { pull: 1 } });
    await wait(900);
    return [moved, (await look(80, 80, 40, 40)).cover, (await look(280, 80, 40, 40)).cover];
  });
  assert.ok(moved > 0.6 && back > 0.6 && still === 0, `${moved} ${back} ${still}`);
});

test("changes show without motion too", async () => {
  const page = await browser.newPage({ reducedMotion: "reduce", viewport: { width: 400, height: 200 } });
  await page.goto(`${url}/tests/page.html`);
  await page.waitForFunction("window.ready");
  const shot = async (run) => {
    await page.evaluate(run);
    return (await page.screenshot()).toString("base64");
  };
  const plain = await shot(() => { window.dots = createDots(c, { shape: box(100, 50, 200, 100), uniforms: { size: 1 }, look: `void look(inout vec4 color, inout float width, vec2 pos, float seed, float time) { width *= size; }` }); return wait(200); });
  const none = await shot(() => { dots.set({ uniforms: { size: 0 } }); return wait(200); });
  const again = await shot(() => { dots.set({ uniforms: { size: 1 } }); return wait(200); });
  assert.notEqual(none, plain);
  assert.equal(again, plain);
  await page.close();
});

test("a crowd wanders to its spots and stands exactly on them", async () => {
  const { createCrowd } = await import("../dist/crowd.js");
  const spots = (x) => Array.from({ length: 50 }, (_, i) => ({ x: x + i, y: i * 2, size: i % 2 ? 4 : 0 }));
  const read = (crowd) => { const out = []; crowd.each(1, (i, x, y, size) => out.push({ x, y, size })); return out; };
  const crowd = createCrowd(50);
  crowd.put(spots(0));
  assert.deepEqual(read(crowd), spots(0));
  crowd.send(spots(300), { wander: 5 });
  assert.ok(crowd.progress === 0 && !crowd.settled);
  for (let i = 0; i < 45; i++) crowd.step();
  const half = read(crowd);
  assert.ok(half.some(({ x }, i) => x - i > 20 && x - i < 280), "on their way");
  assert.ok(half.some(({ x, y }, i) => Math.abs(y - i * 2) > 1), "off the straight line");
  // Another journey in the middle of this one starts from where the dots are.
  crowd.send(spots(600));
  read(crowd).forEach((dot, i) => assert.ok(Math.hypot(dot.x - half[i].x, dot.y - half[i].y) < 0.01));
  let steps = 0;
  while (crowd.moving && steps < 400) { crowd.step(); steps++; }
  assert.ok(steps >= 120 && steps < 200, `${steps}`);
  read(crowd).forEach((dot, i) => assert.ok(Math.hypot(dot.x - 600 - i, dot.y - i * 2) < 0.2 && dot.size === (i % 2 ? 4 : 0)));
  assert.equal(crowd.step(), false);
  assert.throws(() => crowd.send(spots(0).slice(1)), /50 dots/);
});

test("dots put down in the middle of a change wander as widely as they are told", async () => {
  const { createCrowd } = await import("../dist/crowd.js");
  const far = (wide) => {
    const crowd = createCrowd(300);
    const spots = Array.from({ length: 300 }, () => ({ x: 0, y: 0, size: 1 }));
    crowd.put(spots);
    crowd.send(spots, { wander: 1 });
    crowd.step();
    crowd.put(spots, wide);
    for (let i = 0; i < 30; i++) crowd.step();
    let sum = 0;
    crowd.each(1, (i, x, y) => { sum += Math.hypot(x, y); });
    return sum / 300;
  };
  const [narrow, wide] = [far(undefined), far(10)];
  assert.ok(wide > narrow * 5, `${narrow} ${wide}`);
});

test("every painter draws a dot of the right size, place and colour", async () => {
  for (const renderer of ["webgl", "pixels", "sprites"]) {
    const [on, off, name] = await run(async (renderer) => {
      const { createPainter } = await import("../dist/crowd.js");
      c.width = 400; c.height = 200;
      const painter = createPainter(c, { renderer });
      const draw = () => { painter.begin(1, 100, 10); painter.dot(200, 50, 40, 0xff8000); painter.end(); };
      const read = () => { const copy = Object.assign(document.createElement("canvas"), { width: 400, height: 200 }).getContext("2d"); draw(); copy.drawImage(c, 0, 0); return copy; };
      const sum = (x, y, w, h) => { const { data } = read().getImageData(x, y, w, h); let a = 0; for (let i = 3; i < data.length; i += 4) a += data[i] / 255; return [a, [...read().getImageData(300, 60, 1, 1).data]]; };
      return [sum(270, 30, 60, 60), sum(0, 0, 270, 200), painter.renderer];
    }, {}, renderer);
    assert.equal(name, renderer);
    assert.ok(Math.abs(on[0] / (Math.PI * 400) - 1) < 0.03, `${renderer} ${on[0]}`);
    assert.deepEqual(on[1], [255, 128, 0, 255], renderer);
    assert.equal(off[0], 0, renderer);
  }
});

test("a painter asks for a new picture when the graphics card comes back, and can draw it", async () => {
  const lit = await run(async () => {
    const { createPainter } = await import("../dist/crowd.js");
    c.width = 400; c.height = 200;
    const lose = () => c.getContext("webgl").getExtension("WEBGL_lose_context");
    const draw = () => { painter.begin(1); painter.dot(200, 100, 40, 0xff8000); painter.end(); const p = new Uint8Array(4); const gl = c.getContext("webgl"); gl.readPixels(200, 100, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, p); return [...p]; };
    let back;
    const restored = new Promise((done) => { back = done; });
    const painter = createPainter(c, { onRestore: () => back(draw()) });
    const before = draw();
    const card = lose();
    card.loseContext();
    await wait(50);
    draw(); // nothing to draw on, and no error
    card.restoreContext();
    return [before, await restored];
  });
  assert.deepEqual(lit, [[255, 128, 0, 255], [255, 128, 0, 255]]);
});

test("the loop stops when every dot stands still, and goes on when something changes", async () => {
  // Each change gets a canvas of its own, all at the same time: every one has to fall asleep, wake up, and fall asleep again.
  const seen = await run(async () => {
    const drawn = new Map(); // how often each canvas was drawn on
    const proto = WebGL2RenderingContext.prototype;
    const real = proto.drawArrays;
    proto.drawArrays = function (...a) { drawn.set(this.canvas, (drawn.get(this.canvas) ?? 0) + 1); return real.apply(this, a); };
    const asleep = async (canvas) => { const before = drawn.get(canvas); await wait(150); return drawn.get(canvas) === before; };
    const sleeps = async (canvas) => { for (let i = 0; i < 80; i++) if (await asleep(canvas)) return true; return false; };
    const force = `vec2 force(vec2 pos, vec2 vel, vec2 home, vec2 pointer, float seed, float time) {
      // time is only named here, and in the line above
      vec2 away = pos - pointer;
      return (home + vec2(by, 0.0) - pos) * 200.0 - vel * 28.0 + away * exp(-dot(away, away) / 5000.0) * 60.0;
    }`;
    const changes = {
      point: (dots) => dots.point(200, 100),
      mouse: (dots, canvas) => { const box = canvas.getBoundingClientRect(); canvas.dispatchEvent(new PointerEvent("pointermove", { clientX: box.x + 150, clientY: box.y + 90 })); },
      uniform: (dots) => dots.set({ uniforms: { by: 30 } }),
      shift: (dots) => dots.shift(20, 0),
      shape: (dots) => dots.set({ shape: box(0, 0, 50, 50) }),
      size: (dots, canvas) => { canvas.style.width = "300px"; },
      settle: (dots) => { dots.point(200, 100); dots.settle(); },
    };
    const out = Object.fromEntries(await Promise.all(Object.entries(changes).map(async ([name, change]) => {
      const canvas = document.createElement("canvas");
      canvas.style.cssText = "width: 200px; height: 100px";
      document.body.prepend(canvas);
      const dots = lib.createDots(canvas, { shape: box(50, 25, 100, 50), count: 200, uniforms: { by: 0 }, force });
      const first = await sleeps(canvas);
      const { fps } = dots.stats;
      change(dots, canvas);
      const again = !(await asleep(canvas));
      return [name, [first, fps, again, await sleeps(canvas)]];
    })));
    const dots = lib.createDots(c, { shape: box(100, 50, 200, 100), count: 200, look: "void look(inout vec4 color, inout float size, vec2 pos, float seed, float t) { size *= 1.0 + 0.2 * sin(t); }" });
    await wait(1500);
    out.byTime = !(await asleep(c));
    dots.destroy();
    return out;
  });
  const fine = [true, 0, true, true];
  assert.deepEqual(seen, { point: fine, mouse: fine, uniform: fine, shift: fine, shape: fine, size: fine, settle: fine, byTime: true });
});

test("a crowd at rest says there is something new to draw only until it has been read", async () => {
  const { createCrowd } = await import("../dist/crowd.js");
  const crowd = createCrowd(2);
  const read = () => { const out = []; crowd.each(1, (i, x, y, size) => out.push([x, y, size])); return out; };
  crowd.put([1, 2, 3, 4, 5, 6]);
  while (crowd.moving) crowd.step();
  read();
  assert.deepEqual([crowd.step(), crowd.moving], [false, false]);
  crowd.put([7, 8, 9, 4, 5, 6]);
  assert.deepEqual([crowd.step(), crowd.step()], [true, true]);
  assert.deepEqual(read(), [[7, 8, 9], [4, 5, 6]]);
  assert.equal(crowd.step(), false);
  crowd.put([1, 1, 1, 2, 2, 2]);
  read(); // drawn at once, so the next step has nothing to add
  assert.equal(crowd.step(), false);
  crowd.shift(10, 0);
  assert.equal(crowd.step(), true);
  assert.deepEqual(read(), [[11, 1, 1], [12, 2, 2]]);
});

test("a crowd takes its spots as a flat list too", async () => {
  const { createCrowd } = await import("../dist/crowd.js");
  const read = (crowd) => { const out = []; crowd.each(1, (i, x, y, size) => out.push([x, y, size])); return out; };
  const [one, two] = [createCrowd(2), createCrowd(2)];
  one.put([{ x: 1, y: 2, size: 3 }, { x: 4, y: 5, size: 6 }]);
  two.put(Float64Array.of(1, 2, 3, 4, 5, 6));
  assert.deepEqual(read(one), read(two));
  assert.throws(() => two.send([1, 2, 3]), /2 dots/);
});

test("the demo page works", async () => {
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(`${url}/demo/`);
  await page.click("text=whirl");
  await page.fill("#force", (await page.inputValue("#force")).replace("return", "retrn"));
  await page.waitForFunction(() => /^Line \d+: .*retrn/.test(document.getElementById("result").textContent));
  await page.click("text=Heart");
  for (const name of ["Galaxy", "Planet", "Ring"]) {
    await page.click(`#scenes >> text=${name}`);
    assert.equal(await page.textContent("#result"), "", name);
  }
  // Smoke is a million dots, too many here without a graphics card. Its force has to compile all the same.
  const problem = await page.evaluate(async () => {
    const { createDots } = await import("../dist/index.js");
    const { scenes } = await import("./scenes.js");
    const canvas = document.body.appendChild(document.createElement("canvas"));
    return createDots(canvas, { shape: "a" }).set({ force: scenes("monospace", true).Smoke.force });
  });
  assert.equal(problem, null);
  assert.deepEqual(errors, []);
  await page.close();
});
});

// On its own: without a graphics card this one keeps the whole computer busy.
/** For the travels: `run`, on a page whose clock only moves when told to, so every look is at an exact moment. */
const timed = (inside, given, options) => run(`(async (given) => {
  const waiting = new Map();
  let last = 0, clock = performance.now();
  const real = requestAnimationFrame.bind(window);
  window.requestAnimationFrame = (callback) => { waiting.set(++last, callback); return last; };
  window.cancelAnimationFrame = (id) => waiting.delete(id);
  window.frame = () => new Promise(real);
  window.pass = async (seconds) => {
    await frame(); await frame(); // new shapes wait for fonts
    for (let i = 0; i < 100 && !waiting.size; i++) await frame(); // the loop only starts once the browser says the canvas can be seen
    for (let i = Math.round(seconds * 60); i > 0; i--) { clock += 1000 / 60; const now = [...waiting.values()]; waiting.clear(); for (const callback of now) callback(clock); }
  };
  // The picture is only there until the next real frame, so it is drawn and read in one go.
  window.shot = (x, y, w, h) => {
    dots.set({ uniforms: {} });
    const copy = Object.assign(document.createElement("canvas"), { width: 400, height: 200 }).getContext("2d");
    clock += 0.001; const now = [...waiting.values()]; waiting.clear(); for (const callback of now) callback(clock);
    copy.drawImage(c, 0, 0, 400, 200);
    return copy.getImageData(x, y, w, h);
  };
  window.now = (x, y, w, h) => {
    const { data } = shot(x, y, w, h);
    let sum = 0; for (let i = 3; i < data.length; i += 4) sum += data[i];
    return sum / 255 / (w * h);
  };
  return (${inside})(given);
})(${JSON.stringify(given)})`, options);

test("every travel leaves the old shape and ends exactly in the new one, where the force takes over", async () => {
  const seen = await timed(async () => {
    window.dots = createDots(c, { shape: box(20, 60, 80, 80), count: 1500 });
    const out = {};
    for (const name of Object.keys(travels)) {
      dots.set({ shape: box(20, 60, 80, 80), travel: "" });
      await pass(3);
      const problem = dots.set({ shape: box(300, 60, 80, 80), travel: travels[name] });
      await pass(1 / 60);
      const start = now(20, 60, 80, 80);
      await pass(2);
      const end = [now(300, 60, 80, 80), now(0, 0, 290, 200)];
      dots.point(340, 100);
      await pass(1);
      out[name] = { problem, start, end, pushed: now(330, 90, 20, 20) };
      dots.point();
    }
    return out;
  });
  assert.deepEqual(Object.keys(seen), ["flight", "wave", "ring", "flip", "line", "write", "fade"]);
  for (const [name, { problem, start, end, pushed }] of Object.entries(seen)) {
    assert.equal(problem, null, name);
    assert.ok(start > 0.4, `${name} starts at ${start}`);
    assert.ok(end[0] > 0.45 && end[1] === 0, `${name} ends at ${end}`);
    assert.ok(pushed < 0.05, `${name} leaves ${pushed} under the pointer`);
  }
});

test("a travel of your own says where each dot is and how large, and is cut off after six seconds", async () => {
  const [half, small, gone, home] = await timed(async () => {
    const at = (x) => ({ places: [{ x, y: 100 }], size: 40 });
    window.dots = createDots(c, { shape: at(50), travel: { code: `vec3 travel(vec2 from, vec2 home, float seed, float since) {
      return since < 1.0 ? vec3(mix(from, home, 0.5), 1.0) : since < 2.0 ? vec3(home, 0.5) : vec3(from.x, 20.0, 1.0);
    }` } });
    dots.settle();
    await pass(0.1);
    dots.set({ shape: at(350) });
    await pass(0.5);
    const half = now(180, 80, 40, 40);
    await pass(1);
    const small = now(330, 80, 40, 40);
    await pass(4);
    const gone = now(330, 80, 40, 40);
    await pass(3);
    return [half, small, gone, now(330, 80, 40, 40)];
  });
  assert.ok(half > 0.7, `${half}`);
  assert.ok(small > 0.15 && small < 0.25, `${small}`);
  assert.ok(gone === 0 && home > 0.7, `${gone} ${home}`);
});

test("a mistake in a travel is reported by its own line, and the last good one stays", async () => {
  const [problem, inForce, half] = await timed(async () => {
    const good = "vec3 travel(vec2 from, vec2 home, float seed, float since) { return vec3(mix(from, home, 0.5), 1.0); }";
    const at = (x) => ({ places: [{ x, y: 100 }], size: 40 });
    window.dots = createDots(c, { shape: at(50), travel: good });
    dots.settle();
    const { message, ...problem } = dots.set({ travel: "\n\nvec3 travel(vec2 from, vec2 home, float seed, float since) {\n  return oops;\n}" });
    const inForce = dots.set({ force: "\nvec2 force(vec2 pos, vec2 vel, vec2 home, vec2 pointer, float seed, float time) { return oops; }" });
    dots.set({ shape: at(350) });
    await pass(1);
    return [{ ...problem, named: message.includes("oops") }, [inForce.line, inForce.in], now(180, 80, 40, 40)];
  });
  assert.deepEqual(problem, { line: 4, in: "travel", named: true });
  assert.deepEqual(inForce, [2, "force"]);
  assert.ok(half > 0.7, `${half}`);
});

test("a ring starts where the visitor has just pressed, and in the middle otherwise", async () => {
  const [pressed, middle] = await timed(async () => {
    const seen = [];
    window.dots = createDots(c, { shape: box(0, 80, 400, 40), count: 3000, travel: travels.ring });
    for (const press of [true, false]) {
      dots.set({ shape: box(0, 80, 400, 40), travel: "" });
      await pass(3);
      if (press) document.body.dispatchEvent(new PointerEvent("pointerdown", { clientX: 0, clientY: 100, bubbles: true }));
      else await wait(1100);
      dots.set({ shape: box(0, 160, 400, 40), travel: travels.ring });
      await pass(0.45);
      seen.push([now(0, 85, 60, 30), now(170, 85, 60, 30), now(340, 85, 60, 30)]);
    }
    return seen;
  });
  assert.ok(pressed[0] < 0.15 && pressed[2] > 0.4, `${pressed}`);
  assert.ok(middle[1] < 0.15 && middle[0] > 0.4 && middle[2] > 0.4, `${middle}`);
});

test("a travel can be cut short by the next one without a dot flying off", async () => {
  const left = await timed(async () => {
    window.dots = createDots(c, { shape: box(100, 60, 80, 80), count: 1500, travel: travels.fade });
    await pass(3);
    dots.set({ shape: box(220, 60, 80, 80) });
    await pass(0.5); // half of the dots have jumped over just now
    dots.set({ shape: box(160, 60, 80, 80) });
    await pass(1 / 60);
    return [now(0, 0, 400, 55), now(0, 145, 400, 55), now(0, 60, 95, 80), now(305, 60, 95, 80)];
  });
  assert.deepEqual(left, [0, 0, 0, 0]);
});

test("the loop goes on while a travel keeps every dot waiting, and rests after it", async () => {
  const [moved, asleep] = await run(async () => {
    let drawn = 0;
    const real = WebGL2RenderingContext.prototype.drawArrays;
    WebGL2RenderingContext.prototype.drawArrays = function (...a) { drawn++; return real.apply(this, a); };
    const still = "vec2 force(vec2 pos, vec2 vel, vec2 home, vec2 pointer, float seed, float t) { return (home - pos) * 200.0 - vel * 28.0; }";
    const dots = lib.createDots(c, { shape: box(0, 0, 100, 100), count: 200, force: still, travel: "vec3 travel(vec2 from, vec2 home, float seed, float since) { return vec3(since < 1.6 ? from : home, 1.0); }" });
    await wait(200);
    dots.settle();
    dots.set({ shape: box(300, 0, 100, 100) });
    await wait(1300);
    const before = drawn;
    await wait(200);
    const moved = drawn > before;
    for (let i = 0; i < 40; i++) { const at = drawn; await wait(150); if (drawn === at) return [moved, true]; }
    return [moved, false];
  });
  assert.deepEqual([moved, asleep], [true, true]);
});

test("a canvas of another size is no reason to travel", async () => {
  const away = await timed(async () => {
    window.dots = createDots(c, { shape: box(100, 50, 200, 100), count: 1500, travel: "vec3 travel(vec2 from, vec2 home, float seed, float since) { return since < 3.0 ? vec3(20.0, 20.0, 1.0) : vec3(home, 1.0); }" });
    await pass(4);
    c.style.height = "190px";
    await wait(100);
    await pass(0.5);
    return now(0, 0, 60, 45);
  });
  assert.equal(away, 0);
});

test("a loose travel lets paths cross, and every home still gets its dot", async () => {
  const [tidy, loose] = await run(async () => {
    const { homesOf, inOrder } = await import("../dist/shape.js");
    const at = ({ data }, i) => [...new Float32Array(data, i * 12, 2)];
    const one = homesOf(box(0, 0, 400, 200), 400, 200, 800, 1), two = homesOf(box(0, 0, 400, 200), 400, 200, 800, 1);
    const sorted = (homes) => Array.from({ length: homes.count }, (_, i) => at(homes, i).join()).sort().join(" ");
    return [0, 0.55].map((loose) => {
      const homes = inOrder(one, two, loose);
      let far = 0;
      for (let i = 0; i < 800; i++) far += Math.abs(at(homes, i)[0] - at(one, i)[0]) / 800;
      return { far, same: sorted(homes) === sorted(two) };
    });
  });
  assert.ok(tidy.far < 12 && tidy.same, JSON.stringify(tidy));
  assert.ok(loose.far > 40 && loose.far < 160 && loose.same, JSON.stringify(loose));
});

test("dots that are left over shrink on their way, and nothing jumps", async () => {
  const [before, first, half, end, gone] = await timed(async () => {
    window.dots = createDots(c, { shape: box(100, 50, 200, 100), count: 6000, travel: travels.flight });
    await pass(3);
    const before = now(100, 50, 200, 100);
    dots.set({ shape: box(150, 50, 100, 100), count: 600 });
    await pass(1 / 60);
    const first = now(100, 50, 200, 100);
    await pass(0.8);
    const half = now(0, 0, 400, 200);
    await pass(2);
    return [before, first, half, now(150, 50, 100, 100), now(0, 0, 140, 200)];
  });
  assert.ok(Math.abs(first - before) < before * 0.03, `${before} ${first}`);
  assert.ok(half > 0.05, `${half}`);
  assert.ok(end > 0.5 && gone === 0, `${end} ${gone}`);
});

test("dots that come back do not show where they were long ago", async () => {
  const [ghost, there] = await timed(async () => {
    window.dots = createDots(c, { shape: box(0, 0, 80, 80), count: 4000 });
    await pass(3);
    dots.set({ shape: box(300, 100, 80, 80), count: 500 });
    await pass(3);
    dots.set({ shape: box(300, 20, 80, 80), count: 4000 });
    const ghosts = [];
    for (let i = 0; i < 30; i++) { await pass(1 / 30); ghosts.push(now(0, 0, 200, 200)); }
    await pass(2);
    return [Math.max(...ghosts), now(300, 20, 80, 80)];
  });
  assert.equal(ghost, 0);
  assert.ok(there > 0.5, `${there}`);
});

test("new dots set out from where the old ones are, not from where they belong", async () => {
  const [away, home] = await timed(async () => {
    const force = "vec2 force(vec2 pos, vec2 vel, vec2 home, vec2 pointer, float seed, float time) { return (home + vec2(200.0, 0.0) - pos) * 40.0 - vel * 12.0; }";
    window.dots = createDots(c, { shape: box(20, 50, 100, 100), count: 500, force });
    await pass(4);
    dots.set({ count: 5000 });
    let home = 0;
    for (let i = 0; i < 30; i++) { await pass(1 / 30); home = Math.max(home, now(0, 0, 150, 200)); }
    return [now(220, 50, 100, 100), home];
  });
  assert.ok(away > 0.4 && home === 0, `${away} ${home}`);
});

test("a journey says how far a dot is with its colour, and a new look comes in the same way", async () => {
  const [waiting, there, looked, after] = await timed(async () => {
    const tint = () => { const { data } = shot(180, 80, 40, 40); const sum = [0, 0, 0, 0]; data.forEach((v, i) => (sum[i % 4] += v / (data.length / 4))); return sum.map(Math.round); };
    const travel = "vec3 travel(vec2 from, vec2 home, float seed, float since) { along = step(1.5, since); return vec3(home, 1.0); }";
    window.dots = createDots(c, { shape: box(150, 50, 100, 100, "#f00"), count: 3000, dotSize: 2, travel });
    await pass(4);
    dots.set({ shape: box(150, 50, 100, 100, "#00f") });
    await pass(1.3);
    const waiting = tint();
    await pass(1);
    const there = tint();
    await pass(5);
    dots.set({ look: "void look(inout vec4 color, inout float size, vec2 pos, float seed, float time) { color.rgb = vec3(0.0, 1.0, 0.0); }" });
    await pass(1 / 60);
    const looked = tint();
    await pass(1);
    return [waiting, there, looked, tint()];
  });
  assert.ok(waiting[0] > 240 && waiting[2] < 10, `${waiting}`);
  assert.ok(there[2] > 240 && there[0] < 10, `${there}`);
  assert.ok(looked[2] > 220 && looked[1] < 30, `${looked}`);
  assert.ok(after[1] > 240 && after[2] < 10, `${after}`);
});

test("the count can grow to a million and shrink again", async () => {
  const [big, small] = await run(async () => {
    const dots = createDots(c, { shape: box(100, 50, 200, 100), count: 100 });
    await wait(300);
    dots.set({ count: 1_000_000 });
    await wait(1500);
    dots.set({ count: 1000 });
    await wait(2500);
    return [dots.set({ force: forces.wave }), (await look(100, 50, 200, 100)).cover];
  });
  assert.equal(big, null);
  assert.ok(small > 0.2, String(small));
});
