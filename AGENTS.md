# Working on dotswarm

To use the library in another project, read [llms.txt](./llms.txt). This file is for changing the library itself.

## Commands

- `npm run build`: compiles `src` to `dist`. The demo and the tests use `dist`.
- `npm test`: builds, then runs everything in headless Chromium (about 15 seconds). Needs `npx playwright install chromium` once.
- `npm run demo`: builds and serves http://localhost:4173/demo/.

## Where things are

- `src/index.ts`: `createDots()`, the settings, the frame loop, the pointer, size, visibility, and a lost graphics card.
- `src/gpu.ts`: all WebGL. The shaders, the two state buffers, transform feedback, and drawing.
- `src/shape.ts`: from a text or drawing to a home for every dot. Pure 2D canvas, no WebGL. `inOrder()` decides which dot goes where when the shape changes.
- `src/forces.ts`: the ready-made forces.
- `src/defaults.ts`: the default settings, shared by `index.ts` and `react.ts`.
- `demo/scenes.js`: the scenes of the demo page. `.github/workflows/demo.yml` puts the page online after every push to `main`.
- `src/react.ts`: the `<Dots>` component, exported as `dotswarm/react`. The only file that may import React.

## How a frame works

Each dot has a state (`x, y, vx, vy` as floats) and a home (`x, y` as floats, then its colour and the colour before that, four bytes each). `move()` runs a vertex shader with the visitor's force over the state buffer and writes the result into a second one, and the two swap. `draw()` draws the newer one as points. Dots are never read back to JavaScript.

## Keep it this way

- No runtime dependencies (React is an optional peer), and nothing at import time that needs a browser.
- `createDots()` returns null when WebGL 2 is missing. It throws only for a wrong uniform.
- A force that doesn't compile never replaces one that works, and its line number is counted in the user's code (`#line 1` in `gpu.ts`).
- NaN and runaway dots go home. Shader changes must keep that check.
- `destroy()` frees every WebGL object and listener but keeps the context, so the canvas can be used again (React Strict Mode does that).
- A buffer that transform feedback writes to may not be bound anywhere else at that time.
- Reduced motion means one still picture: no loop, no force.
- A change to the API also goes into `README.md`, `llms.txt`, and the types' comments. The tests compile every `glsl` block in both guides.
- Every fix gets a test that fails without it.
