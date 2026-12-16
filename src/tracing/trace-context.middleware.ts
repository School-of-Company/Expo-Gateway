import type { NextFunction, Request, Response } from 'express';
import {
  createTraceContext,
  formatTraceparent,
  runWithTrace,
} from './trace-context';

/**
 * Gives every request a trace context for its log lines. A valid incoming
 * `traceparent` is joined, otherwise the trace starts here. The header is
 * replaced with the gateway's own span because http-proxy forwards
 * `req.headers`, so the upstream service joins the same trace as a child.
 * `tracestate` passes through unchanged for a joined trace and is removed
 * for a new one.
 * `X-Trace-Id` lets a client or operator find the request in the logs.
 */
export function traceContextMiddleware(
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  const context = createTraceContext(
    req.header('traceparent'),
    req.header('tracestate'),
  );
  req.headers.traceparent = formatTraceparent(context);
  if (context.tracestate === undefined) {
    delete req.headers.tracestate;
  }
  res.setHeader('X-Trace-Id', context.traceId);
  runWithTrace(context, next);
}
