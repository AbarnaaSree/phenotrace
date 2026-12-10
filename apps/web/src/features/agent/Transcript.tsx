import { CircleAlert, CircleCheck, LoaderCircle, Wrench } from 'lucide-react';
import { Markdown } from './markdown';

export type Item =
  | { kind: 'user'; text: string }
  | { kind: 'text'; text: string; recorded?: boolean }
  | { kind: 'call'; id: string; name: string; input: Record<string, unknown>; ok?: boolean; result?: unknown; ms?: number }
  | { kind: 'note'; text: string };

const MAX_JSON = 6000;
const brief = (v: unknown): string => {
  const s = JSON.stringify(v);
  return s.length > 140 ? `${s.slice(0, 139)}…` : s;
};
const pretty = (v: unknown): string => {
  const s = typeof v === 'string' ? v : JSON.stringify(v, null, 2);
  return s.length > MAX_JSON ? `${s.slice(0, MAX_JSON)}\n… (${s.length - MAX_JSON} more characters)` : s;
};

function Call({ c, n }: { c: Extract<Item, { kind: 'call' }>; n: number }) {
  const state = c.ok === undefined ? 'running' : c.ok ? 'ok' : 'error';
  return (
    <details className={`acall ${state}`} data-testid="agent-call">
      <summary>
        <span className="num muted">{n}</span>
        {state === 'running' ? <LoaderCircle size={14} className="spin" aria-label="Running" />
          : state === 'ok' ? <CircleCheck size={14} aria-label="Done" /> : <CircleAlert size={14} aria-label="Error" />}
        <Wrench size={13} aria-hidden /> <span className="mono">{c.name}</span>
        <span className="mono muted aargs">{brief(c.input)}</span>
        {c.ms !== undefined && <span className="muted num">{c.ms < 10 ? c.ms.toFixed(1) : Math.round(c.ms)} ms</span>}
      </summary>
      <div className="acall-body">
        <div className="muted">Arguments</div>
        <pre>{pretty(c.input)}</pre>
        {c.result !== undefined && <><div className="muted">{c.ok ? 'Result from the Relate graph in this tab' : 'Error returned to the model'}</div><pre>{pretty(c.result)}</pre></>}
      </div>
    </details>
  );
}

export function Transcript({ items }: { items: Item[] }) {
  let n = 0;
  return (
    <ol className="atranscript" aria-label="Agent transcript">
      {items.map((it, i) => {
        if (it.kind === 'call') { n++; return <li key={i}><Call c={it} n={n} /></li>; }
        if (it.kind === 'user') return <li key={i} className="auser"><div className="muted">You</div><p>{it.text}</p></li>;
        if (it.kind === 'note') return <li key={i} className="muted anote">{it.text}</li>;
        return (
          <li key={i} className="atext">
            <div className="muted">Claude{it.recorded ? ' (recorded)' : ''}</div>
            <Markdown text={it.text} />
          </li>
        );
      })}
    </ol>
  );
}
