const signature = `vec2 force(vec2 pos, vec2 vel, vec2 home,
           vec2 pointer, float seed, float time) {`;
const settle = `
  vec2 spring = (home - pos) * 40.0;
  vec2 drag = -vel * 7.0;`;
const near = `
  vec2 away = pos - pointer;
  float near = exp(-dot(away, away) / 5000.0);`;
const push = `
  vec2 push = normalize(away + 0.001) * near * 6000.0;
  return spring + drag + push;
}`;

/** Ready-made forces. Each is plain GLSL text: print one, change it, and pass it back as `force`. */
export const forces = {
  /** Dots rest in the shape and move out of the pointer's way. */
  push: `${signature}${settle}${near}${push}`,
  /** Dots near the pointer circle around it. */
  whirl: `${signature}${settle}${near}
  vec2 around = vec2(-away.y, away.x) * near * 160.0;
  return spring + drag + around;
}`,
  /** The whole shape ripples, and still makes way for the pointer. */
  wave: `${signature}
  home.y += sin(home.x * 0.015 + time * 3.0) * 26.0;${settle}${near}${push}`,
  /** Every three seconds the shape bursts and comes back together. */
  burst: `${signature}${settle}
  float beat = exp(-mod(time, 3.0) * 9.0);
  float angle = seed * 6.2832;
  vec2 burst = vec2(cos(angle), sin(angle)) * beat * 26000.0 * fract(seed * 91.7);
  return spring + drag + burst;
}`,
} as const;
