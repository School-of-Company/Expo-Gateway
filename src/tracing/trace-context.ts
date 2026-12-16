import { AsyncLocalStorage } from 'node:async_hooks';
import { randomBytes } from 'node:crypto';

/** W3C Trace Context values that follow one request through the gateway. */
export interface TraceContext {
  traceId: string;
  /** The gateway's own span id. Upstream calls receive it as their parent. */
  spanId: string;
  sampled: boolean;
  /** The `tracestate` of a joined trace, forwarded unchanged. Absent for a new trace. */
  tracestate?: string;
}

// Version 00 ends after four fields. A higher version may add `-` fields after the flags (W3C §3.2.4).
const TRACEPARENT_PATTERN =
  /^(?<version>[0-9a-f]{2})-(?<traceId>[0-9a-f]{32})-(?<spanId>[0-9a-f]{16})-(?<flags>[0-9a-f]{2})(?<rest>-.*)?$/;
const ZERO_TRACE_ID = '0'.repeat(32);
const ZERO_SPAN_ID = '0'.repeat(16);

const storage = new AsyncLocalStorage<TraceContext>();

/**
 * Parses an incoming `traceparent`. A malformed value (uppercase hex included), version `ff` or an
 * all-zero id gives `undefined`.
 */
export function parseTraceparent(
  header: string | undefined,
): { traceId: string; parentSpanId: string; sampled: boolean } | undefined {
  const match = TRACEPARENT_PATTERN.exec(header?.trim() ?? '');
  const { version, traceId, spanId, flags, rest } = match?.groups ?? {};
  if (
    traceId === undefined ||
    spanId === undefined ||
    flags === undefined ||
    traceId === ZERO_TRACE_ID ||
    spanId === ZERO_SPAN_ID ||
    version === 'ff' ||
    (version === '00' && rest !== undefined)
  ) {
    return undefined;
  }
  // The lowest bit of the flags is `sampled`.
  return {
    traceId,
    parentSpanId: spanId,
    sampled: Number.parseInt(flags.slice(-1), 16) % 2 === 1,
  };
}

/**
 * Joins a valid incoming trace and keeps its `tracestate`, or starts a new one and drops the
 * `tracestate`. The span id is always new.
 */
export function createTraceContext(
  traceparent?: string,
  tracestate?: string,
): TraceContext {
  const parsed = parseTraceparent(traceparent);
  return {
    traceId: parsed?.traceId ?? randomBytes(16).toString('hex'),
    spanId: randomBytes(8).toString('hex'),
    sampled: parsed?.sampled ?? true,
    // An empty list is accepted but not sent (SHOULD avoid sending).
    ...(parsed !== undefined &&
      tracestate !== undefined &&
      !/^[\s,]*$/.test(tracestate) && { tracestate }),
  };
}

/** The outgoing `traceparent` is always version 00 and carries only the sampled flag. */
export function formatTraceparent({
  traceId,
  spanId,
  sampled,
}: TraceContext): string {
  return `00-${traceId}-${spanId}-${sampled ? '01' : '00'}`;
}

export function runWithTrace<T>(context: TraceContext, callback: () => T): T {
  return storage.run(context, callback);
}

export function currentTrace(): TraceContext | undefined {
  return storage.getStore();
}
