// Agent panel: the MCP server's tools (mcp/tools.ts), run in this tab against this tab's Relate graph.
// graph_query gets the same rules as mcp/server.ts: Relate classify must say read, rows are capped inside the
// engine, and a short statement timeout applies.
import { makeHandlers, type Handlers } from '../../../../mcp/tools.ts';
import type { Engine } from './engine.ts';
import { classify, rows, type RelateHandle } from './relateClient.ts';

const QUERY_MS = 1500;
type Json = Record<string, unknown>;

export function agentHandlers(engine: Engine, db: RelateHandle, engineMs: number): Handlers {
  return makeHandlers(engine, (q, p, o) => {
    if (classify(db, q, p) !== 'r') throw new Error('Only read queries are allowed (Relate classify must return r).');
    const query = o?.limitRows ? `CALL { ${q} } RETURN * LIMIT ${o.limitRows}` : q;
    db.setStatementTimeout(QUERY_MS);
    try {
      return rows<Json>(db, query, p, { readOnly: true });
    } finally {
      db.setStatementTimeout(engineMs);
    }
  });
}

/** Run one tool by name; unknown names and bad input come back as errors the model can read. */
export function runAgentTool(h: Handlers, name: string, input: unknown): Json {
  const fn = Object.hasOwn(h, name) ? h[name] : undefined;
  if (!fn) throw new Error(`Unknown tool ${name}`);
  const args = typeof input === 'object' && input !== null && !Array.isArray(input) ? (input as Json) : {};
  return fn(args);
}
