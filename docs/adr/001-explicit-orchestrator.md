# ADR 001: An explicit battle orchestrator instead of a graph

## Context

The original API used a LangGraph `StateGraph` with two nodes: generate both answers, then judge them. The graph worked, but every new requirement needed a new flat state field: per-corner latency, token counts, cost, retry attempts, and a streaming path. The graph did not expose token-level streaming, and the judge could share a model id with a fighter, which made model-keyed telemetry ambiguous.

## Decision

Replace the graph with an explicit orchestrator in `src/ai/arena.ts`. Both corners are launched with `Promise.all`; the judge runs after both settle. Each call returns its own `CallMetrics`, so timing and usage never rely on shared state keys.

The judge logic remains in its own module with the same schema and defensive JSON fallback. The graph dependency is removed.

## Consequences

- Per-call telemetry, retries, and breakers are straightforward.
- The battle flow is readable in one file instead of split across a schema and nodes.
- Streaming can reuse the same judge function while consuming provider token streams.
- We lose the graph as a visual artifact and a resume keyword. The architecture doc explains the trade-off; the project no longer claims LangGraph.
