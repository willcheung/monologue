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

export function ledgerBarOptions(fill: string | undefined, seed: number): Options {
  return {
    ...chartSketch,
    fill: fill ?? "#e8e5dd",
    fillStyle: "solid",
    stroke: fill ? chartSketch.stroke : "#75736c",
    preserveVertices: true,
    seed,
  };
}
