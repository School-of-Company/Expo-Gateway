import {
  createTraceContext,
  currentTrace,
  formatTraceparent,
  parseTraceparent,
  runWithTrace,
} from './trace-context';

const TRACE_ID = '4bf92f3577b34da6a3ce929d0e0e4736';
const SPAN_ID = '00f067aa0ba902b7';

describe('trace context', () => {
  it('joins a valid traceparent with a new span id', () => {
    const context = createTraceContext(`00-${TRACE_ID}-${SPAN_ID}-01`);

    expect(context.traceId).toBe(TRACE_ID);
    expect(context.spanId).toMatch(/^[0-9a-f]{16}$/);
    expect(context.spanId).not.toBe(SPAN_ID);
    expect(context.sampled).toBe(true);
  });

  it('keeps the sampled flag', () => {
    expect(createTraceContext(`00-${TRACE_ID}-${SPAN_ID}-00`).sampled).toBe(
      false,
    );
  });

  it.each([
    undefined,
    '',
    'garbage',
    `01-${TRACE_ID}-${SPAN_ID}-01`,
    `00-${'0'.repeat(32)}-${SPAN_ID}-01`,
    `00-${TRACE_ID}-${'0'.repeat(16)}-01`,
    `00-${TRACE_ID.slice(1)}-${SPAN_ID}-01`,
  ])('starts a new trace for an invalid header (%s)', (header) => {
    expect(parseTraceparent(header)).toBeUndefined();
    expect(createTraceContext(header).traceId).toMatch(/^[0-9a-f]{32}$/);
  });

  it('accepts an uppercase header', () => {
    expect(
      parseTraceparent(`00-${TRACE_ID.toUpperCase()}-${SPAN_ID}-01`)?.traceId,
    ).toBe(TRACE_ID);
  });

  it('formats a traceparent header', () => {
    expect(
      formatTraceparent({ traceId: TRACE_ID, spanId: SPAN_ID, sampled: true }),
    ).toBe(`00-${TRACE_ID}-${SPAN_ID}-01`);
    expect(
      formatTraceparent({ traceId: TRACE_ID, spanId: SPAN_ID, sampled: false }),
    ).toBe(`00-${TRACE_ID}-${SPAN_ID}-00`);
  });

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
