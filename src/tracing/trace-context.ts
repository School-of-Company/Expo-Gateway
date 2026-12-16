import { AsyncLocalStorage } from 'node:async_hooks';
import { randomBytes } from 'node:crypto';
import {
  defaultTextMapGetter,
  defaultTextMapSetter,
  ROOT_CONTEXT,
  type SpanContext,
  trace,
  TraceFlags,
} from '@opentelemetry/api';
import { W3CTraceContextPropagator } from '@opentelemetry/core';

// OpenTelemetry's W3C propagator parses and writes traceparent/tracestate. The SDK is not used.
const propagator = new W3CTraceContextPropagator();
const storage = new AsyncLocalStorage<SpanContext>();

/**
 * Creates the gateway's span from the incoming headers. A valid `traceparent`
 * is joined together with its `tracestate`, otherwise a new trace starts.
 * The span id is always new.
 */
export function createTraceContext(
  headers: Record<string, string | string[] | undefined> = {},
): SpanContext {
  const parent = trace.getSpanContext(
    propagator.extract(ROOT_CONTEXT, headers, defaultTextMapGetter),
  );
  return {
    traceId: parent?.traceId ?? randomBytes(16).toString('hex'),
    spanId: randomBytes(8).toString('hex'),
    // Keep only the sampled bit. Undefined flags go out as 0 (W3C trace-flags).
    traceFlags:
      parent === undefined || parent.traceFlags % 2 === 1
        ? TraceFlags.SAMPLED
        : TraceFlags.NONE,
    traceState: parent?.traceState,
  };
}

/** The `traceparent` (this span as the parent) and joined `tracestate` for an upstream call. */
export function traceHeaders(span: SpanContext): Record<string, string> {
  const headers: Record<string, string> = {};
  propagator.inject(
    trace.setSpanContext(ROOT_CONTEXT, span),
    headers,
    defaultTextMapSetter,
  );
  return headers;
}

export function runWithTrace<T>(context: SpanContext, callback: () => T): T {
  return storage.run(context, callback);
}

export function currentTrace(): SpanContext | undefined {
  return storage.getStore();
}
