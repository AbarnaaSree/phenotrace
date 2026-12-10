import { useEffect, useMemo, useRef, useState, type PointerEvent } from 'react';
import type { GraphNode, GraphRel } from '@contracts/worker-rpc';
import { fit, labelSides, placeLabels, type Pt } from './layout';

interface Props {
  nodes: GraphNode[];
  rels: GraphRel[];
  pos: Map<number, Pt>;
  selected: number | null;
  onSelect: (id: number | null) => void;
}

const R_PX = 10; // node radius in screen pixels
const COLORS: Record<string, string> = { Phenotype: '#0b7a75', Disease: '#7a3f9e', Gene: '#b45f06', SeedMeta: '#475766' };
export const colorOf = (n: GraphNode): string => COLORS[n.labels[0] ?? ''] ?? '#14202b';
const clip = (s: string, n: number): string => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

interface Edge { d: string; lx: number; ly: number }

/**
 * The drawn edge for one relationship: a self-loop above the node, or a line between rims that bends when several
 * relationships join the same pair (the k-th of m gets its own offset, so labels do not stack).
 */
function edgePath(a: Pt, b: Pt, R: number, k: number, m: number, flip: boolean): Edge {
  if (a === b || (a.x === b.x && a.y === b.y)) {
    const h = R * (3.2 + k * 1.4);
    return { d: `M${a.x - R * 0.5},${a.y - R * 0.85} C${a.x - h},${a.y - h * 1.3} ${a.x + h},${a.y - h * 1.3} ${a.x + R * 0.5},${a.y - R * 0.85}`, lx: a.x, ly: a.y - h * 1.05 };
  }
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const d = Math.sqrt(dx * dx + dy * dy) || 1;
  const nx = (flip ? dy : -dy) / d;
  const ny = (flip ? -dx : dx) / d;
  const off = (k - (m - 1) / 2) * R * 2.6;
  const cx = (a.x + b.x) / 2 + nx * off;
  const cy = (a.y + b.y) / 2 + ny * off;
  const toward = (p: Pt, r: number): Pt => {
    const ex = cx - p.x;
    const ey = cy - p.y;
    const e = Math.sqrt(ex * ex + ey * ey) || 1;
    return { x: p.x + (ex / e) * r, y: p.y + (ey / e) * r };
  };
  const s = toward(a, R);
  const t = toward(b, R * 1.3);
  return { d: `M${s.x},${s.y} Q${cx},${cy} ${t.x},${t.y}`, lx: (a.x + b.x) / 2 + (nx * off) / 2, ly: (a.y + b.y) / 2 + (ny * off) / 2 };
}

/** Position of each relationship among those joining the same two nodes. */
function bundle(rels: GraphRel[]): Map<number, { k: number; m: number; flip: boolean }> {
  const groups = new Map<string, GraphRel[]>();
  rels.forEach((r) => {
    const key = r.start < r.end ? `${r.start}|${r.end}` : `${r.end}|${r.start}`;
    groups.set(key, [...(groups.get(key) ?? []), r]);
  });
  const out = new Map<number, { k: number; m: number; flip: boolean }>();
  groups.forEach((g) => g.forEach((r, k) => out.set(r.id, { k, m: g.length, flip: r.start > r.end })));
  return out;
}

export function GraphCanvas({ nodes, rels, pos, selected, onSelect }: Props) {
  const base = useMemo(() => fit(pos.values()), [pos]);
  const bundles = useMemo(() => bundle(rels), [rels]);
  const sides = useMemo(() => labelSides(pos, rels.map((r) => [r.start, r.end] as [number, number])), [pos, rels]);
  const [view, setView] = useState<{ scale: number; x: number; y: number }>({ scale: 1, x: 0, y: 0 });
  const drag = useRef<{ x: number; y: number; moved: boolean } | null>(null);
  const svg = useRef<SVGSVGElement>(null);
  const [box, setBox] = useState({ w: 800, h: 560 });
  useEffect(() => {
    const el = svg.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setBox({ w: el.clientWidth || 800, h: el.clientHeight || 560 }));
    ro.observe(el);
    // Native, non-passive: React's onWheel is passive, so the page would scroll while zooming.
    const onWheel = (e: WheelEvent): void => {
      e.preventDefault();
      setView((v) => ({ ...v, scale: Math.min(8, Math.max(0.4, v.scale * (e.deltaY < 0 ? 1.15 : 1 / 1.15))) }));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => { ro.disconnect(); el.removeEventListener('wheel', onWheel); };
  }, []);
  const vb = {
    w: base.w / view.scale, h: base.h / view.scale,
    x: base.x + base.w / 2 - base.w / view.scale / 2 + view.x, y: base.y + base.h / 2 - base.h / view.scale / 2 + view.y,
  };
  // SVG units per screen pixel (preserveAspectRatio meet: the tighter axis decides). Text stays a fixed screen size.
  const u = Math.max(vb.w / box.w, vb.h / box.h);
  const unit = (): number => u;
  const showLabels = nodes.length <= 80 || view.scale >= 1.6;
  const relLabels = rels.length <= 16 || view.scale >= 2.2;
  const fs = { node: 11.5 * u, rel: 9.5 * u };
  const R = R_PX * u;
  const degree = new Map<number, number>();
  rels.forEach((r) => { degree.set(r.start, (degree.get(r.start) ?? 0) + 1); degree.set(r.end, (degree.get(r.end) ?? 0) + 1); });
  const spots = showLabels
    ? placeLabels(nodes.flatMap((n) => {
      const p = pos.get(n.id);
      return p ? [{ id: n.id, p, side: sides.get(n.id) ?? { x: 0, y: 1 }, text: clip(n.caption, 26), priority: n.id === selected ? 1e9 : degree.get(n.id) ?? 0 }] : [];
    }), R, fs.node, u)
    : new Map();

  const onDown = (e: PointerEvent): void => {
    drag.current = { x: e.clientX, y: e.clientY, moved: false };
    (e.target as Element).setPointerCapture?.(e.pointerId);
  };
  const onMove = (e: PointerEvent): void => {
    const d = drag.current;
    if (!d) return;
    const mx = e.clientX - d.x;
    const my = e.clientY - d.y;
    if (Math.abs(mx) + Math.abs(my) < 3 && !d.moved) return;
    const u = unit();
    setView((v) => ({ ...v, x: v.x - mx * u, y: v.y - my * u }));
    drag.current = { x: e.clientX, y: e.clientY, moved: true };
  };
  const onUp = (): void => {
    const d = drag.current;
    drag.current = null;
    if (d && !d.moved) onSelect(null);
  };

  return (
    <div className="gcanvas">
      <svg
        ref={svg} role="img" aria-label={`Graph of ${nodes.length} nodes and ${rels.length} relationships`}
        viewBox={`${vb.x} ${vb.y} ${vb.w} ${vb.h}`}
        onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} data-testid="graph-svg"
      >
        <defs>
          <marker id="garrow" viewBox="0 0 10 10" refX="8" refY="5" markerUnits="userSpaceOnUse" markerWidth={9 * u} markerHeight={9 * u} orient="auto-start-reverse">
            <path d="M0,0 L10,5 L0,10 z" fill="#8a99a6" />
          </marker>
        </defs>
        {rels.map((r) => {
          const a = pos.get(r.start);
          const b = pos.get(r.end);
          if (!a || !b) return null;
          const bd = bundles.get(r.id) ?? { k: 0, m: 1, flip: false };
          const e = edgePath(a, b, R, bd.k, bd.m, bd.flip);
          const hot = selected !== null && (r.start === selected || r.end === selected);
          return (
            <g key={`r${r.id}`} className={hot ? 'grel hot' : 'grel'}>
              <path d={e.d} markerEnd="url(#garrow)" />
              {relLabels && <text x={e.lx} y={e.ly - 3 * u} textAnchor="middle" fontSize={fs.rel}>{r.type}</text>}
            </g>
          );
        })}
        {nodes.map((n) => {
          const p = pos.get(n.id);
          if (!p) return null;
          // The label faces away from the node's neighbours; it is left out where it would overlap (the title and
          // the detail panel still name the node).
          const spot = spots.get(n.id);
          return (
            <g
              key={`n${n.id}`} className={n.id === selected ? 'gnode sel' : 'gnode'} transform={`translate(${p.x},${p.y})`}
              tabIndex={0} role="button" aria-label={`${n.labels[0] ?? 'Node'}: ${n.caption}`} aria-pressed={n.id === selected}
              data-testid="graph-node"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => { e.stopPropagation(); onSelect(n.id); }}
              onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelect(n.id); } }}
            >
              <rect x={-R} y={-R} width={2 * R} height={2 * R} fill="transparent" />
              <circle r={R} fill={colorOf(n)} />
              {spot && <text x={spot.x} y={spot.y} textAnchor={spot.anchor} fontSize={fs.node} strokeWidth={3 * u}>{clip(n.caption, 26)}</text>}
              <title>{`${n.labels.join(':')} · ${n.caption}${n.key ? ` (${n.key.value})` : ''}`}</title>
            </g>
          );
        })}
      </svg>
      <div className="gzoom row">
        <button className="btn small" onClick={() => setView((v) => ({ ...v, scale: Math.min(8, v.scale * 1.3) }))} aria-label="Zoom in">+</button>
        <button className="btn small" onClick={() => setView((v) => ({ ...v, scale: Math.max(0.4, v.scale / 1.3) }))} aria-label="Zoom out">−</button>
        <button className="btn small" onClick={() => setView({ scale: 1, x: 0, y: 0 })}>Fit</button>
      </div>
    </div>
  );
}
