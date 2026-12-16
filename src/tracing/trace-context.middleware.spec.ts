import type { Request, Response } from 'express';
import { currentTrace, type TraceContext } from './trace-context';
import { traceContextMiddleware } from './trace-context.middleware';

const TRACE_ID = '4bf92f3577b34da6a3ce929d0e0e4736';
const SPAN_ID = '00f067aa0ba902b7';

function run(traceparent?: string, tracestate?: string) {
  const headers: Record<string, string | undefined> = {
    traceparent,
    tracestate,
  };
  const req = {
    headers,
    header: (name: string) => headers[name],
  } as unknown as Request;
  const setHeader = jest.fn();
  let seen: TraceContext | undefined;

  traceContextMiddleware(req, { setHeader } as unknown as Response, () => {
    seen = currentTrace();
  });

  return { forwarded: headers.traceparent, headers, setHeader, seen: seen! };
}

describe('traceContextMiddleware', () => {
  it('forwards the gateway span as the parent of an incoming trace', () => {
    const { forwarded, setHeader, seen } = run(`00-${TRACE_ID}-${SPAN_ID}-01`);

    expect(seen.traceId).toBe(TRACE_ID);
    expect(seen.spanId).not.toBe(SPAN_ID);
    expect(forwarded).toBe(`00-${TRACE_ID}-${seen.spanId}-01`);
    expect(setHeader).toHaveBeenCalledWith('X-Trace-Id', TRACE_ID);
  });

  it('forwards the tracestate of a joined trace unchanged', () => {
    const { headers } = run(
      `00-${TRACE_ID}-${SPAN_ID}-01`,
      'congo=t61rcWkgMzE',
    );

    expect(headers.tracestate).toBe('congo=t61rcWkgMzE');
  });

  it('removes the tracestate when it starts a new trace', () => {
    for (const header of [
      undefined,
      `00-${TRACE_ID.toUpperCase()}-${SPAN_ID}-01`,
    ]) {
      const { headers } = run(header, 'congo=t61rcWkgMzE');

      expect(headers).not.toHaveProperty('tracestate');
    }
  });

  it('starts a trace and forwards it when the header is missing or invalid', () => {
    for (const header of [undefined, 'garbage']) {
      const { forwarded, setHeader, seen } = run(header);

      expect(seen.traceId).toMatch(/^[0-9a-f]{32}$/);
      expect(forwarded).toBe(`00-${seen.traceId}-${seen.spanId}-01`);
      expect(setHeader).toHaveBeenCalledWith('X-Trace-Id', seen.traceId);
    }
  });
});
