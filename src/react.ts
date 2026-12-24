"use client";

import { createElement, useEffect, useRef, useState, type CanvasHTMLAttributes, type ReactNode } from "react";
import { defaults, known } from "./defaults.js";
import { createDots, type Dots as Handle, type DotsOptions, type DotsSettings } from "./index.js";

export type DotsProps = DotsOptions &
  Omit<CanvasHTMLAttributes<HTMLCanvasElement>, keyof DotsOptions | "children" | "width" | "height"> & {
    /** Shown instead of the canvas where WebGL 2 is missing. */
    fallback?: ReactNode;
    /** Hands over the dots once they are there, for `point()` and `stats`. The component destroys them itself. */
    onReady?: (dots: Handle) => void;
  };

const same = (a: unknown, b: unknown) => a === b || (typeof a === "object" && typeof b === "object" && JSON.stringify(a) === JSON.stringify(b));

/**
 * A canvas full of dots. It fills its parent unless `style` or `className` says otherwise, and every setting can change
 * at any time. Keep a drawing function outside the component or in `useCallback`: a new function counts as a new shape.
 */
export function Dots(props: DotsProps): ReactNode {
  const { shape, count, force, look, travel, uniforms, dotSize, color, font, weight, align, lineHeight, pointerTarget, maxPixelRatio, rest, onProblem, onReady, fallback = null, style, ...others } = props;
  const settings: DotsSettings = { shape, ...defaults, ...known({ count, force, look, travel, uniforms, dotSize, color, font, weight, align, lineHeight }) };
  const canvas = useRef<HTMLCanvasElement>(null);
  const dots = useRef<Handle | null>(null);
  const applied = useRef(settings);
  const latest = useRef({ settings, onProblem, onReady });
  const [missing, setMissing] = useState(false);

  useEffect(() => {
    latest.current = { settings, onProblem, onReady };
    if (!dots.current) return;
    const before = applied.current as Record<string, unknown>;
    const changes = Object.fromEntries(Object.entries(settings).filter(([key, value]) => !same(before[key], value)));
    applied.current = settings;
    if (Object.keys(changes).length) dots.current.set(changes);
  });

  useEffect(() => {
    const now = latest.current;
    const made = createDots(canvas.current!, { ...now.settings, ...known({ pointerTarget, maxPixelRatio, rest }), onProblem: (problem) => latest.current.onProblem?.(problem) });
    if (!made) {
      setMissing(true);
      return;
    }
    dots.current = made;
    applied.current = now.settings;
    now.onReady?.(made);
    return () => {
      dots.current = null;
      made.destroy();
    };
  }, [pointerTarget, maxPixelRatio, rest]);

  if (missing) return fallback;
  return createElement("canvas", {
    role: "img",
    "aria-label": typeof shape === "string" ? shape.replace(/\s+/g, " ") : undefined,
    ...others,
    ref: canvas,
    style: { display: "block", width: "100%", height: "100%", ...style },
  });
}
