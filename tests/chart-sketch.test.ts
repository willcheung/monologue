import rough from "roughjs";
import { describe, expect, it } from "vitest";
import { ACTIVITY_BANDS } from "@/lib/activity";
import { activitySketchOptions } from "@/lib/activity-sketch";
import { AGENT_COLORS, agentColor } from "@/lib/agent-colors";
import { agentSwatchOptions, ledgerBarOptions } from "@/lib/chart-sketch";

const sketch = rough.generator();
const hatchCount = (bar: ReturnType<typeof sketch.rectangle>) => bar.sets[0].ops.filter(op => op.op === "move").length;

describe("chart drawing", () => {
  it("draws a colored hatch and one outline for a weekly segment", () => {
    const color = agentColor(1);
    const bar = sketch.rectangle(0, 0, 24, 60, ledgerBarOptions(color, 100, 60));
    expect(bar.sets.map(set => set.type)).toEqual(["fillSketch", "path"]);
    expect(bar.sets[1].ops.filter(op => op.op === "bcurveTo")).toHaveLength(4);
    expect(sketch.toPaths(bar)[0]).toMatchObject({ stroke: color, fill: "none" });
  });

  it("draws multiple colored hatches in short segments and in both legend sizes", () => {
    AGENT_COLORS.forEach((color, index) => {
      const shortBar = sketch.rectangle(13, 180, 24, 4, ledgerBarOptions(color, 100 + index, 4));
      expect(shortBar.sets[0].type).toBe("fillSketch");
      expect(hatchCount(shortBar)).toBeGreaterThanOrEqual(5);
      for (const size of [14, 16]) {
        const swatch = sketch.rectangle(1, 1, size, size, agentSwatchOptions(color, 900 + index));
        expect(hatchCount(swatch)).toBeGreaterThanOrEqual(4);
        expect(sketch.toPaths(swatch)[0].stroke).toBe(color);
      }
    });
  });

  it("keeps a thin segment colored with vertices inside its exact height", () => {
    const height = .5;
    const bar = sketch.rectangle(0, 5, 24, height, ledgerBarOptions("#75917c", 100, height));
    expect(bar.options.strokeWidth).toBeLessThan(height);
    expect(bar.sets.map(set => set.type)).toEqual(["fillPath", "path"]);
    expect(new Set(bar.sets[0].ops.map(op => op.data[1]))).toEqual(new Set([5, 5.5]));
  });

  it("uses progressively denser, heavier hatching in matrix cells and swatches", () => {
    for (const size of [16, 34, 36]) {
      const [zero, ...positiveBands] = ACTIVITY_BANDS.map(({ min }) =>
        sketch.rectangle(5, 5, size, size, activitySketchOptions(min, 800)));
      expect(zero.sets[0].type).toBe("fillPath");
      expect(positiveBands.map(band => band.sets[0].type)).toEqual(Array(4).fill("fillSketch"));
      positiveBands.slice(1).forEach((band, index) => {
        const previous = positiveBands[index];
        expect(hatchCount(band)).toBeGreaterThanOrEqual(hatchCount(previous));
        expect(band.options.fillWeight).toBeGreaterThan(previous.options.fillWeight);
      });
    }
  });
});
