import type { Explanation, HpoId } from '@contracts/worker-rpc';
import { signed } from '../../state/format';

/** The connected context behind one score: each finding walks its IS_A path to the disease annotation it matched. */

const COL = { finding: 0, via1: 268, via2: 438, matched: 640, disease: 950 } as const;
const NODE_W = 222;
const VIA_W = 140;
/** Width of one IS_A node when it is the only one on its row: it may use both IS_A columns. */
const VIA_WIDE = 230;
/** Straight run before a score edge bends, so its contribution label never sits under a neighbour's curve. */
const LEAD = 44;
const NODE_H = 40;
const ROW = 58;
const TOP = 34;
const DISEASE_W = 200;

type Kind = 'finding' | 'via' | 'matched' | 'excluded' | 'expected' | 'more';
interface GNode { key: string; x: number; y: number; w: number; label: string; title: string; kind: Kind }
interface GEdge { key: string; d: string; kind: 'isa' | 'same' | 'score' | 'penalty'; width: number; label: string; lx: number; ly: number }
export interface GraphLayout { nodes: GNode[]; edges: GEdge[]; height: number; dx: number; dy: number }

const clip = (s: string, n: number): string => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
const small = (k: Kind): boolean => k === 'via' || k === 'more';
/** Characters that fit in a node of width w (12.5 px text ≈ 7.1 px a character, 11.5 px ≈ 6.4). */
const fits = (w: number, k: Kind): number => Math.floor((w - 20) / (small(k) ? 6.4 : 7.1));

function curve(x1: number, y1: number, x2: number, y2: number, lead = 0): string {
  const sx = x1 + lead;
  const mx = (sx + x2) / 2;
  return `M${x1},${y1} H${sx} C${mx},${y1} ${mx},${y2} ${x2},${y2}`;
}

export function layoutGraph(ex: Explanation, label: (id: HpoId) => string): GraphLayout {
  const maxAbs = Math.max(0.01, ...ex.lanes.map((l) => Math.abs(l.delta)), ...ex.penalties.map((p) => Math.abs(p.pen)));
  const weight = (w: number): number => 1.5 + 5 * Math.min(1, Math.abs(w) / maxAbs);
  const rows = Math.max(1, ex.lanes.length + ex.penalties.length);
  const dx = COL.disease;
  const dy = TOP + ((rows - 1) * ROW) / 2 + NODE_H / 2;
  const nodes: GNode[] = [];
  const edges: GEdge[] = [];

  ex.lanes.forEach((lane, i) => {
    const y = TOP + i * ROW;
    const cy = y + NODE_H / 2;
    const hops = lane.path.length - 1;
    const excluded = lane.dir === 'disease_excludes';
    nodes.push({ key: `f${i}`, x: COL.finding, y, w: NODE_W, label: label(lane.obs), title: `${label(lane.obs)} (${lane.obs})`, kind: excluded ? 'excluded' : 'finding' });
    // 'up': the finding IS_A the (broader) annotation; 'down': the (more specific) annotation IS_A the finding.
    const isa = lane.dir === 'down' ? '← IS_A' : 'IS_A →';
    let lastX = COL.finding + NODE_W;
    // Up to two intermediate terms; deeper paths collapse into "+n more" so the row stays readable.
    const mids = lane.path.slice(1, -1);
    const shown = mids.length <= 2 ? mids : [mids[0], `+${mids.length - 1}`];
    shown.forEach((id, j) => {
      const more = id.startsWith('+');
      const x = j === 0 ? COL.via1 : COL.via2;
      const w = shown.length === 1 ? VIA_WIDE : VIA_W;
      nodes.push({
        key: `v${i}-${j}`, x, y: y + 4, w, kind: more ? 'more' : 'via',
        label: more ? `${id} more IS_A` : label(id),
        title: more ? mids.slice(1).map(label).join(' → ') : `${label(id)} (${id})`,
      });
      edges.push({ key: `e${i}-${j}`, d: curve(lastX, cy, x, cy), kind: 'isa', width: 1.5, label: isa, lx: (lastX + x) / 2 - 18, ly: cy - 6 });
      lastX = x + w;
    });
    // Every lane ends on the disease's own annotation, so all edges converge on the disease from one column.
    const via = hops === 0 ? (excluded ? 'excluded in profile' : 'same term') : isa;
    edges.push({ key: `e${i}-m`, d: curve(lastX, cy, COL.matched, cy), kind: hops === 0 ? 'same' : 'isa', width: 1.5, label: via, lx: (lastX + COL.matched) / 2 - 20, ly: cy - 6 });
    const freq = lane.freq !== null && !excluded ? ` · ${Math.round(lane.freq * 100)}%` : '';
    nodes.push({ key: `m${i}`, x: COL.matched, y, w: NODE_W, label: `${clip(label(lane.matched), fits(NODE_W, 'matched') - freq.length)}${freq}`, title: `${label(lane.matched)} (${lane.matched})`, kind: excluded ? 'excluded' : 'matched' });
    edges.push({
      key: `s${i}`, d: curve(COL.matched + NODE_W, cy, dx, dy, LEAD), kind: lane.delta < 0 ? 'penalty' : 'score', width: weight(lane.delta),
      label: signed(lane.delta), lx: COL.matched + NODE_W + 6, ly: cy - 7,
    });
  });

  ex.penalties.forEach((p, k) => {
    const y = TOP + (ex.lanes.length + k) * ROW;
    const cy = y + NODE_H / 2;
    nodes.push({ key: `p${k}`, x: COL.finding, y, w: NODE_W, label: label(p.excl), title: `Ruled out: ${label(p.excl)} (${p.excl})`, kind: 'excluded' });
    edges.push({ key: `pm${k}`, d: curve(COL.finding + NODE_W, cy, COL.matched, cy), kind: 'penalty', width: 1.5, label: 'ruled out in this case', lx: COL.finding + NODE_W + 40, ly: cy - 6 });
    nodes.push({ key: `pq${k}`, x: COL.matched, y, w: NODE_W, label: `${clip(label(p.excl), fits(NODE_W, 'expected') - 11)} · expected`, title: `The disease profile lists ${label(p.excl)} or a more specific term`, kind: 'expected' });
    edges.push({
      key: `pe${k}`, d: curve(COL.matched + NODE_W, cy, dx, dy, LEAD), kind: 'penalty', width: weight(p.pen),
      label: signed(p.pen), lx: COL.matched + NODE_W + 6, ly: cy - 7,
    });
  });

  return { nodes, edges, height: TOP + rows * ROW + 6, dx, dy };
}

interface Props { ex: Explanation; label: (id: HpoId) => string; disease: string }

export function PathGraph({ ex, label, disease }: Props) {
  const g = layoutGraph(ex, label);
  const support = ex.lanes.filter((l) => l.dir !== 'disease_excludes');
  const viaHops = support.filter((l) => l.path.length > 1).length;
  const n = support.length;
  return (
    <figure className="pgraph" data-testid="path-graph">
      <figcaption className="muted">
        {n} finding{n === 1 ? '' : 's'} connect to this disease
        {viaHops ? `, ${viaHops} of them through the HPO IS_A hierarchy` : ''}
        {ex.penalties.length ? `; ${ex.penalties.length} ruled-out finding${ex.penalties.length === 1 ? '' : 's'} count against it` : ''}.
        Every edge is a Relate traversal; the list below gives the same paths as text.
      </figcaption>
      <div className="pg-legend" aria-hidden>
        <span><i className="sw score" />supports the disease</span>
        <span><i className="sw penalty" />counts against it</span>
        <span><i className="sw isa" />IS_A hop in the HPO ontology</span>
        <span>edge width = size of the contribution</span>
      </div>
      <svg viewBox={`-4 0 ${COL.disease + DISEASE_W + 8} ${g.height}`} role="img" aria-label={`Graph of how each finding connects to ${disease}`}>
        <text x={COL.finding} y={16} className="pg-col">Finding</text>
        <text x={COL.via1} y={16} className="pg-col">IS_A path in HPO</text>
        <text x={COL.matched} y={16} className="pg-col">Annotation on the disease</text>
        <text x={COL.disease} y={16} className="pg-col">Disease</text>
        {g.edges.map((e, i) => (
          <g key={e.key}>
            <path d={e.d} className={`pg-edge ${e.kind}`} strokeWidth={e.width} pathLength={1} style={{ animationDelay: `${150 + i * 60}ms` }} />
            <text x={e.lx} y={e.ly} className={`pg-elabel ${e.kind}`}>{e.label}</text>
          </g>
        ))}
        {g.nodes.map((nd, i) => (
          <g key={nd.key} className={`pg-node ${nd.kind}`} style={{ animationDelay: `${i * 40}ms` }}>
            <title>{nd.title}</title>
            <rect x={nd.x} y={nd.y} width={nd.w} height={small(nd.kind) ? NODE_H - 8 : NODE_H} rx={small(nd.kind) ? 16 : 6} />
            <text x={nd.x + 10} y={nd.y + (small(nd.kind) ? 20 : 24)}>{clip(nd.label, fits(nd.w, nd.kind))}</text>
          </g>
        ))}
        <g className="pg-node disease">
          <title>{disease}</title>
          <rect x={g.dx} y={g.dy - 32} width={DISEASE_W} height={64} rx={8} />
          <text x={g.dx + 12} y={g.dy - 6}>{clip(disease, 27)}</text>
          <text x={g.dx + 12} y={g.dy + 16} className="pg-score">score {ex.score.toFixed(2)}</text>
        </g>
      </svg>
    </figure>
  );
}
