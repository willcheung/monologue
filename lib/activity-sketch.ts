import type { Options } from "roughjs/bin/core";
import { ACTIVITY_BANDS, activityBand } from "./activity";
import { chartSketch } from "./chart-sketch";

// Keep the same intensity bands on the interactive matrix and the static PNG.
export function activitySketchOptions(count: number | null, seed: number): Options {
  if (count === null) {
    return { ...chartSketch, stroke: "#e8e5dd", strokeWidth: .8, strokeLineDash: [3, 3], seed };
  }

  const band = activityBand(count);
  return {
    ...chartSketch,
    fill: ACTIVITY_BANDS[band].color,
    fillStyle: "solid",
    stroke: band === 0 ? "#75736c" : "#4d6553",
    seed,
  };
}
