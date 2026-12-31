import type { Options } from "roughjs/bin/core";

export const chartSketch = {
  stroke: "#2e2c27",
  strokeWidth: 1.35,
  roughness: .9,
  bowing: .6,
  maxRandomnessOffset: 1.7,
  disableMultiStroke: true,
  disableMultiStrokeFill: true,
} satisfies Options;

export const chartHachure = {
  fillStyle: "hachure",
  hachureAngle: -12,
  hachureGap: 4,
  fillWeight: 1.8,
} satisfies Options;

export function ledgerBarOptions(fill: string | undefined, seed: number, height = Infinity) {
  const strokeWidth = Math.min(chartSketch.strokeWidth, height / 2);
  const thin = strokeWidth < chartSketch.strokeWidth;
  return {
    ...chartSketch,
    ...chartHachure,
    fill: fill ?? "#e8e5dd",
    // A very thin segment needs a continuous color mark between the outlines.
    fillStyle: fill && !thin ? "hachure" : "solid",
    hachureGap: height < 8 ? 3 : chartHachure.hachureGap,
    stroke: fill ? chartSketch.stroke : "#75736c",
    strokeWidth,
    maxRandomnessOffset: thin ? 0 : Math.min(chartSketch.maxRandomnessOffset, height / 2),
    preserveVertices: true,
    seed,
  } satisfies Options;
}

export function agentSwatchOptions(color: string, seed: number) {
  return {
    ...ledgerBarOptions(color, seed),
    hachureGap: 3,
    fillWeight: 1.6,
  } satisfies Options;
}
