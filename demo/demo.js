import { createDots, forces } from "../dist/index.js";
import { scenes as makeScenes } from "./scenes.js";

const $ = (id) => document.getElementById(id);
const drawings = {
  // Colours and all: every dot takes the colour of the place it stands for.
  Heart(c, w, h) {
    const s = Math.min(w, h) / 34;
    c.translate(w / 2, h / 2 + s * 2);
    c.scale(s, s);
    c.beginPath();
    c.moveTo(0, 12);
    c.bezierCurveTo(-22, -2, -10, -18, 0, -7);
    c.bezierCurveTo(10, -18, 22, -2, 0, 12);
    c.fillStyle = "#e11d48";
    c.fill();
  },
  Rings(c, w, h) {
    const r = Math.min(w, h) * 0.4;
    c.lineWidth = r * 0.16;
    for (const [i, color] of ["#a3e635", "#ffffff", "#a3e635"].entries()) {
      c.strokeStyle = color;
      c.beginPath();
      c.arc(w / 2, h / 2, r * (1 - i * 0.3), 0, Math.PI * 2);
      c.stroke();
    }
  },
  Bars(c, w, h) {
    const heights = [0.35, 0.6, 0.45, 0.8, 1];
    const wide = Math.min(w * 0.8, h);
    heights.forEach((value, i) => {
      c.fillStyle = i === 4 ? "#ffffff" : "#a3e635";
      c.fillRect(w / 2 - wide / 2 + (i * wide) / 5, h * 0.85 - value * h * 0.7, wide / 6.5, value * h * 0.7);
    });
  },
};

const font = getComputedStyle(document.documentElement).getPropertyValue("--mono");
const scenes = makeScenes(font, window.matchMedia("(max-width: 900px)").matches);
const dots = createDots($("stage"), { shape: $("word").value, font, color: "#a3e635", count: 3000 });

if (!dots) {
  $("stage").hidden = true;
  $("none").hidden = false;
}

const LEAST = 1000;
const MOST = 1_000_000;
const show = (problem) => {
  const code = $("force").value;
  $("lines").replaceChildren(
    ...code.split("\n").map((line, i) => {
      const row = document.createElement(problem?.line === i + 1 ? "mark" : "div");
      row.textContent = line || " ";
      return row;
    }),
  );
  $("result").textContent = problem ? `Line ${problem.line}: ${problem.message}. The last working force keeps running.` : "";
  for (const button of $("forces").children) button.setAttribute("aria-pressed", String(forces[button.textContent] === code));
};
const setForce = (code) => {
  $("force").value = code;
  show(dots?.set({ force: code }));
};

const showCount = (count) => {
  $("count").textContent = count.toLocaleString("en");
};
const pressScene = (name) => {
  for (const button of $("scenes").children) button.setAttribute("aria-pressed", String(button.textContent === name));
};
const setScene = (name) => {
  const scene = scenes[name];
  $("dots").value = Math.log(scene.count / LEAST) / Math.log(MOST / LEAST);
  showCount(scene.count);
  $("force").value = scene.force;
  show(dots?.set(scene));
  pressScene(name);
};
for (const name of Object.keys(scenes)) $("scenes").append(Object.assign(document.createElement("button"), { type: "button", textContent: name, onclick: () => setScene(name) }));
for (const name of Object.keys(forces)) $("forces").append(Object.assign(document.createElement("button"), { type: "button", textContent: name, onclick: () => (setForce(forces[name]), pressScene()) }));
for (const [name, shape] of Object.entries(drawings)) $("shapes").append(Object.assign(document.createElement("button"), { type: "button", textContent: name, onclick: () => (dots?.set({ shape }), pressScene()) }));

let timer;
$("force").oninput = () => {
  show(null);
  clearTimeout(timer);
  timer = setTimeout(() => show(dots?.set({ force: $("force").value })), 200);
};
$("word").oninput = () => {
  dots?.set({ shape: $("word").value });
  pressScene();
};
$("dots").oninput = () => {
  const count = Math.round((LEAST * (MOST / LEAST) ** $("dots").value) / 100) * 100;
  showCount(count);
  dots?.set({ count });
};
let quiet = 0; // for how many looks in a row no frame has been drawn; the first one after a change has none to count yet
setInterval(() => {
  quiet = dots?.stats.fps ? 0 : quiet + 1;
  $("busy").hidden = !!dots && quiet > 2 && !matchMedia("(prefers-reduced-motion: reduce)").matches;
  $("idle").hidden = !$("busy").hidden;
  $("fps").textContent = (dots?.stats.fps ?? 0).toFixed(0);
  $("ms").textContent = (dots?.stats.ms ?? 0).toFixed(2);
}, 500);
setScene("Ring");
