# Working on dotswarm

To use the library in another project, read [llms.txt](./llms.txt). This file is for changing the library itself.

## Commands

- `npm run build`: compiles `src` to `dist`. The demo and the tests use `dist`.
- `npm test`: builds, then runs everything in headless Chromium (about 30 seconds). Needs `npx playwright install chromium` once.
- `npm run demo`: builds and serves http://localhost:4173/demo/.

## Where things are

- `src/index.ts`: `createDots()`, the settings, the frame loop, the pointer, size, visibility, and a lost graphics card.
- `src/gpu.ts`: all WebGL. The shaders, the two state buffers, transform feedback, and drawing.
- `src/shape.ts`: from a text or drawing to a home for every dot. Pure 2D canvas, no WebGL. `inOrder()` decides which dot goes where when the shape changes.
- `src/forces.ts`: the ready-made forces.
- `src/travels.ts`: the ready-made ways from one shape to the next.
- `src/defaults.ts`: the default settings, shared by `index.ts` and `react.ts`.
- `demo/scenes.js`: the scenes of the demo page. `.github/workflows/demo.yml` puts the page online after every push to `main`.
- `.github/workflows/packages.yml`: puts every GitHub release on GitHub Packages as `@brogrammersimpletons/dotswarm`. npm gets its version by hand, with `npm publish`, before the release is made.
- `src/crowd.ts` and `src/painter.ts`: the entry `dotswarm/crowd`, dots moved by JavaScript. They share nothing with the files above.
- `src/react.ts`: the `<Dots>` component, exported as `dotswarm/react`. The only file that may import React.

## How a frame works

Each dot has a state (`x, y, vx, vy` as floats) and a home (`x, y` as floats, then its colour in four bytes). `move()` runs a vertex shader with the visitor's force over the state buffer and writes the result into a second one, and the two swap. While a travel is on (`Trip`), the shader first asks it where a dot should be, and only a dot that is home gets the force. `draw()` draws the newer one as points. When the shape or the look changes, `catchLooks()` keeps the colour and size every dot was last drawn with, and `draw()` goes from there to the new ones. Dots that are left over stay until the change is over (`trim()`). Dots are never read back to JavaScript.

## Keep it this way

- No runtime dependencies (React is an optional peer), and nothing at import time that needs a browser.
- `createDots()` returns null when WebGL 2 is missing. It throws only for a wrong uniform.
- A force that doesn't compile never replaces one that works, and its line number is counted in the user's code (`#line` in `gpu.ts`; a travel is source 1, the force and the look are source 0).
- NaN and runaway dots go home. Shader changes must keep that check.
- `destroy()` frees every WebGL object and listener but keeps the context, so the canvas can be used again (React Strict Mode does that).
- A buffer that transform feedback writes to may not be bound anywhere else at that time.
- When no dot moves, nothing runs: every 0.25 s `move()` also asks the graphics card (an occlusion query) whether a dot is still moving, and the loop stops when none is. Whatever can move a dot has to call `stir()` in `index.ts`.
- `src/crowd.ts` has to stay exact: a site relies on its numbers. A change for speed gives the same ones.
- Reduced motion means one still picture: no loop, no force.
- A change to the API also goes into `README.md`, `llms.txt`, and the types' comments. The tests compile every `glsl` block in both guides.
- Every fix gets a test that fails without it.
