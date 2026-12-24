# dotswarm

[![npm version](https://img.shields.io/npm/v/dotswarm?labelColor=10160b&color=a3e635)](https://www.npmjs.com/package/dotswarm)
[![npm downloads](https://img.shields.io/npm/dm/dotswarm?labelColor=10160b&color=a3e635)](https://www.npmjs.com/package/dotswarm)
[![Size, minified and gzipped](https://img.shields.io/bundlejs/size/dotswarm?label=gzipped&labelColor=10160b&color=a3e635)](https://bundlejs.com/?q=dotswarm)
[![Build status](https://img.shields.io/github/actions/workflow/status/BrogrammerSimpletons/dotswarm/ci.yml?branch=main&labelColor=10160b&color=a3e635)](https://github.com/BrogrammerSimpletons/dotswarm/actions/workflows/ci.yml)
[![MIT license](https://img.shields.io/npm/l/dotswarm?labelColor=10160b&color=a3e635)](https://github.com/BrogrammerSimpletons/dotswarm/blob/main/LICENSE)

Particle text, logos, and images for websites. One line puts them on your page, and one function decides how every dot moves. Use a ready-made one, or write your own.

![The word dotswarm, made of dots. A mouse pointer stirs it, then the same dots turn into a ring, a code symbol, a double helix, a galaxy, and back into the word](https://raw.githubusercontent.com/BrogrammerSimpletons/dotswarm/main/docs/dotswarm.webp)

- **[See every feature with its code](https://brogrammers.lol/en/dotswarm)**, and turn your own logo or photo into dots.
- **[Try it in your browser](https://brogrammersimpletons.github.io/dotswarm/)** and change the function while it runs.
- Built for **[brogrammers.lol](https://brogrammers.lol)**, the website of our team, brogrammers_. You can see it running in the [developer section](https://brogrammers.lol/en/lab#open-source).

It is made for headings, logos, and anything else on a page that should catch the eye. Give it a word or a drawing, and it fills the shape with dots that make way for the mouse.

When you want something of your own, write the function. It runs on the graphics card, once per dot in every frame, and returns where to push that dot. That is enough for a small simulation: everything in the picture above is 6,000 dots and one function of about 40 lines. You can read it in [`docs/picture.mjs`](https://github.com/BrogrammerSimpletons/dotswarm/blob/main/docs/picture.mjs).

- WebGL 2, up to millions of dots. JavaScript only sends the pointer and the time.
- Forces are plain GLSL text, so they can be changed while they run. A typo gets you the line and the compiler's message, and the last good force keeps running.
- 9 KB minified and gzipped, 10 KB with the ready-made travels. No dependencies, types included. A React component comes with it.
- Stops working when it is off screen or in a background tab, and shows a still picture to people who asked for less motion.

## Install

```sh
npm install dotswarm
```

With Bun:

```sh
bun add dotswarm
```

Or without installing anything, in a plain HTML page:

```html
<script type="module">
  import { createDots } from "https://cdn.jsdelivr.net/npm/dotswarm@0.7/dist/index.js";
  createDots(document.getElementById("hello"), { shape: "hello" });
</script>
```

## Use

```html
<canvas id="hello" style="width: 100%; height: 320px"></canvas>
```

```js
import { createDots } from "dotswarm";

const dots = createDots(document.getElementById("hello"), { shape: "hello" });
```

The canvas needs a size from CSS. `createDots` returns `null` where WebGL 2 is missing, so you can show something else there.

Everything can be changed later, and the dots fly to their new places:

```js
dots.set({ shape: "goodbye", count: 40_000 });
dots.destroy(); // when you are done
```

## Several lines

Start a new line with `\n`. The text is made as large as fits.

```js
dots.set({ shape: "two\nlines", align: "left", lineHeight: 1.3 });
```

Each line reads in its own direction, so Persian, Arabic, and Hebrew can stand next to English.

## Write a force

```glsl
vec2 force(vec2 pos, vec2 vel, vec2 home, vec2 pointer, float seed, float time) {
  vec2 spring = (home - pos) * 40.0;
  vec2 drag = -vel * 7.0;
  vec2 away = pos - pointer;
  vec2 push = normalize(away + 0.001) * exp(-dot(away, away) / 5000.0) * 6000.0;
  return spring + drag + push;
}
```

| | |
|---|---|
| `pos`, `vel` | where the dot is, and how fast it moves |
| `home` | its place in the shape |
| `pointer` | the mouse or finger, far away when there is none |
| `seed` | 0 to 1, different for every dot |
| `time` | seconds since the start |
| `resolution` | the size of the canvas |

Distances are in CSS pixels, from the top left, with y pointing down. Keep the spring and the drag unless you want the dots to leave.

Pass it as text: `dots.set({ force: code })`. Four come with the library: `forces.push` (the default), `forces.whirl`, `forces.wave`, and `forces.burst`. They are text too, so you can print one and start from there.

### Your own values

```js
dots.set({
  uniforms: { strength: 2, wind: [300, 0] },
  force: `
    vec2 force(vec2 pos, vec2 vel, vec2 home, vec2 pointer, float seed, float time) {
      return (home - pos) * 40.0 * strength - vel * 7.0 + wind * seed;
    }`,
});
dots.set({ uniforms: { strength: 0.5 } }); // cheap: nothing is compiled again
```

They are declared for you. A number becomes a `float`, an array of 2, 3, or 4 numbers a `vec2`, `vec3`, or `vec4`.

## Draw a shape

A shape can also be a function that draws on a normal 2D canvas. Whatever it fills becomes dots, in the colour you drew it. When the shape changes, dots on the left stay on the left and dots at the top stay at the top, so one shape turns into the next. Their colour and size change gradually on the way.

```js
dots.set({
  shape: (c, width, height) => {
    c.fillStyle = "tomato";
    c.arc(width / 2, height / 2, height / 3, 0, Math.PI * 2);
    c.fill();
  },
});
```

### Turn an image into particles

`drawImage` works as well, once the image has loaded. Every dot takes the colour of the spot where it sits:

```js
const picture = new Image();
picture.src = "/logo.png";
await picture.decode();

dots.set({
  count: 20_000,
  shape: (c, width, height) => {
    const scale = Math.min(width / picture.width, height / picture.height);
    const w = picture.width * scale;
    const h = picture.height * scale;
    c.drawImage(picture, (width - w) / 2, (height - h) / 2, w, h);
  },
});
```

See-through parts stay empty, so a logo without a background keeps its outline. Images from another domain need CORS.

### Your own places

When you know exactly where every dot belongs, give the places instead of a drawing. The order is kept: the third dot of one shape becomes the third dot of the next. `size` is the diameter of a dot, everything in CSS pixels, and a colour is red, green, blue, and alpha from 0 to 1.

```js
dots.set({ shape: { places: [{ x: 40, y: 60, color: [1, 0, 0] }, { x: 80, y: 60 }], size: 6 } });
```

## Choose how they travel

When the shape changes, the force pulls the dots over, straight and quick. With `travel` you decide how they get there:

```js
import { createDots, travels } from "dotswarm";

const dots = createDots(canvas, { shape: "hello", travel: travels.flight });
dots.set({ shape: "goodbye" }); // off they go
```

| | |
|---|---|
| `travels.flight` | the shape comes loose, every dot strays at random, and they settle gently in the next one |
| `travels.wave` | a line passes from left to right, with the old shape ahead of it and the new one behind it |
| `travels.ring` | the change spreads from where the visitor has just clicked, like a ring on water |
| `travels.flip` | the shape turns over like a ribbon, and the next one is on its back |
| `travels.line` | the shape closes to a line like an old television, and the next one opens out of it |
| `travels.write` | the dots form a thread that writes the next shape |
| `travels.fade` | no dot flies, each shrinks where it is and grows again in the next shape |

You can write your own as well. The function returns where a dot should be `since` seconds after it set out, and its size, where 1 is all of it. Once it returns `vec3(home, 1.0)`, the force moves the dot again.

```glsl
vec3 travel(vec2 from, vec2 home, float seed, float since) {
  float t = smoothstep(0.0, 1.0, since - seed * 0.5);
  along = t; // how much of its new colour and size it has by now
  return vec3(mix(from, home, t), 1.0);
}
```

When there are more dots than before, the new ones split off from the old ones on the way. When there are fewer, those left over shrink on the way. Without `along`, colours and sizes change within 0.6 seconds, wherever the dot is.

Pass it as text, `dots.set({ travel: code })`, or as `{ code, loose: 0.5 }`. `loose` is how far from its nearest place a dot may be sent, in widths of the shape, so that paths cross. The ready-made ones have the same form, so you can print `travels.wave.code` and start from there.

## Change how dots look

`look` is a second piece of GLSL. It runs for every dot before it is drawn and may change its colour and its size (the diameter in CSS pixels). It knows your `uniforms` too.

```js
dots.set({
  look: `
    void look(inout vec4 color, inout float size, vec2 pos, float seed, float time) {
      if (pos.y > resolution.y * 0.5) color.rgb = vec3(1.0);
      size *= 0.8 + 0.4 * seed;
    }`,
});
```

## Move the dots yourself

The force runs on the graphics card, so JavaScript never knows where a dot is. When you need to know, for a few thousand dots, `dotswarm/crowd` moves them in JavaScript instead. Every dot takes its own bowed path to its next spot and wanders a little on the way. They move the way the dots on the main page of [brogrammers.lol](https://brogrammers.lol) do.

```js
import { createCrowd, createPainter } from "dotswarm/crowd";

const ratio = devicePixelRatio;
canvas.width = canvas.clientWidth * ratio;
canvas.height = canvas.clientHeight * ratio;

const painter = createPainter(canvas); // null where the canvas can't be drawn on
const crowd = createCrowd(400);
const row = (y) => Array.from({ length: 400 }, (_, i) => ({ x: 10 + i, y, size: 4 }));
crowd.put(row(20)); // there at once
crowd.send(row(120), { wander: 6 }); // on their way

let last = performance.now();
let due = 0;
requestAnimationFrame(function frame(now) {
  // 60 steps a second, whatever the display does.
  for (due = Math.min(4, due + (now - last) / (1000 / 60)), last = now; due >= 1; due--) crowd.step();
  painter.begin(ratio);
  crowd.each(due, (i, x, y, size) => painter.dot(x, y, size, 0x101113));
  painter.end();
  requestAnimationFrame(frame);
});
```

The painter works on its own too, for dots you move in any other way. It draws with the graphics card, or with `renderer: "pixels"` straight into the picture, which suits small screens.

## All options

| Option | Default | |
|---|---|---|
| `shape` | required | text, a drawing function, or `{ places, size }` |
| `count` | `9000` | number of dots, up to 4,000,000; not used with `places` |
| `force` | `forces.push` | GLSL code |
| `look` | none | GLSL code for colour and size |
| `travel` | none | one of `travels`, or GLSL code for the way to the next shape |
| `uniforms` | `{}` | your own values for the force, the look, and the travel |
| `dotSize` | `1` | relative to the size that just keeps the dots apart |
| `color`, `font`, `weight` | `"#101113"`, `"sans-serif"`, `700` | for text shapes, as in CSS |
| `align` | `"center"` | `"left"`, `"center"`, or `"right"`, for text with several lines |
| `lineHeight` | `1.15` | distance between lines, relative to the font size |
| `pointerTarget` | the canvas | where the pointer is followed: an element, `window` (or `"window"`), or `null` |
| `maxPixelRatio` | `2` | lower it to save work on sharp screens |
| `rest` | `true` | stop drawing while every dot stands still. Forces and looks that go by the time never rest |
| `onProblem` | | called with `{ line, message, in }` when a force, a look, or a travel doesn't compile |

The last four are only for `createDots`. The rest also work with `dots.set()`, which returns the problem with a new force, look, or travel, or `null`.

`dots.point(x, y)` moves the pointer yourself, and `dots.point()` takes it away. `dots.settle()` puts every dot in its place at once. `dots.shift(x, y)` moves all dots but not the shape, for when the canvas itself has moved. `dots.stats` has `fps` and `ms`, the JavaScript time per frame; both are 0 while the dots rest.

## React

```jsx
import { Dots } from "dotswarm/react";

<div style={{ height: 320 }}>
  <Dots shape={"hello\nworld"} count={4000} fallback={<h2>hello world</h2>} />
</div>
```

[Set up your own text and copy the component](https://brogrammers.lol/en/dotswarm/react), with examples for headings in Next.js, changing words, and your own font.

`<Dots>` takes every option below as a prop, and the dots move when a prop changes. It fills its parent, so give the parent a height, or pass `className` or `style`. It cleans up after itself, and text shapes get their `aria-label` on their own.

- `fallback` is shown where WebGL 2 is missing.
- `onReady={(dots) => …}` hands you the dots, for `point()` and `stats`.
- Keep a drawing function outside your component or in `useCallback`. A new function counts as a new shape.

It needs React 18 or newer, and works in Next.js as it is. Pass only text shapes from a server component; for functions, use it in a file that starts with `"use client"`.

## Good to know

- A canvas says nothing to a screen reader. Give it `role="img"` and an `aria-label`.
- If something lies on top of the canvas, pass `pointerTarget: window`.
- A million dots take about 48 MB of graphics memory. Phones are happier with fewer.
- A force is code that runs on your visitor's graphics card. Don't run one written by a stranger without asking.
- It needs WebGL 2, which current versions of Chrome, Edge, Firefox, and Safari have. The tests run in Chromium.

## For AI assistants

[`llms.txt`](https://github.com/BrogrammerSimpletons/dotswarm/blob/main/llms.txt) has the whole API, the rules, and ready recipes in one file. It also comes with the package, at `node_modules/dotswarm/llms.txt`. Point your assistant to it:

> Read node_modules/dotswarm/llms.txt, then add a heading made of dots to my page.

[`AGENTS.md`](https://github.com/BrogrammerSimpletons/dotswarm/blob/main/AGENTS.md) is for assistants that work on this repository.

## Work on it

```sh
npm install
npm run demo                        # a page where you can change the force
npx playwright install chromium     # once, for the tests
npm test
```

## Where it comes from

We built dotswarm for the website of our team, [brogrammers_](https://brogrammers.lol), and then decided to open source it. It is written by [@AwfulSolution](https://github.com/AwfulSolution).

Its home is [BrogrammerSimpletons/dotswarm](https://github.com/BrogrammerSimpletons/dotswarm). Please open issues and pull requests there.

MIT licence.
