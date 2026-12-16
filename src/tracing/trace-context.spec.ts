import {
  createTraceContext,
  currentTrace,
  runWithTrace,
  traceHeaders,
} from './trace-context';

const TRACE_ID = '4bf92f3577b34da6a3ce929d0e0e4736';
const SPAN_ID = '00f067aa0ba902b7';
const TRACEPARENT = `00-${TRACE_ID}-${SPAN_ID}-01`;

describe('trace context', () => {
  it('joins a valid traceparent and sends its own span as the parent', () => {
    const span = createTraceContext({ traceparent: TRACEPARENT });

    expect(span.traceId).toBe(TRACE_ID);
    expect(span.spanId).toMatch(/^[0-9a-f]{16}$/);
    expect(span.spanId).not.toBe(SPAN_ID);
    expect(traceHeaders(span)).toEqual({
      traceparent: `00-${TRACE_ID}-${span.spanId}-01`,
    });
  });

  it('keeps the sampled flag and sends unknown flags as 0', () => {
    const notSampled = createTraceContext({
      traceparent: `00-${TRACE_ID}-${SPAN_ID}-00`,
    });
    const unknownFlags = createTraceContext({
      traceparent: `cc-${TRACE_ID}-${SPAN_ID}-ff-future`,
    });

    expect(traceHeaders(notSampled).traceparent).toMatch(/-00$/);
    expect(traceHeaders(unknownFlags).traceparent).toBe(
      `00-${TRACE_ID}-${unknownFlags.spanId}-01`,
    );
  });

  it('joins a traceparent with flags 03 (sampled + random) as sampled', () => {
    const span = createTraceContext({
      traceparent: `00-${TRACE_ID}-${SPAN_ID}-03`,
    });

    expect(span.traceId).toBe(TRACE_ID);
    expect(traceHeaders(span).traceparent).toBe(
      `00-${TRACE_ID}-${span.spanId}-01`,
    );
  });

  it('forwards the tracestate that came with a valid traceparent', () => {
    const span = createTraceContext({
      traceparent: TRACEPARENT,
      tracestate: 'congo=t61rcWkgMzE,rojo=00f067aa0ba902b7',
    });

    expect(traceHeaders(span).tracestate).toBe(
      'congo=t61rcWkgMzE,rojo=00f067aa0ba902b7',
    );
  });

  it.each([
    {},
    { traceparent: 'garbage', tracestate: 'congo=t61rcWkgMzE' },
    {
      traceparent: TRACEPARENT.toUpperCase(),
      tracestate: 'congo=t61rcWkgMzE',
    },
  ])(
    'starts a new trace and drops the tracestate for a missing or invalid traceparent (%o)',
    (headers) => {
      const span = createTraceContext(headers);
      const outgoing = traceHeaders(span);

      expect(span.traceId).toMatch(/^[0-9a-f]{32}$/);
      expect(span.traceId).not.toBe(TRACE_ID);
      expect(outgoing.traceparent).toBe(`00-${span.traceId}-${span.spanId}-01`);
      expect(outgoing).not.toHaveProperty('tracestate');
    },
  );

  it('exposes the trace only inside runWithTrace, across awaits', async () => {
    const context = createTraceContext();
    expect(currentTrace()).toBeUndefined();

    await runWithTrace(context, async () => {
      await Promise.resolve();
      expect(currentTrace()).toBe(context);
    });

    expect(currentTrace()).toBeUndefined();
  });
});
