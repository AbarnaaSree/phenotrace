// PhenoTrace MCP server: lets an AI agent (Claude Code, Claude Desktop, any MCP client) work a rare-disease
// phenotype case through the same Relate engine, seed and Cypher the browser app runs. Research use only.
//
// Transport: MCP over stdio (newline-delimited JSON-RPC 2.0). No SDK dependency: the protocol surface used here
// is initialize, ping, tools/list, tools/call, prompts/list and prompts/get.
// Run:  node --experimental-strip-types mcp/server.ts   (Node >= 22.6; the flag is a no-op from Node 23.6), after `make seed`.
import { createInterface } from 'node:readline';
import { bootNode } from '../apps/web/scripts/nodeEngine.ts';
import { classify, isWasmTrap, rows } from '../apps/web/src/worker/relateClient.ts';
import { TOOLS, makeHandlers, type Handlers } from './tools.ts';

const PROTOCOLS = ['2025-06-18', '2025-03-26', '2024-11-05'];
const QUERY_MS = 1500; // graph_query and helper reads: a runaway query must not block the agent
const ENGINE_MS = 5000;
type Json = Record<string, unknown>;

function send(msg: Json): void {
  process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', ...msg })}\n`);
}

const INSTRUCTIONS =
  'Rare-disease phenotype graph on Relate (HPO terms + Orphanet disease profiles). Research use only, not for diagnosis. '
  + 'Typical loop: search_phenotypes to map words to HPO IDs; rank_diseases; explain_score for top results (IS_A paths); '
  + 'findings_to_check to choose the next finding that separates the leaders; what_if to test a change inside a Relate '
  + 'transaction that is always rolled back. Wording for answers: refer to the person in a case report only as "the case", '
  + 'call genes "associated genes", and present numbers as ranking scores (not likelihoods or certainty).';

const PROMPT = {
  name: 'work_case',
  description: 'Work a published case report through the phenotype graph and say which finding would change the order.',
  arguments: [
    { name: 'present', description: 'Findings described as present, in plain words', required: true },
    { name: 'ruled_out', description: 'Findings described as absent, in plain words', required: false },
  ],
};

function promptText(args: Json): string {
  const present = String(args.present ?? '').slice(0, 600);
  const ruled = String(args.ruled_out ?? '').slice(0, 600);
  return `Research use only, not for diagnosis. A case report describes these findings as present: ${present}.`
    + (ruled ? ` Ruled out: ${ruled}.` : '')
    + ' Work it through the phenotrace tools. Decide yourself which steps the graph needs: map the words to HPO terms,'
    + ' rank, look at the IS_A paths behind the leading scores, and use the graph to find which unreported finding would'
    + ' change the order. Test it with what_if. Then tell me the one finding you would want the case report to settle,'
    + ' and why, citing the paths and scores you used.';
}

type Req = { jsonrpc?: string; id?: number | string | null; method?: unknown; params?: Json };

function handle(handlers: Handlers, req: Req): void {
  const { id, method, params } = req;
  if (id === undefined) return; // notifications (e.g. notifications/initialized) need no reply
  if (typeof method !== 'string' || req.jsonrpc !== '2.0') {
    send({ id, error: { code: -32600, message: 'Invalid request' } });
    return;
  }
  if (method === 'initialize') {
    const asked = String(params?.protocolVersion ?? '');
    const protocolVersion = PROTOCOLS.includes(asked) ? asked : PROTOCOLS[0];
    send({ id, result: {
      protocolVersion, capabilities: { tools: {}, prompts: {} },
      serverInfo: { name: 'phenotrace', version: '1.1.0' }, instructions: INSTRUCTIONS,
    } });
  } else if (method === 'prompts/list') {
    send({ id, result: { prompts: [PROMPT] } });
  } else if (method === 'prompts/get') {
    if (params?.name !== PROMPT.name) {
      send({ id, error: { code: -32602, message: `Unknown prompt: ${String(params?.name)}` } });
      return;
    }
    const args = (params?.arguments ?? {}) as Json;
    send({ id, result: { description: PROMPT.description, messages: [{ role: 'user', content: { type: 'text', text: promptText(args) } }] } });
  } else if (method === 'tools/list') {
    send({ id, result: { tools: TOOLS } });
  } else if (method === 'ping') {
    send({ id, result: {} });
  } else if (method === 'tools/call') {
    const name = String(params?.name ?? '');
    const fn = Object.hasOwn(handlers, name) ? handlers[name] : undefined;
    if (!fn) {
      send({ id, error: { code: -32602, message: `Unknown tool: ${name}` } });
      return;
    }
    try {
      const out = fn((params?.arguments ?? {}) as Json);
      send({ id, result: { content: [{ type: 'text', text: JSON.stringify(out, null, 1) }], structuredContent: out } });
    } catch (e) {
      if (isWasmTrap(e)) throw e; // the handle is dead: let main() exit so the client restarts the server
      // Tool errors go back to the agent as a result it can read and correct, not as a protocol failure.
      send({ id, result: { isError: true, content: [{ type: 'text', text: e instanceof Error ? e.message : String(e) }] } });
    }
  } else {
    send({ id, error: { code: -32601, message: `Method not found: ${method}` } });
  }
}

async function main(): Promise<void> {
  const { engine, db, ms } = await bootNode();
  process.stderr.write(`phenotrace-mcp: Relate graph seeded in ${Math.round(ms)} ms\n`);
  const handlers = makeHandlers(engine, (q, p, o) => {
    if (classify(db, q, p) !== 'r') throw new Error('Only read queries are allowed (Relate classify must return r).');
    // Cap rows inside the engine (not after materialising them) and use a short statement timeout.
    const query = o?.limitRows ? `CALL { ${q} } RETURN * LIMIT ${o.limitRows}` : q;
    db.setStatementTimeout(QUERY_MS);
    try {
      return rows<Json>(db, query, p, { readOnly: true });
    } finally {
      db.setStatementTimeout(ENGINE_MS);
    }
  });
  const rl = createInterface({ input: process.stdin });
  rl.on('line', (line) => {
    if (!line.trim()) return;
    let req: unknown;
    try {
      req = JSON.parse(line);
    } catch {
      send({ id: null, error: { code: -32700, message: 'Parse error' } });
      return;
    }
    if (req === null || typeof req !== 'object' || Array.isArray(req)) {
      send({ id: null, error: { code: -32600, message: 'Invalid request (batches are not supported)' } });
      return;
    }
    const r = req as Req;
    try {
      handle(handlers, r);
    } catch (e) {
      if (isWasmTrap(e)) {
        process.stderr.write('phenotrace-mcp: the Relate engine trapped; exiting so the client can restart it\n');
        process.exit(1);
      }
      if (r.id !== undefined) send({ id: r.id, error: { code: -32603, message: e instanceof Error ? e.message : String(e) } });
    }
  });
}

main().catch((e: unknown) => {
  process.stderr.write(`phenotrace-mcp failed to start: ${e instanceof Error ? e.message : String(e)}\n`);
  process.exit(1);
});
