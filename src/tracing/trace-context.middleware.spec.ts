import type { Request, Response } from 'express';
import type { SpanContext } from '@opentelemetry/api';
import { currentTrace } from './trace-context';
import { traceContextMiddleware } from './trace-context.middleware';

const TRACE_ID = '4bf92f3577b34da6a3ce929d0e0e4736';
const SPAN_ID = '00f067aa0ba902b7';

function run(traceparent?: string, tracestate?: string) {
  const headers: Record<string, string | undefined> = {
    traceparent,
    tracestate,
  };
  const req = { headers } as unknown as Request;
  const setHeader = jest.fn();
  let seen: SpanContext | undefined;

  traceContextMiddleware(req, { setHeader } as unknown as Response, () => {
    seen = currentTrace();
  });

  return { forwarded: headers.traceparent, headers, setHeader, seen: seen! };
}

describe('traceContextMiddleware', () => {
  it('starts a new trace and forwards the gateway span as its parent', () => {
    for (const header of [undefined, 'garbage']) {
      const { forwarded, setHeader, seen } = run(header);

      expect(seen.traceId).toMatch(/^[0-9a-f]{32}$/);
      expect(forwarded).toBe(`00-${seen.traceId}-${seen.spanId}-01`);
      expect(setHeader).toHaveBeenCalledWith('X-Trace-Id', seen.traceId);
    }
  });

  it('ignores a valid client traceparent and starts a new trace', () => {
    const { forwarded, setHeader, seen } = run(`00-${TRACE_ID}-${SPAN_ID}-01`);

    expect(seen.traceId).not.toBe(TRACE_ID);
    expect(forwarded).toBe(`00-${seen.traceId}-${seen.spanId}-01`);
    expect(setHeader).toHaveBeenCalledWith('X-Trace-Id', seen.traceId);
  });

  it('does not forward a client tracestate', () => {
    const { headers } = run(
      `00-${TRACE_ID}-${SPAN_ID}-01`,
      'congo=t61rcWkgMzE',
    );

    expect(headers).not.toHaveProperty('tracestate');
  });
});
