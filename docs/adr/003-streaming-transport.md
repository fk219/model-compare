# ADR 003: POST + server-sent events for streaming

## Context

A battle takes seconds, and the original client showed a spinner until the judge finished. Token streaming makes the wait legible and proves the app is actually calling two models, not replaying a canned result.

The prompt can be up to 2,000 characters, so putting it in a query string is a poor fit. EventSource only supports GET and cannot send a JSON body.

## Decision

Use `POST /api/battle/stream` with `text/event-stream` and a small manual parser in the browser. Events are `start`, `token`, `corner`, `judge`, `done`, and `error`. A heartbeat comment is written every 15 seconds. The server disables buffering with `Cache-Control: no-transform`, `X-Accel-Buffering: no`, and compression's no-transform behaviour.

The JSON route remains. The client falls back to it if the stream fails before a verdict. The stream is not cached mid-flight; a cached bout is emitted as `start` + `done` immediately.

## Consequences

- The prompt stays in the body and the SSE connection carries only the response.
- The client needs a custom parser, but it is small and testable.
- A mid-stream provider failure cannot be retried without duplicating text; the stream sends an error and the client may retry the whole bout.
- The server persists only after the judge finishes. A disconnect skips the record.
