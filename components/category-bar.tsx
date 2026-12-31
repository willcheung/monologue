import rough from "roughjs";
import { chartHachure, chartSketch } from "@/lib/chart-sketch";

export function CategoryBar({ count, maximum, seed }: { count: number; maximum: number; seed: number }) {
  const width = 360;
  const length = (width - 6) * count / maximum;
  const sketch = rough.generator();
  const paths = sketch.toPaths(sketch.rectangle(3, 4, length, 14, {
    ...chartSketch,
    ...chartHachure,
    fill: "#486b51",
    hachureGap: 5,
    maxRandomnessOffset: Math.min(chartSketch.maxRandomnessOffset, length / 2),
    preserveVertices: true,
    seed,
  }));

  return <svg className="category-bar" aria-hidden="true" viewBox={`0 0 ${width} 22`} preserveAspectRatio="none">
    {paths.map((path, index) => (
      <path key={index} d={path.d} stroke={path.stroke} strokeWidth={path.strokeWidth} vectorEffect={index === 0 ? undefined : "non-scaling-stroke"} fill={path.fill ?? "none"} />
    ))}
  </svg>;
}
