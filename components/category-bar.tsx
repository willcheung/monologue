import rough from "roughjs";

export function CategoryBar({ count, maximum, seed }: { count: number; maximum: number; seed: number }) {
  const width = 360;
  const length = (width - 6) * count / maximum;
  const sketch = rough.generator();
  const paths = sketch.toPaths(sketch.rectangle(3, 4, length, 14, {
    fill: "var(--sage)", stroke: "var(--sage)", fillStyle: "hachure",
    hachureAngle: -12, hachureGap: 4, fillWeight: 1.5, strokeWidth: 1.25,
    roughness: 1.15, bowing: .9, seed,
  }));

  return <svg className="category-bar" aria-hidden="true" viewBox={`0 0 ${width} 22`} preserveAspectRatio="none">
    {paths.map((path, index) => (
      <path key={index} d={path.d} stroke={path.stroke} strokeWidth={path.strokeWidth} fill={path.fill ?? "none"} />
    ))}
  </svg>;
}
