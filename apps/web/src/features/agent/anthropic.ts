// Live agent loop against the Claude Messages API, called straight from the browser with the user's own key.
// Raw fetch, not the Anthropic SDK: the project adds no runtime dependencies. The key lives only in memory (React
// state); it is never stored, logged or sent anywhere but api.anthropic.com.
// The tools are the MCP server's (mcp/tools.ts); each tool call runs in this tab's Relate worker.
import { TOOLS } from '../../../../../mcp/tools.ts';

export const API_URL = 'https://api.anthropic.com/v1/messages';
export const MODELS = [
  { id: 'claude-opus-5-5', label: 'Claude Opus 5.5 (default)' },
  { id: 'claude-sonnet-5-5', label: 'Claude Sonnet 5.5' },
  { id: 'claude-haiku-5-5', label: 'Claude Haiku 5.5' },
] as const;
const MAX_TURNS = 24;

export const SYSTEM =
  'You work a rare-disease phenotype case through PhenoTrace graph tools: HPO terms and Orphanet disease profiles in '
  + 'a Relate graph that runs in the user\'s browser. Research use only, not for diagnosis. Typical loop: '
  + 'search_phenotypes to map words to HPO IDs; rank_diseases; explain_score for leading results (IS_A paths); '
  + 'findings_to_check to choose the next finding that separates the leaders; what_if to test a change inside a Relate '
  + 'transaction that is always rolled back; graph_query for read-only Cypher. Wording for answers: refer to the person '
  + 'in a case report only as "the case", call genes "associated genes", and present numbers as ranking scores (not '
  + 'likelihoods or certainty). Be concise. When you need something from the report, ask one question and stop.';

type Block = Record<string, unknown> & { type: string };
export interface Message { role: 'user' | 'assistant'; content: string | Block[] }

export type AgentEvent =
  | { kind: 'text'; text: string }
  | { kind: 'call'; id: string; name: string; input: Record<string, unknown> }
  | { kind: 'result'; id: string; ok: boolean; result: unknown; ms: number }
  | { kind: 'usage'; input: number; output: number }
  | { kind: 'stop'; reason: string };

export type RunTool = (name: string, input: Record<string, unknown>) => Promise<unknown>;

const tools = TOOLS.map((t) => ({ name: t.name, description: t.description, input_schema: t.inputSchema }));

/** A readable message for an API failure; never echoes the key. */
async function apiError(res: Response): Promise<Error> {
  let detail = '';
  try {
    const j = (await res.json()) as { error?: { message?: string } };
    detail = j.error?.message ?? '';
  } catch { /* body was not JSON */ }
  const why: Record<number, string> = {
    401: 'The API key was rejected. Check it and try again.',
    403: 'This key may not use this model.',
    429: 'Rate limited or out of credit. Wait a moment, or try a smaller model.',
    529: 'The API is overloaded. Try again shortly.',
  };
  return new Error(why[res.status] ?? `Claude API error ${res.status}${detail ? `: ${detail}` : ''}`);
}

async function call(key: string, model: string, messages: Message[], signal: AbortSignal): Promise<{ content: Block[]; stop_reason: string; usage?: { input_tokens: number; output_tokens: number } }> {
  // Refusal fallback (server side) for the Opus and Sonnet models; Haiku has none.
  const fallback = model !== 'claude-haiku-5-5';
  let res: Response;
  try {
    res = await fetch(API_URL, {
      method: 'POST',
      signal,
      headers: {
        'content-type': 'application/json',
        'x-api-key': key,
        'anthropic-version': '2026-10-21',
        'anthropic-dangerous-direct-browser-access': 'true',
        ...(fallback ? { 'anthropic-beta': 'server-side-fallback-2026-07-01' } : {}),
      },
      body: JSON.stringify({
        model, max_tokens: 16000, system: SYSTEM, tools, messages,
        output_config: { effort: 'medium' },
        ...(fallback ? { fallbacks: 'default' } : {}),
      }),
    });
  } catch (e) {
    if (signal.aborted) throw e;
    throw new Error('Could not reach api.anthropic.com. Check the connection (live mode needs the internet).');
  }
  if (!res.ok) throw await apiError(res);
  return res.json();
}

/**
 * Run the tool loop until the model stops asking for tools. `history` is the conversation so far (ending with the
 * new user message). `commit` receives the conversation each time it is valid to send again: after a complete
 * assistant turn, or after a turn's tool results. So a failed or stopped run keeps everything that finished.
 * Assistant content is kept verbatim, thinking blocks included.
 */
export async function runAgent(
  key: string, model: string, history: Message[], runTool: RunTool, emit: (e: AgentEvent) => void,
  signal: AbortSignal, commit: (m: Message[]) => void,
): Promise<void> {
  let messages = [...history];
  commit(messages);
  for (let turn = 0; turn < MAX_TURNS; turn++) {
    const r = await call(key, model, messages, signal);
    if (r.usage) emit({ kind: 'usage', input: r.usage.input_tokens, output: r.usage.output_tokens });
    r.content.filter((b) => b.type === 'text').forEach((b) => emit({ kind: 'text', text: String(b.text) }));
    if (r.stop_reason !== 'tool_use') {
      // A turn cut off by max_tokens or a refusal can end in tool_use blocks that will never get results; such a
      // turn would make every later request fail, so it is left out of the history.
      if (!r.content.some((b) => b.type === 'tool_use')) commit([...messages, { role: 'assistant', content: r.content }]);
      emit({ kind: 'stop', reason: r.stop_reason });
      return;
    }
    messages = [...messages, { role: 'assistant', content: r.content }];
    const uses = r.content.filter((b) => b.type === 'tool_use');
    const results: Block[] = [];
    for (const u of uses) {
      const id = String(u.id);
      const input = (u.input ?? {}) as Record<string, unknown>;
      emit({ kind: 'call', id, name: String(u.name), input });
      const t0 = performance.now();
      try {
        const result = await runTool(String(u.name), input);
        emit({ kind: 'result', id, ok: true, result, ms: performance.now() - t0 });
        results.push({ type: 'tool_result', tool_use_id: id, content: JSON.stringify(result) });
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        emit({ kind: 'result', id, ok: false, result: msg, ms: performance.now() - t0 });
        results.push({ type: 'tool_result', tool_use_id: id, content: msg, is_error: true });
      }
    }
    if (signal.aborted) throw new DOMException('Stopped', 'AbortError');
    // Every tool result of one turn goes back in a single user message.
    messages = [...messages, { role: 'user', content: results }];
    commit(messages);
  }
  emit({ kind: 'stop', reason: 'turn_limit' });
}
