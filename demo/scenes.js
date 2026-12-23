// Ready scenes for the demo: a drawing, a number of dots, and the force that moves them.
const head = `vec2 force(vec2 pos, vec2 vel, vec2 home, vec2 pointer, float seed, float time) {`;

/** Text in three colours, as large as fits. */
const write = (word, font, colors) => (c, w, h) => {
  c.font = `800 100px ${font}`;
  const size = Math.min(((w * 0.88) / c.measureText(word).width) * 100, h * 0.5);
  c.font = `800 ${size}px ${font}`;
  c.textAlign = "center";
  c.textBaseline = "middle";
  const half = c.measureText(word).width / 2;
  const light = c.createLinearGradient(w / 2 - half, 0, w / 2 + half, 0);
  colors.forEach((color, i) => light.addColorStop(i / (colors.length - 1), color));
  c.fillStyle = light;
  c.fillText(word, w / 2, h / 2);
};

const planet = (c, w, h) => {
  const r = Math.min(h * 0.31, w * 0.22);
  c.translate(w / 2, h / 2);
  c.rotate(-0.32);
  const rings = (from, to) => {
    for (const [size, width, color] of [[1.5, 0.13, "#a3e635"], [1.74, 0.1, "#ffffff"], [1.95, 0.06, "#7dd3fc"]]) {
      c.strokeStyle = color;
      c.lineWidth = r * width;
      c.beginPath();
      c.ellipse(0, 0, r * size, r * size * 0.27, 0, from, to);
      c.stroke();
    }
  };
  rings(Math.PI, Math.PI * 2);
  c.save();
  c.beginPath();
  c.arc(0, 0, r, 0, Math.PI * 2);
  c.clip();
  ["#ffd166", "#ff9f5a", "#ffc27a", "#ff7a59", "#ffb347", "#f9565b", "#ff8a5c", "#d63a6a"].forEach((color, i) => {
    c.fillStyle = color;
    c.fillRect(-r, -r + (i * r) / 4, r * 2, r / 4 + 1);
  });
  const shade = c.createRadialGradient(-r * 0.45, -r * 0.5, r * 0.1, -r * 0.1, -r * 0.1, r * 1.35);
  shade.addColorStop(0, "rgba(255,255,255,.55)");
  shade.addColorStop(0.35, "rgba(255,255,255,0)");
  shade.addColorStop(0.6, "rgba(60,10,70,.15)");
  shade.addColorStop(1, "rgba(40,8,70,.9)");
  c.fillStyle = shade;
  c.fillRect(-r, -r, r * 2, r * 2);
  c.restore();
  rings(0, Math.PI);
};

/** `font` is the font of the words, `small` is true on a phone. */
export const scenes = (font, small) => ({
  Ring: {
    shape: write("dotswarm", font, ["#ecfccb", "#a3e635", "#22d3ee"]),
    count: small ? 6000 : 16_000,
    dotSize: 1.25,
    force: `mat2 rotate(float a) { return mat2(cos(a), sin(a), -sin(a), cos(a)); }

${head}
  // a place on a turning ring
  float a = seed * 6.283 + time * 0.3;
  float b = fract(seed * 977.0) * 6.283 + time;
  vec3 p = vec3(cos(a), sin(a), 0.0) * (1.0 + 0.4 * cos(b));
  p.z = 0.4 * sin(b);
  p.yz *= rotate(1.0 + 0.4 * sin(time * 0.5));
  p.xy *= rotate(time * 0.2);
  float size = min(resolution.x, resolution.y) * 0.8;
  vec2 onRing = p.xy * size / (2.8 - p.z) + resolution * 0.5;

  // four seconds as the word, four as the ring
  home = mix(home, onRing, step(4.0, mod(time, 8.0)));

  // every dot has its own pace, so they travel as a swarm
  float pace = mix(12.0, 60.0, fract(seed * 61.0));
  vec2 pull = (home - pos) * pace - vel * sqrt(pace);

  // the pointer stirs them
  vec2 away = pos - pointer;
  float near = exp(-dot(away, away) / 6000.0);
  vec2 stir = vec2(-away.y, away.x) * 150.0 + away * 60.0;
  return pull + stir * near;
}`,
  },
  Galaxy: {
    shape: planet,
    count: small ? 12_000 : 30_000,
    dotSize: 1,
    force: `float random(float n) { return fract(sin(n) * 43758.5); }

${head}
  // far from the middle: more spread, and slower
  float far = random(seed * 9127.3);
  float r = 12.0 + pow(far, 0.75) * resolution.x * 0.46;
  float arm = floor(seed * 3.0) * 2.0944;
  float spread = (random(seed * 3571.9) - 0.5) * (0.5 + 1.1 * far);
  float a = arm + spread - log(r) * 2.6 + time * (2.6 - far * 0.9);

  // a flat disc, seen from the side
  vec2 disc = vec2(cos(a), sin(a) * 0.42) * r;
  float tilt = -0.22;
  disc *= mat2(cos(tilt), -sin(tilt), sin(tilt), cos(tilt));
  home = resolution * 0.5 + disc;

  vec2 away = pos - pointer;
  float near = exp(-dot(away, away) / 5000.0);
  return (home - pos) * 46.0 - vel * 9.0 + away * near * 160.0;
}`,
  },
  Planet: {
    shape: planet,
    count: small ? 12_000 : 30_000,
    dotSize: 1,
    force: `${head}
  vec2 spring = (home - pos) * (16.0 + 10.0 * seed);
  vec2 drag = -vel * 6.6;
  vec2 away = pos - pointer;
  float near = exp(-dot(away, away) / 2200.0);
  return spring + drag + normalize(away + 0.001) * near * 7000.0;
}`,
  },
  Smoke: {
    shape: write(small ? "200,000" : "1,000,000", font, ["#a3e635", "#ffffff", "#7dd3fc"]),
    count: small ? 200_000 : 1_000_000,
    dotSize: 1,
    force: `${head}
  // the wind comes up every eight seconds, and dies down again
  float clock = mod(time, 8.0);
  float wind = smoothstep(3.0, 4.0, clock) * (1.0 - smoothstep(6.0, 7.0, clock));

  vec2 q = pos * 0.011;
  float t = time * 0.7;
  vec2 flow = vec2(
    sin(q.y * 1.7 + t) + sin(q.y * 3.9 - q.x * 1.3 + t * 1.7) * 0.7 + sin(q.y * 8.3 + q.x * 5.1) * 0.35,
    cos(q.x * 1.5 - t) + cos(q.x * 4.3 + q.y * 1.1 - t * 1.3) * 0.7 + cos(q.x * 9.1 - q.y * 4.7) * 0.35);
  vec2 blow = (flow + vec2(0.5, -0.3)) * (420.0 + 260.0 * seed);
  vec2 spring = (home - pos) * 22.0;
  return spring * (1.0 - wind) - vel * mix(7.5, 2.2, wind) + blow * wind;
}`,
  },
});
