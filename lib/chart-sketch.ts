import type { Options } from "roughjs/bin/core";

export const chartSketch = {
  stroke: "#34322d",
  strokeWidth: 1.15,
  roughness: .55,
  bowing: .3,
  maxRandomnessOffset: 1,
  disableMultiStroke: true,
  disableMultiStrokeFill: true,
} satisfies Options;

export function ledgerBarOptions(fill: string | undefined, seed: number, height = Infinity) {
  return {
    ...chartSketch,
    fill: fill ?? "#e8e5dd",
    fillStyle: "solid",
    stroke: fill ? chartSketch.stroke : "#75736c",
    strokeWidth: Math.min(chartSketch.strokeWidth, height / 2),
    // Rough.js also jitters solid fill vertices, which can cross in very thin bars.
    maxRandomnessOffset: Math.min(chartSketch.maxRandomnessOffset, height / 2),
    preserveVertices: true,
    seed,
  } satisfies Options;
}
