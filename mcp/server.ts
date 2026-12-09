// PhenoTrace MCP server: lets an AI agent (Claude Code, Claude Desktop, any MCP client) work a rare-disease
// phenotype case through the same Relate engine, seed and Cypher the browser app runs. Research use only.
//
// Transport: MCP over stdio (newline-delimited JSON-RPC 2.0). No SDK dependency: the protocol surface used here
// is initialize, tools/list, tools/call and ping. Run:  node mcp/server.ts   (Node >= 22.6, after `make seed`).
import { createInterface } from 'node:readline';
import { bootNode } from '../apps/web/scripts/nodeEngine.ts';
import { classify, rows } from '../apps/web/src/worker/relateClient.ts';
import { TOOLS, makeHandlers, type Handlers } from './tools.ts';

const PROTOCOL = '2025-06-18';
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

function handle(handlers: Handlers, req: { id?: number | string; method?: string; params?: Json }): void {
  const { id, method, params } = req;
  if (id === undefined) return; // notifications (e.g. notifications/initialized) need no reply
  if (method === 'initialize') {
    send({ id, result: { protocolVersion: PROTOCOL, capabilities: { tools: {} }, serverInfo: { name: 'phenotrace', version: '1.0.0' }, instructions: INSTRUCTIONS } });
  } else if (method === 'tools/list') {
    send({ id, result: { tools: TOOLS } });
  } else if (method === 'ping') {
    send({ id, result: {} });
  } else if (method === 'tools/call') {
    const name = String(params?.name ?? '');
    const fn = handlers[name];
    if (!fn) {
      send({ id, error: { code: -32602, message: `Unknown tool: ${name}` } });
      return;
    }
    try {
      const out = fn((params?.arguments ?? {}) as Json);
      send({ id, result: { content: [{ type: 'text', text: JSON.stringify(out, null, 1) }], structuredContent: out } });
    } catch (e) {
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
  const handlers = makeHandlers(engine, (q, p) => {
    if (classify(db, q, p) !== 'r') throw new Error('Only read queries are allowed (Relate classify must return r).');
    return rows<Json>(db, q, p, { readOnly: true });
  });
  const rl = createInterface({ input: process.stdin });
  rl.on('line', (line) => {
    if (!line.trim()) return;
    try {
      handle(handlers, JSON.parse(line));
    } catch {
      send({ id: null, error: { code: -32700, message: 'Parse error' } });
    }
  });
}

main().catch((e: unknown) => {
  process.stderr.write(`phenotrace-mcp failed to start: ${e instanceof Error ? e.message : String(e)}\n`);
  process.exit(1);
});
