import { AsyncLocalStorage } from 'node:async_hooks';
import { randomBytes } from 'node:crypto';

/** W3C Trace Context values that follow one request through the gateway. */
export interface TraceContext {
  traceId: string;
  /** The gateway's own span id. Upstream calls receive it as their parent. */
  spanId: string;
  sampled: boolean;
}

const TRACEPARENT_PATTERN =
  /^00-(?<traceId>[0-9a-f]{32})-(?<spanId>[0-9a-f]{16})-(?<flags>[0-9a-f]{2})$/;
const ZERO_TRACE_ID = '0'.repeat(32);
const ZERO_SPAN_ID = '0'.repeat(16);

const storage = new AsyncLocalStorage<TraceContext>();

/** Parses an incoming `traceparent`. A malformed or all-zero value gives `undefined`. */
export function parseTraceparent(
  header: string | undefined,
): { traceId: string; parentSpanId: string; sampled: boolean } | undefined {
  const match = TRACEPARENT_PATTERN.exec(header?.trim().toLowerCase() ?? '');
  const { traceId, spanId, flags } = match?.groups ?? {};
  if (
    traceId === undefined ||
    spanId === undefined ||
    flags === undefined ||
    traceId === ZERO_TRACE_ID ||
    spanId === ZERO_SPAN_ID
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

/** Joins a valid incoming trace or starts a new one. The span id is always new. */
export function createTraceContext(traceparent?: string): TraceContext {
  const parsed = parseTraceparent(traceparent);
  return {
    traceId: parsed?.traceId ?? randomBytes(16).toString('hex'),
    spanId: randomBytes(8).toString('hex'),
    sampled: parsed?.sampled ?? true,
  };
}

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
