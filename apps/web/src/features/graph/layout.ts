// Deterministic force layout for the Graph console (no dependency, no randomness: the same result draws the same way).
// Fruchterman-Reingold: every pair repels, every relationship pulls, the temperature cools to zero.
export interface Pt { x: number; y: number }

const SIZE = 900;

/** Positions for `ids`; ids present in `seed` start where they were, so an expanded graph keeps its shape. */
export function forceLayout(
  ids: number[], edges: [number, number][], seed: Map<number, Pt> = new Map(), iterations = 220,
): Map<number, Pt> {
  const n = ids.length;
  const out = new Map<number, Pt>();
  if (n === 0) return out;
  const idx = new Map(ids.map((id, i) => [id, i]));
  const k = Math.sqrt((SIZE * SIZE) / n) * 0.9;
  const xs = new Float64Array(n);
  const ys = new Float64Array(n);
  ids.forEach((id, i) => {
    const s = seed.get(id);
    // Unseeded nodes start on a golden-angle spiral: spread out, and the same every time.
    const a = i * 2.399963;
    const r = 30 * Math.sqrt(i + 1);
    xs[i] = s ? s.x : Math.cos(a) * r;
    ys[i] = s ? s.y : Math.sin(a) * r;
  });
  const links = edges.flatMap(([a, b]) => {
    const i = idx.get(a);
    const j = idx.get(b);
    return i === undefined || j === undefined || i === j ? [] : [[i, j] as const];
  });
  const dx = new Float64Array(n);
  const dy = new Float64Array(n);
  let t = seed.size ? SIZE / 20 : SIZE / 8;
  const cool = t / (iterations + 1);
  for (let it = 0; it < iterations; it++) {
    dx.fill(0);
    dy.fill(0);
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        let ex = xs[i] - xs[j];
        let ey = ys[i] - ys[j];
        let d2 = ex * ex + ey * ey;
        if (d2 < 0.01) { ex = 0.1 * ((i % 3) - 1 || 1); ey = 0.1; d2 = 0.02; }
        const f = (k * k) / d2;
        dx[i] += ex * f; dy[i] += ey * f;
        dx[j] -= ex * f; dy[j] -= ey * f;
      }
    }
    for (const [i, j] of links) {
      const ex = xs[i] - xs[j];
      const ey = ys[i] - ys[j];
      const d = Math.sqrt(ex * ex + ey * ey) || 0.01;
      const f = d / k;
      dx[i] -= ex * f; dy[i] -= ey * f;
      dx[j] += ex * f; dy[j] += ey * f;
    }
    for (let i = 0; i < n; i++) {
      // gravity keeps disconnected pieces on screen
      // Gravity: a node pushed by three others settles about 2k from the centre (3k^2/d = 0.6 d), not off-screen.
      dx[i] -= xs[i] * 0.6; dy[i] -= ys[i] * 0.6;
      const d = Math.sqrt(dx[i] * dx[i] + dy[i] * dy[i]) || 1;
      const step = Math.min(d, t);
      xs[i] += (dx[i] / d) * step;
      ys[i] += (dy[i] / d) * step;
    }
    t = Math.max(t - cool, 0.5);
  }
  ids.forEach((id, i) => out.set(id, { x: xs[i], y: ys[i] }));
  return out;
}

/** The box that holds every point, padded, as an SVG viewBox. */
export function fit(points: Iterable<Pt>): { x: number; y: number; w: number; h: number } {
  let x0 = Infinity; let y0 = Infinity; let x1 = -Infinity; let y1 = -Infinity;
  for (const p of points) { x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y); }
  if (!Number.isFinite(x0)) return { x: -200, y: -150, w: 400, h: 300 };
  // Room for labels and self-loops, which are drawn in screen units and so grow with the drawing.
  const pad = Math.max(70, 0.14 * Math.max(x1 - x0, y1 - y0));
  const w = Math.max(x1 - x0 + 2 * pad, 360);
  const h = Math.max(y1 - y0 + 2 * pad, 260);
  return { x: (x0 + x1) / 2 - w / 2, y: (y0 + y1) / 2 - h / 2, w, h };
}
