import type { NextFunction, Request, Response } from 'express';
import {
  createTraceContext,
  runWithTrace,
  traceHeaders,
} from './trace-context';

/**
 * Gives every request a trace context for its log lines. A valid incoming
 * `traceparent` is joined, otherwise the trace starts here. The trace headers
 * are replaced with the gateway's own span because http-proxy forwards
 * `req.headers`, so the upstream service joins the same trace as a child.
 * `tracestate` is kept for a joined trace and removed for a new one.
 * `X-Trace-Id` lets a client or operator find the request in the logs.
 */
export function traceContextMiddleware(
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  const context = createTraceContext(req.headers);
  delete req.headers.tracestate;
  Object.assign(req.headers, traceHeaders(context));
  res.setHeader('X-Trace-Id', context.traceId);
  runWithTrace(context, next);
}
