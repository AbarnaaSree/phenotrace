import { useEffect, useState } from 'react';
import type { HpoId, PhenoApi, SearchHit } from '@contracts/worker-rpc';
import { SEARCH_DEBOUNCE_MS } from '../../state/constants';

interface Props {
  api: PhenoApi;
  enabled: boolean;
  canAdd: boolean;
  onAdd: (id: HpoId, kind: 'obs' | 'excl') => void;
  onSearched: () => void;
}

export function SearchBox({ api, enabled, canAdd, onAdd, onSearched }: Props) {
  const [text, setText] = useState('');
  const [hits, setHits] = useState<SearchHit[]>([]);

  useEffect(() => {
    const q = text.trim();
    if (!enabled || q.length < 2) {
      setHits([]);
      return;
    }
    let live = true;
    const t = setTimeout(() => {
      api.search(q).then((h) => {
        if (!live) return;
        setHits(h);
        onSearched();
      }).catch(() => live && setHits([]));
    }, SEARCH_DEBOUNCE_MS);
    return () => { live = false; clearTimeout(t); };
  }, [text, enabled, api, onSearched]);

  return (
    <section className="search" aria-labelledby="search-h">
      <h2 id="search-h">Add a finding</h2>
      <input
        style={{ marginTop: 8 }}
        type="search"
        value={text}
        disabled={!enabled}
        placeholder={enabled ? 'Search, for example: seizure' : 'Search unlocks once the phenotype graph loads'}
        aria-label="Search findings"
        onChange={(e) => setText(e.target.value)}
      />
      {hits.length > 0 && (
        <ul className="hits" data-testid="hits">
          {hits.map((h) => (
            <li className="hit" key={h.hpo_id}>
              <div className="txt">
                <div>{h.plain}</div>
                <div className="muted">{h.label}</div>
                <div className="mono muted">{h.hpo_id}</div>
              </div>
              <button className="btn small" disabled={!canAdd} onClick={() => onAdd(h.hpo_id, 'obs')} aria-label={`Add ${h.plain} as present`}>Present</button>
              <button className="btn small danger" disabled={!canAdd} onClick={() => onAdd(h.hpo_id, 'excl')} aria-label={`Add ${h.plain} as ruled out`}>Ruled out</button>
            </li>
          ))}
        </ul>
      )}
      {text.trim().length >= 2 && enabled && hits.length === 0 && <p className="muted" style={{ marginTop: 8 }}>No matching findings.</p>}
    </section>
  );
}
