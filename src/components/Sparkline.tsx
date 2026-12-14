// A tiny trend line: each price becomes one x,y point inside a 100 x 32 box.
export function points(values: number[], width = 100, height = 32) {
  const min = Math.min(...values);
  const span = Math.max(...values) - min;
  return values
    .map((v, i) => {
      const x = (i / (values.length - 1)) * width;
      const y = span ? height - 2 - ((v - min) / span) * (height - 4) : height / 2;
      return `${x.toFixed(2)},${y.toFixed(2)}`;
    })
    .join(" ");
}

export default function Sparkline({ values }: { values?: number[] }) {
  if (!values || values.length < 2) return <span className="text-muted">—</span>;
  const up = values[values.length - 1] >= values[0];
  return (
    <svg viewBox="0 0 100 32" preserveAspectRatio="none" role="img" aria-label={`24 hour trend: ${up ? "up" : "down"}`}
      className={`h-8 w-24 ${up ? "text-up" : "text-down"}`}>
      <polyline points={points(values)} fill="none" stroke="currentColor" strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}
