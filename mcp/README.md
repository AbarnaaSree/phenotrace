<!-- Type: How-to Guide -->
# Use PhenoTrace from an AI agent (MCP)

- **Status:** Live
- **Last reviewed:** 2026-12-10

The MCP server gives an AI agent the same Relate graph, seed and Cypher that the browser app runs. The agent can map
plain words to HPO terms, rank Orphanet diseases, read each score's IS_A paths, pick the finding that best separates
the leaders, and test it inside a Relate transaction that is always rolled back.

**Research use only — not for diagnosis.**

## Prerequisites

- Node 22.6 or newer (the server runs TypeScript directly with `--experimental-strip-types`; no build step, no SDK
  dependency).
- A built seed: `make bootstrap data seed`.

## Connect Claude Code

The repository ships a project `.mcp.json`, so Claude Code started in the repository root finds the server:

```bash
cd phenotrace
claude
```

Approve the `phenotrace` server when Claude Code asks, then describe a case in plain words.

To run it headless with only these tools:

```bash
claude -p "Present: small lower jaw, hearing loss, abnormal thumbs. Ruled out: cleft palate. Rank and explain." \
  --mcp-config .mcp.json --strict-mcp-config --allowedTools "mcp__phenotrace__*"
```

## Connect another MCP client

Point the client at a stdio server whose command is `node` and whose argument is the absolute path of
`mcp/server.ts`. For Claude Desktop, add this to `claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "phenotrace": { "command": "node", "args": ["--experimental-strip-types", "/absolute/path/to/phenotrace/mcp/server.ts"] }
  }
}
```

## Tools

| Tool | What it does | Relate feature |
|---|---|---|
| `search_phenotypes` | Maps words to HPO terms | Full-text index over labels, synonyms and layperson terms |
| `rank_diseases` | Ranks diseases; returns contradictions instead when a ruled-out term is an ancestor of a present one | Cypher over `IS_A` ancestors and `HAS_PHENOTYPE` |
| `explain_score` | Per-finding `IS_A` path, contribution and penalties, with a replay check | Path traversal |
| `findings_to_check` | Per leading disease, the annotated findings that would raise it over the others | Read-only Cypher |
| `what_if` | Flips findings, re-ranks, rolls back, returns both ranking hashes | `begin` / `rollback` transaction |
| `graph_query` | Any read-only Cypher; at most 50 rows and 1.5 s | `classify` refuses anything that is not a read |

The server also offers one prompt, `work_case` (in Claude Code: `/mcp__phenotrace__work_case`), which asks the agent
to work a case through the graph and name the one finding that would change the order.

## Verify

```bash
make test-mcp
```

The test starts the server over stdio and drives it as a client: it lists the tools, calls every tool, checks that
`what_if` leaves an identical ranking hash, and checks that a write through `graph_query` is refused.

A recorded two-turn agent run (Claude Code, headless) is in [the agent transcript](../docs/agent/transcript.md).
