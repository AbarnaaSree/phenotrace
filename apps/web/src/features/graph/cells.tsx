import type { ConsoleResult } from '@contracts/worker-rpc';

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);

/** One result cell as short text: nodes as (:Label caption), relationships as [:TYPE], paths by hop count. */
export function cellText(v: unknown): string {
  if (v === null || v === undefined) return 'null';
  if (typeof v === 'bigint') return v.toString();
  if (typeof v !== 'object') return typeof v === 'string' ? v : String(v);
  if (Array.isArray(v)) {
    const isPath = v.length >= 3 && v.length % 2 === 1 && isObj(v[0]) && v[0].kind === 'node' && isObj(v[1]) && v[1].kind === 'relationship';
    if (isPath) return `path · ${(v.length - 1) / 2} hops`;
    return `[${v.map(cellText).join(', ')}]`;
  }
  if (!isObj(v)) return String(v);
  if (v.kind === 'node') {
    const p = isObj(v.properties) ? v.properties : {};
    const name = p.label ?? p.name ?? p.symbol ?? p.hpo_id ?? p.canonical_id ?? '';
    return `(:${(v.labels as string[] | undefined)?.join(':') ?? ''} ${String(name)})`;
  }
  if (v.kind === 'relationship') return `[:${String(v.type)}]`;
  return JSON.stringify(v);
}

export function ResultTable({ r }: { r: ConsoleResult }) {
  if (!r.columns.length) return <p className="muted">The statement returned no columns.</p>;
  return (
    <div className="gtable">
      <table>
        <thead>
          <tr>{r.columns.map((c, i) => <th key={c}>{c} <span className="muted mono">{r.columnTypes[i]}</span></th>)}</tr>
        </thead>
        <tbody>
          {r.rows.map((row, i) => (
            <tr key={i}>{r.columns.map((c) => <td key={c} className="mono">{cellText(row[c])}</td>)}</tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

interface PlanNode { operator?: string; details?: string; estimated_rows?: number | null; children?: PlanNode[] }

function PlanRow({ n, depth }: { n: PlanNode; depth: number }) {
  return (
    <>
      <div className="gplan-row" style={{ paddingLeft: depth * 18 }}>
        <strong>{n.operator}</strong>
        {n.estimated_rows != null && <span className="muted num"> · est. {n.estimated_rows} rows</span>}
        {n.details && <div className="mono muted">{n.details}</div>}
      </div>
      {(n.children ?? []).map((c, i) => <PlanRow key={i} n={c} depth={depth + 1} />)}
    </>
  );
}

/** The plan Relate's classify derived without running the statement (relate.plan/v1). */
export function PlanTree({ plan }: { plan: unknown }) {
  const root = isObj(plan) && isObj(plan.root) ? (plan.root as PlanNode) : null;
  if (!root) return <p className="muted">No plan for this statement.</p>;
  return <div className="gplan"><PlanRow n={root} depth={0} /></div>;
}

const STAT_LABELS: Record<string, string> = {
  nodes_created: 'nodes created', nodes_deleted: 'nodes deleted', relationships_created: 'relationships created',
  relationships_deleted: 'relationships deleted', properties_set: 'properties set', labels_added: 'labels added',
  labels_removed: 'labels removed', indexes_added: 'indexes added', indexes_removed: 'indexes removed',
  constraints_added: 'constraints added', constraints_removed: 'constraints removed',
};

/** Non-zero write counters, in words. */
export function statsText(stats: Record<string, number> | null): string {
  const parts = Object.entries(stats ?? {}).filter(([, n]) => Number(n) > 0).map(([k, n]) => {
    const words = STAT_LABELS[k] ?? k;
    // "1 node created", not "1 nodes created": singular noun when the count is one.
    return `${n} ${Number(n) === 1 ? words.replace(/^(\w+)s\b/, '$1').replace(/^propertie\b/, 'property').replace(/^indexe\b/, 'index') : words}`;
  });
  return parts.join(', ');
}
