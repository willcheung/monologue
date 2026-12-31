import type { Options } from "roughjs/bin/core";
import { ACTIVITY_BANDS, activityBand } from "./activity";
import { chartHachure, chartSketch } from "./chart-sketch";

// Keep the same intensity bands on the interactive matrix and the static PNG.
export function activitySketchOptions(count: number | null, seed: number): Options {
  if (count === null) {
    return { ...chartSketch, stroke: "#e8e5dd", strokeWidth: .8, strokeLineDash: [3, 3], seed };
  }

  const band = activityBand(count);
  return {
    ...chartSketch,
    ...chartHachure,
    fill: ACTIVITY_BANDS[band].color,
    fillStyle: band === 0 ? "solid" : "hachure",
    hachureGap: [0, 7, 6, 5, 4][band],
    fillWeight: [0, 1.35, 1.55, 1.85, 2.1][band],
    stroke: band === 0 ? "#75736c" : "#4d6553",
    seed,
  };
}
