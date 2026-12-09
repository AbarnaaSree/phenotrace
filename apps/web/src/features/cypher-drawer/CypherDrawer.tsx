import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import type { ClassifyResult, OntologyInfo, PhenoApi, QueryName } from '@contracts/worker-rpc';

interface Props {
  api: PhenoApi;
  last: QueryName | null;
  onClose: () => void;
}

export function CypherDrawer({ api, last, onClose }: Props) {
  const [text, setText] = useState('');
  const [cls, setCls] = useState<ClassifyResult | null>(null);
  const [onto, setOnto] = useState<OntologyInfo | null>(null);
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => closeRef.current?.focus(), []);
  useEffect(() => { void api.ontology().then(setOnto).catch(() => setOnto(null)); }, [api]);
  useEffect(() => {
    if (!last) return;
    let live = true;
    api.cypher(last).then(async (q) => {
      const c = await api.classify(q);
      if (live) { setText(q.split('\n').filter((l) => !l.trim().startsWith('//')).join('\n')); setCls(c); }
    }).catch(() => undefined);
    return () => { live = false; };
  }, [api, last]);

  return (
    <aside className="drawer" aria-label="Cypher drawer" data-testid="cypher-drawer">
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <h2>Cypher</h2>
        <button ref={closeRef} className="btn small" onClick={onClose} aria-label="Close Cypher drawer"><X size={14} aria-hidden /> Close</button>
      </div>
      <div className="row">
        <span className="muted">Last query: <span className="mono">{last ?? 'none yet'}</span></span>
        {cls && <span className="pill" title="Relate db.classify result">classify: {cls.queryType} · {cls.queryType === 'r' ? 'read-only' : 'writes'}</span>}
      </div>
      <pre>{text || 'Run a query (load a preset) to see its Cypher here.'}</pre>
      <h3>Ontology constraints</h3>
      {onto ? (
        <div style={{ display: 'grid', gap: 6 }}>
          <div><strong>{onto.constraintsCreated} constraints</strong> created in Relate from the Ontology Graph Spec document (keys, types, required properties).</div>
          {onto.skipped.length > 0 && (
            <details>
              <summary className="muted">{onto.skipped.length} schema notes kept as metadata only (no Relate 1.6 equivalent)</summary>
              {onto.skipped.map((s) => (
                <div key={s.element} className="muted"><span className="mono">{s.element}</span>: stored, not enforced ({s.kind})</div>
              ))}
            </details>
          )}
        </div>
      ) : <span className="muted">Loading...</span>}
    </aside>
  );
}
