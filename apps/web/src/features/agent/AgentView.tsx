import { useEffect, useRef, useState } from 'react';
import { KeyRound, Play, PlayCircle, Square, Wifi } from 'lucide-react';
import type { PhenoApi } from '@contracts/worker-rpc';
import { MODELS, runAgent, type AgentEvent, type Message } from './anthropic';
import { RECORDED_CALLS, RECORDED_MODEL, TURN1, TURN1_ANSWER, TURN2, TURN2_ANSWER } from './recorded';
import { Transcript, type Item } from './Transcript';

interface Props { api: PhenoApi; ready: boolean }
type Mode = 'replay' | 'live';
const STEP_MS = 220; // replay pacing, so each call can be followed

export function AgentView({ api, ready }: Props) {
  const [mode, setMode] = useState<Mode>('replay');
  const [items, setItems] = useState<Item[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [key, setKey] = useState('');
  const [model, setModel] = useState<string>(MODELS[0].id);
  const [prompt, setPrompt] = useState(TURN1);
  const [tokens, setTokens] = useState({ input: 0, output: 0 });
  const history = useRef<Message[]>([]);
  const abort = useRef<AbortController | null>(null);
  useEffect(() => () => abort.current?.abort(), []); // leaving the panel stops a run (no calls keep going)
  const add = (it: Item): void => setItems((xs) => [...xs, it]);
  const settle = (id: string, ok: boolean, result: unknown, ms: number): void =>
    setItems((xs) => xs.map((x) => (x.kind === 'call' && x.id === id ? { ...x, ok, result, ms } : x)));

  const switchMode = (m: Mode): void => {
    if (busy) return;
    setMode(m); setItems([]); setError(null); history.current = [];
  };

  const replay = async (): Promise<void> => {
    setBusy(true); setError(null); setItems([{ kind: 'user', text: TURN1 }]);
    const ctl = new AbortController(); abort.current = ctl;
    try {
      for (const [i, c] of RECORDED_CALLS.entries()) {
        if (ctl.signal.aborted) return;
        const id = `r${i}`;
        add({ kind: 'call', id, name: c.name, input: c.input });
        const t0 = performance.now();
        try {
          settle(id, true, await api.agentTool(c.name, c.input), performance.now() - t0);
        } catch (e) {
          settle(id, false, e instanceof Error ? e.message : String(e), performance.now() - t0);
        }
        await new Promise((r) => setTimeout(r, STEP_MS));
      }
      add({ kind: 'text', text: TURN1_ANSWER, recorded: true });
      add({ kind: 'user', text: TURN2 });
      add({ kind: 'text', text: TURN2_ANSWER, recorded: true });
    } finally { setBusy(false); abort.current = null; }
  };

  const onEvent = (e: AgentEvent): void => {
    if (e.kind === 'text') add({ kind: 'text', text: e.text });
    else if (e.kind === 'call') add({ kind: 'call', id: e.id, name: e.name, input: e.input });
    else if (e.kind === 'result') settle(e.id, e.ok, e.result, e.ms);
    else if (e.kind === 'usage') setTokens((t) => ({ input: t.input + e.input, output: t.output + e.output }));
    else if (e.kind === 'stop' && e.reason !== 'end_turn' && e.reason !== 'tool_use') {
      add({ kind: 'note', text: e.reason === 'refusal' ? 'The model declined this request.' : e.reason === 'turn_limit' ? 'Stopped after 24 model turns.' : `Stopped: ${e.reason}.` });
    }
  };

  const live = async (): Promise<void> => {
    const text = prompt.trim();
    if (!text || !key.trim()) return;
    setBusy(true); setError(null); add({ kind: 'user', text }); setPrompt('');
    const ctl = new AbortController(); abort.current = ctl;
    try {
      const next: Message[] = [...history.current, { role: 'user', content: text }];
      await runAgent(key.trim(), model, next, (n, i) => api.agentTool(n, i), onEvent, ctl.signal, (m) => { history.current = m; });
    } catch (e) {
      if (!ctl.signal.aborted) {
        setError(e instanceof Error ? e.message : String(e));
        // Nothing past the user message finished: take it back out and return the text to the box for a retry.
        if (history.current[history.current.length - 1]?.content === text) { history.current = history.current.slice(0, -1); setPrompt(text); }
      } else add({ kind: 'note', text: 'Stopped.' });
    } finally { setBusy(false); abort.current = null; }
  };

  return (
    <section className="stack" aria-labelledby="agent-h">
      <div className="row">
        <h2 id="agent-h">Agent</h2>
        <span className="muted">Claude works a case with the six tools the PhenoTrace MCP server gives Claude Code. Every tool call runs on the Relate graph in this tab.</span>
      </div>
      <div className="gtabs" role="tablist" aria-label="Agent mode">
        <button role="tab" aria-selected={mode === 'replay'} className="btn small" onClick={() => switchMode('replay')} disabled={busy}>Replay a recorded run (no key)</button>
        <button role="tab" aria-selected={mode === 'live'} className="btn small" onClick={() => switchMode('live')} disabled={busy}>Live, with your Anthropic key</button>
      </div>
      {mode === 'replay' ? (
        <div className="apanel">
          <p>The agent's words are from a recorded run ({RECORDED_MODEL}; <span className="mono">docs/agent/transcript.md</span>). Its 19 tool calls are re-run now, in this tab, so every result below is computed live. No network.</p>
          <div className="row">
            <button className="btn primary" disabled={!ready || busy} onClick={() => void replay()} data-testid="agent-replay"><PlayCircle size={15} aria-hidden /> Replay the run</button>
            {busy && <button className="btn" onClick={() => abort.current?.abort()}><Square size={14} aria-hidden /> Stop</button>}
          </div>
        </div>
      ) : (
        <div className="apanel">
          <div className="banner"><Wifi size={16} aria-hidden /><span>Live mode is online: your prompt and the tool results go to <span className="mono">api.anthropic.com</span> (provider Anthropic). The graph and every tool still run in this tab. The key stays in this page's memory: it is not stored, and it is gone when you reload. The network counter in the top bar counts these requests.</span></div>
          <div className="row">
            <label htmlFor="agent-key"><KeyRound size={14} aria-hidden /> Anthropic API key</label>
            <input id="agent-key" data-testid="agent-key" className="mono grow" type="password" autoComplete="new-password" data-1p-ignore data-lpignore="true" spellCheck={false} placeholder="sk-ant-…" value={key} onChange={(e) => setKey(e.target.value)} />
            <label htmlFor="agent-model" className="sr-only">Model</label>
            <select id="agent-model" value={model} onChange={(e) => setModel(e.target.value)} disabled={busy}>
              {MODELS.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
            </select>
          </div>
          <label htmlFor="agent-prompt" className="sr-only">Message</label>
          <textarea id="agent-prompt" data-testid="agent-prompt" rows={4} value={prompt} onChange={(e) => setPrompt(e.target.value)}
            placeholder={history.current.length ? 'Answer the agent, or ask a follow-up.' : 'Describe the case.'} />
          <div className="row">
            <button className="btn primary" disabled={!ready || busy || !key.trim() || !prompt.trim()} onClick={() => void live()} data-testid="agent-send"><Play size={14} aria-hidden /> {history.current.length ? 'Send' : 'Run'}</button>
            {busy && <button className="btn" onClick={() => abort.current?.abort()}><Square size={14} aria-hidden /> Stop</button>}
            {tokens.input + tokens.output > 0 && <span className="muted num">{tokens.input.toLocaleString('en-US')} input · {tokens.output.toLocaleString('en-US')} output tokens</span>}
          </div>
        </div>
      )}
      {error && <div className="banner crimson" role="alert" data-testid="agent-error">{error}</div>}
      {items.length > 0 && <Transcript items={items} />}
      <p className="muted">Research use only — not for diagnosis. Model text is not checked by the app; the tool results are.</p>
    </section>
  );
}
