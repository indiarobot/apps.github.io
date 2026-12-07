import { useEffect, useRef, useState } from 'preact/hooks';

export interface Series { x: Float32Array; y: Float32Array }

/** A single line over x, drawn at real pixel size. Draws itself in once on first show. */
export function LineChart({ data, color, invert = false, fmtY, fmtX, domainY }: {
  data: Series; color: string; invert?: boolean; fmtY: (v: number) => string; fmtX: (v: number) => string; domainY: [number, number];
}) {
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  useEffect(() => {
    const el = box.current!;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const { w, h } = size;
  const m = { l: 44, r: 8, t: 8, b: 22 };
  let path = '', area = '', ticksY: number[] = [], ticksX: number[] = [];
  if (w > 0) {
    const iw = w - m.l - m.r, ih = h - m.t - m.b;
    let xMax = 0;
    for (const v of data.x) if (v > xMax) xMax = v;
    const [lo, hi] = domainY;
    const sx = (v: number) => m.l + (xMax ? (v / xMax) * iw : 0);
    const sy = (v: number) => { const f = (Math.min(hi, Math.max(lo, v)) - lo) / (hi - lo || 1); return m.t + (invert ? f : 1 - f) * ih; };
    let pen = false, px = 0, py = 0, first = '';
    for (let i = 0; i < data.x.length; i++) {
      const x = data.x[i], y = data.y[i];
      if (Number.isNaN(x) || Number.isNaN(y)) { pen = false; continue; }
      const X = sx(x), Y = sy(y);
      if (!first) first = X.toFixed(1);
      path += `${pen ? 'L' : 'M'}${X.toFixed(1)},${Y.toFixed(1)}`;
      pen = true; px = X; py = Y;
    }
    if (first) area = `${path}L${px.toFixed(1)},${m.t + ih}L${first},${m.t + ih}Z`;
    const n = h < 160 ? 2 : 3;
    ticksY = Array.from({ length: n + 1 }, (_, i) => lo + ((hi - lo) * i) / n);
    const nx = w < 420 ? 3 : 5;
    ticksX = Array.from({ length: nx + 1 }, (_, i) => (xMax * i) / nx);
    return (
      <div class="plot" ref={box}>
        <svg role="img" aria-label="Chart">
          {ticksY.map((v) => <g><line class="grid" x1={m.l} x2={w - m.r} y1={sy(v)} y2={sy(v)} /><text x={m.l - 8} y={sy(v) + 4} text-anchor="end">{fmtY(v)}</text></g>)}
          {ticksX.map((v, i) => <text x={sx(v)} y={h - 4} text-anchor={i === 0 ? 'start' : i === ticksX.length - 1 ? 'end' : 'middle'}>{fmtX(v)}</text>)}
          <path class="area" d={area} fill={color} />
          <path class="line draw" d={path} stroke={color} pathLength={1} />
        </svg>
      </div>
    );
  }
  return <div class="plot" ref={box} />;
}
