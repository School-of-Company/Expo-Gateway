import type { NextFunction, Request, Response } from 'express';
import {
  createTraceContext,
  runWithTrace,
  traceHeaders,
} from './trace-context';

/**
 * Starts a new trace for every request. The gateway is the edge, so a client's
 * `traceparent` and `tracestate` are not trusted: a client could pick the
 * `traceId` or send `tracestate` to every service. Both headers are replaced
 * with the gateway's own span because http-proxy forwards `req.headers`, so
 * the upstream service joins the trace as a child.
 * `X-Trace-Id` lets a client or operator find the request in the logs.
 */
export function traceContextMiddleware(
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  const context = createTraceContext();
  delete req.headers.tracestate;
  Object.assign(req.headers, traceHeaders(context));
  res.setHeader('X-Trace-Id', context.traceId);
  runWithTrace(context, next);
}
