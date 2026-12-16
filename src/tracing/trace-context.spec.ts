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
    `00-${'0'.repeat(32)}-${SPAN_ID}-01`,
    `00-${TRACE_ID}-${'0'.repeat(16)}-01`,
    `00-${TRACE_ID.slice(1)}-${SPAN_ID}-01`,
    `00-${TRACE_ID.toUpperCase()}-${SPAN_ID}-01`,
    `00-${TRACE_ID}-${SPAN_ID}-01-extra`,
    `00-${TRACE_ID}-${SPAN_ID}-01.`,
    `ff-${TRACE_ID}-${SPAN_ID}-01`,
    `cc-${TRACE_ID}-${SPAN_ID}-01.extra`,
  ])('starts a new trace for an invalid header (%s)', (header) => {
    expect(parseTraceparent(header)).toBeUndefined();
    const context = createTraceContext(header);
    expect(context.traceId).toMatch(/^[0-9a-f]{32}$/);
    expect(context.traceId).not.toBe(TRACE_ID);
  });

  it.each([
    `01-${TRACE_ID}-${SPAN_ID}-01`,
    `cc-${TRACE_ID}-${SPAN_ID}-01`,
    `cc-${TRACE_ID}-${SPAN_ID}-01-what-the-future-will-be-like`,
  ])('joins a higher version (%s) by its first four fields', (header) => {
    expect(parseTraceparent(header)).toEqual({
      traceId: TRACE_ID,
      parentSpanId: SPAN_ID,
      sampled: true,
    });
  });

  it('drops unknown flags and always sends version 00', () => {
    const context = createTraceContext(`cc-${TRACE_ID}-${SPAN_ID}-ff-x`);

    expect(formatTraceparent(context)).toBe(
      `00-${TRACE_ID}-${context.spanId}-01`,
    );
  });

  it('keeps the tracestate of a valid traceparent unchanged', () => {
    const tracestate = 'congo=t61rcWkgMzE, rojo=00f067aa0ba902b7';

    expect(
      createTraceContext(`00-${TRACE_ID}-${SPAN_ID}-01`, tracestate).tracestate,
    ).toBe(tracestate);
  });

  it.each([
    ['traceparent is missing', undefined, 'congo=t61rcWkgMzE'],
    ['traceparent is invalid', 'garbage', 'congo=t61rcWkgMzE'],
    ['tracestate is empty', `00-${TRACE_ID}-${SPAN_ID}-01`, ' , '],
  ])('drops the tracestate when %s', (_case, traceparent, tracestate) => {
    expect(createTraceContext(traceparent, tracestate)).not.toHaveProperty(
      'tracestate',
    );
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
