import { useMemo, useRef, useState } from 'react';
import { Play, ShieldCheck, Undo2 } from 'lucide-react';
import type { ConsoleResult, GraphNode, GraphRel, PhenoApi } from '@contracts/worker-rpc';
import { GraphCanvas, colorOf } from './GraphCanvas';
import { PlanTree, ResultTable, statsText } from './cells';
import { EXAMPLES, expandQuery } from './examples';
import { forceLayout, type Pt } from './layout';

interface Props { api: PhenoApi; ready: boolean }
type Tab = 'graph' | 'table' | 'plan';
interface Drawn { nodes: Map<number, GraphNode>; rels: Map<number, GraphRel>; pos: Map<number, Pt> }

const EMPTY: Drawn = { nodes: new Map(), rels: new Map(), pos: new Map() };
const LEGEND = ['Phenotype', 'Disease', 'Gene'];

function draw(prev: Drawn | null, g: ConsoleResult['graph']): Drawn {
  const nodes = new Map(prev?.nodes ?? []);
  const rels = new Map(prev?.rels ?? []);
  g.nodes.forEach((n) => nodes.set(n.id, n));
  g.rels.forEach((r) => rels.set(r.id, r));
  const edges = [...rels.values()].map((r) => [r.start, r.end] as [number, number]);
  const pos = forceLayout([...nodes.keys()], edges, prev?.pos ?? new Map(), prev ? 120 : 220);
  return { nodes, rels, pos };
}

function parseParams(text: string): Record<string, unknown> | null {
  if (!text.trim()) return null;
  let v: unknown;
  try { v = JSON.parse(text); } catch { throw new Error('Parameters are not valid JSON.'); }
  if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new Error('Parameters must be a JSON object.');
  return v as Record<string, unknown>;
}

export function GraphView({ api, ready }: Props) {
  const [text, setText] = useState(EXAMPLES[2].cypher);
  const [params, setParams] = useState('');
  const [res, setRes] = useState<ConsoleResult | null>(null);
  const [drawn, setDrawn] = useState<Drawn>(EMPTY);
  const [tab, setTab] = useState<Tab>('graph');
  const [sel, setSel] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [runId, setRunId] = useState(0);
  // Each request takes a ticket; a reply that is no longer the latest is dropped (an expand landing after a new run).
  const ticket = useRef(0);

  const run = async (q = text, p = params): Promise<void> => {
    if (busy || !ready) return;
    const mine = ++ticket.current;
    setBusy(true); setError(null); setNote(null);
    try {
      const r = await api.console(q, parseParams(p));
      if (mine !== ticket.current) return;
      setRes(r); setSel(null); setRunId((n) => n + 1);
      setDrawn(r.graph.nodes.length ? draw(null, r.graph) : EMPTY);
      setTab(r.graph.nodes.length ? 'graph' : 'table');
    } catch (e) {
      if (mine === ticket.current) setError(e instanceof Error ? e.message : String(e));
    } finally { if (mine === ticket.current) setBusy(false); }
  };

  const pick = (i: number): void => {
    const ex = EXAMPLES[i];
    setText(ex.cypher); setParams(ex.params ?? '');
    void run(ex.cypher, ex.params ?? '');
  };

  const selected = sel === null ? null : drawn.nodes.get(sel) ?? null;
  const expand = async (n: GraphNode): Promise<void> => {
    if (!n.key || !n.labels[0] || busy) return;
    const mine = ++ticket.current;
    setBusy(true); setError(null);
    try {
      const r = await api.console(expandQuery(n.labels[0], n.key.prop), { v: n.key.value });
      if (mine !== ticket.current) return;
      const added = r.graph.nodes.filter((x) => !drawn.nodes.has(x.id)).length;
      setDrawn((d) => draw(d, r.graph));
      setNote(`Expanded ${n.caption}: ${added} new node${added === 1 ? '' : 's'}${r.rowCount >= 25 ? ' (first 25 relationships)' : ''}.`);
    } catch (e) {
      if (mine === ticket.current) setError(e instanceof Error ? e.message : String(e));
    } finally { if (mine === ticket.current) setBusy(false); }
  };

  const nodes = useMemo(() => [...drawn.nodes.values()], [drawn]);
  const rels = useMemo(() => [...drawn.rels.values()], [drawn]);
  const stats = res ? statsText(res.stats) : '';

  return (
    <section className="stack" aria-labelledby="graph-h">
      <div className="row">
        <h2 id="graph-h">Graph console</h2>
        <span className="muted">Any Cypher against the Relate graph in this tab. Reads run read-only; writes run in a transaction that is always rolled back.</span>
      </div>
      <div className="row" role="group" aria-label="Example queries">
        {EXAMPLES.map((ex, i) => (
          <button key={ex.id} className="btn small" disabled={!ready || busy} onClick={() => pick(i)}>{ex.label}</button>
        ))}
      </div>
      <div className="geditor">
        <label className="sr-only" htmlFor="cypher-input">Cypher</label>
        <textarea
          id="cypher-input" data-testid="cypher-input" spellCheck={false} value={text} rows={4}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); void run(); } }}
        />
        <div className="row">
          <label className="muted" htmlFor="cypher-params">Parameters (JSON)</label>
          <input id="cypher-params" className="mono grow" value={params} placeholder='{"hpo": "HP:0000175"}' onChange={(e) => setParams(e.target.value)} />
          <button className="btn primary" disabled={!ready || busy || !text.trim()} onClick={() => void run()} data-testid="cypher-run">
            <Play size={14} aria-hidden /> Run <span className="muted-on-teal">⌘↵</span>
          </button>
        </div>
      </div>
      {error && <div className="banner crimson" role="alert" data-testid="cypher-error">{error}</div>}
      {res && (
        <div className="row" data-testid="cypher-status">
          <span className="pill" title="Relate db.classify, before running">classify: {res.queryType}</span>
          {res.ran === 'read'
            ? <span className="pill teal"><ShieldCheck size={13} aria-hidden /> ran read-only</span>
            : <span className="pill crimson"><Undo2 size={13} aria-hidden /> ran in a transaction, rolled back</span>}
          <span className="muted num">{res.rowCount.toLocaleString('en-US')} row{res.rowCount === 1 ? '' : 's'}{res.truncated ? ` (first ${res.rows.length} shown)` : ''} · {res.elapsedMs.toFixed(1)} ms</span>
          {stats && <span className="muted">· {stats}</span>}
        </div>
      )}
      {res?.rollback && (
        <div className={`banner ${res.rollback.identical ? 'teal' : 'crimson'}`} data-testid="rollback-proof">
          {res.rollback.identical
            ? `Rolled back. The graph still has ${res.rollback.after.nodes.toLocaleString('en-US')} nodes, ${res.rollback.after.relationships.toLocaleString('en-US')} relationships, ${res.rollback.after.indexes} indexes and ${res.rollback.after.constraints} constraints, the same as before the statement ran.`
            : 'The graph changed size across the rollback. Reload the page.'}
        </div>
      )}
      {res && (
        <div className="gtabs" role="tablist" aria-label="Result views">
          {(['graph', 'table', 'plan'] as Tab[]).map((t) => (
            <button key={t} role="tab" aria-selected={tab === t} className="btn small" onClick={() => setTab(t)}>
              {t === 'graph' ? `Graph (${nodes.length})` : t === 'table' ? 'Table' : 'Plan'}
            </button>
          ))}
        </div>
      )}
      {res && tab === 'graph' && (nodes.length ? (
        <div className="gwrap">
          <GraphCanvas key={runId} nodes={nodes} rels={rels} pos={drawn.pos} selected={sel} onSelect={setSel} />
          <aside className="gside" aria-label="Selected node">
            <div className="row">{LEGEND.map((l) => <span key={l} className="glegend"><i style={{ background: colorOf({ labels: [l] } as GraphNode) }} />{l}</span>)}</div>
            {res.graph.capped && <p className="muted">Showing the first {nodes.length} nodes.</p>}
            {note && <p className="muted" role="status">{note}</p>}
            {selected ? (
              <div className="stack" data-testid="node-detail">
                <h3>{selected.caption}</h3>
                <span className="muted mono">{selected.labels.join(':')}{selected.key ? ` · ${selected.key.value}` : ''}</span>
                {selected.key && (
                  <button className="btn small" disabled={busy} onClick={() => void expand(selected)} data-testid="node-expand">Expand neighbours</button>
                )}
                <dl className="gprops">
                  {Object.entries(selected.props).filter(([, v]) => v !== '' && v !== null).slice(0, 14).map(([k, v]) => (
                    <div key={k}><dt className="mono">{k}</dt><dd>{typeof v === 'object' ? JSON.stringify(v) : String(v)}</dd></div>
                  ))}
                </dl>
              </div>
            ) : <p className="muted">Select a node to see its properties and expand its neighbours. Drag to pan, scroll to zoom.</p>}
          </aside>
        </div>
      ) : <p className="muted">No nodes or relationships in this result. See the Table.</p>)}
      {res && tab === 'table' && <ResultTable r={res} />}
      {res && tab === 'plan' && <PlanTree plan={res.plan} />}
    </section>
  );
}
