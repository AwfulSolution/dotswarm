/** How dots get from one shape to the next. */
export type Travel = {
  /**
   * GLSL code of `vec3 travel(vec2 from, vec2 home, float seed, float since)`: where a dot should be `since` seconds
   * after it set out (x and y), and its size (1 is all of it). In the end it has to return `vec3(home, 1.0)`; from then
   * on the force moves the dot. Set `along`, from 0 to 1, to say how much of its new colour and size the dot has by now,
   * and end at 1. Without it they change within 0.6 seconds.
   */
  code: string;
  /** How far from its nearest place a dot may be sent, in widths of the shape (of a square with its area). Default 0: what is on the left stays there. */
  loose?: number;
};

const signature = "vec3 travel(vec2 from, vec2 home, float seed, float since) {";
/** From 0 to 1, beginning after `late` seconds and taking `long`. */
const part = (late: string, long: string) => `smoothstep(0.0, 1.0, (since - ${late}) / ${long})`;

/** Ready-made journeys. Their code is plain GLSL text: print one, change it, and pass it back as `travel`. */
export const travels = {
  /** The shape comes loose, every dot strays at random on a path of its own, and they settle gently in the next one. */
  flight: {
    loose: 0.55,
    code: `// -0.5 to 0.5: looks random, but is the same for the same dot and n
float travelDice(float seed, float n) {
  uint h = floatBitsToUint(seed) + uint(n) * 2654435769u;
  h = (h ^ (h >> 16)) * 2246822507u;
  h = (h ^ (h >> 13)) * 3266489909u;
  return float((h ^ (h >> 16)) >> 8) / 16777216.0 - 0.5;
}
// from one random point to the next, and on
vec2 travelStray(float seed, float t, float n) {
  n += floor(t) * 2.0;
  vec2 a = vec2(travelDice(seed, n), travelDice(seed, n + 1.0));
  vec2 b = vec2(travelDice(seed, n + 2.0), travelDice(seed, n + 3.0));
  return mix(a, b, smoothstep(0.0, 1.0, fract(t)));
}
${signature}
  float late = 0.18 + travelDice(seed, 0.0) * 0.36;
  float t = clamp((since - late) / 1.2, 0.0, 1.0);
  t = t < 0.5 ? 4.0 * t * t * t : 1.0 - pow(2.0 - 2.0 * t, 3.0) * 0.5;
  vec2 way = home - from;
  vec2 bow = vec2(-way.y, way.x) * travelDice(seed, 1.0) * 0.6 * sin(3.14159 * t);

  along = t;
  float free = smoothstep(0.07, 0.6, since) * (1.0 - smoothstep(0.87, 1.73, since));
  vec2 stray = travelStray(seed, since * 2.7 + seed, 10.0) + travelStray(seed, since * 6.7 + seed, 40.0) * 0.37;
  return vec3(mix(from, home, t) + bow + stray * free * min(resolution.x, resolution.y) * 0.09, 1.0);
}`,
  },
  /** A line passes from left to right. Ahead of it is the old shape, behind it the new one. */
  wave: {
    code: `${signature}
  float late = (from.x + home.x) * 0.5 / resolution.x * 0.95;
  float t = along = ${part("late", "0.5")};
  vec2 at = mix(from, home, t);
  at.y -= (44.0 + 16.0 * seed) * min(1.0, resolution.y / 480.0) * sin(3.14159 * t);
  return vec3(at, 1.0);
}`,
  },
  /** The change spreads like a ring on water from where the visitor has just clicked. */
  ring: {
    code: `${signature}
  vec2 away = from - clamp(origin, vec2(0.0), resolution);
  float late = length(away) / max(resolution.x, resolution.y) * 0.9;
  float t = along = ${part("late", "0.5")};
  vec2 kick = normalize(away + 0.001) * min(46.0, resolution.y * 0.09) * sin(3.14159 * t);
  return vec3(mix(from, home, t) + kick, 1.0);
}`,
  },
  /** The shape turns over like a ribbon, and the next one is on its back. */
  flip: {
    code: `${signature}
  float late = (from.y + home.y) * 0.5 / resolution.y * 0.18;
  float t = ${part("late", "0.95")};
  along = step(0.5, t); // nobody sees it from the side
  float angle = 3.14159 * t;
  vec2 middle = resolution * 0.5;
  float x = t > 0.5 ? middle.x - home.x : from.x - middle.x;
  float near = 900.0 / (900.0 + x * sin(angle));
  float y = mix(from.y, home.y, smoothstep(0.42, 0.58, t)) - middle.y;
  return t < 1.0 ? vec3(middle + vec2(x * cos(angle), y) * near, near) : vec3(home, 1.0);
}`,
  },
  /** The shape closes to a line, like an old television, and the next one opens out of it. */
  line: {
    code: `${signature}
  vec2 middle = resolution * 0.5;
  float close = ${part("0.0", "0.42")};
  float slide = ${part("0.36", "0.4")};
  float open = ${part("(0.72 + abs(home.x - middle.x) / resolution.x * 0.3)", "0.5")};
  float x = mix(from.x, home.x, slide);
  along = slide;
  float y = mix(mix(from.y, middle.y, close), home.y, open);
  return vec3(x, y, 1.0);
}`,
  },
  /** The dots form a thread that writes the next shape from left to right. */
  write: {
    code: `${signature}
  float t = along = ${part("(home.x / resolution.x * 0.95 + seed * 0.06)", "0.8")};
  vec2 dip = vec2(mix(from.x, resolution.x * 0.5, 0.75), resolution.y * 0.93);
  vec2 nib = vec2(home.x + 90.0, resolution.y * 0.1);
  vec2 a = mix(from, dip, t), b = mix(dip, nib, t), c = mix(nib, home, t);
  return vec3(mix(mix(a, b, t), mix(b, c, t), t), 1.0);
}`,
  },
  /** No dot flies. Each shrinks where it is, and grows again in the next shape. */
  fade: {
    code: `${signature}
  float late = home.x / resolution.x * 0.25 + fract(seed * 61.0) * 0.25;
  float t = clamp((since - late) / 0.5, 0.0, 1.0);
  along = step(0.5, t);
  return vec3(t < 0.5 ? from : home, smoothstep(0.0, 0.5, abs(t - 0.5)));
}`,
  },
} as const satisfies Record<string, Travel>;
