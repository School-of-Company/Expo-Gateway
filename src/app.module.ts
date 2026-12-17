import { MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import type { ExecutionContext } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import {
  ThrottlerModule,
  ThrottlerGuard,
  normalizeIp,
} from '@nestjs/throttler';
import type { ThrottlerModuleOptions } from '@nestjs/throttler';
import type { Request } from 'express';
import {
  GatewayConfigModule,
  GATEWAY_CONFIG,
} from './config/gateway-config.module';
import type { GatewayConfig } from './bootstrap/gateway-config.types';
import { DEFAULT_RATE_LIMIT } from './config/gateway-config.defaults';
import { CorsMiddleware } from './cors/cors.middleware';
import { JwtAuthGuard } from './auth/jwt-auth.guard';
import { rateLimitClientIp } from './proxy/client-ip';
import { HttpAccessLogMiddleware } from './proxy/http-access-log.middleware';
import { MetricsModule } from './metrics/metrics.module';
import { ProxyModule } from './proxy/proxy.module';
import { DocsController } from './docs/docs.controller';
import { HealthController } from './health/health.controller';
import { traceContextMiddleware } from './tracing/trace-context.middleware';

@Module({
  imports: [
    GatewayConfigModule.forRoot(),
    MetricsModule,
    ThrottlerModule.forRootAsync({
      inject: [GATEWAY_CONFIG],
      useFactory: (config: GatewayConfig): ThrottlerModuleOptions => ({
        // Shared by every throttler below, so each budget counts the user
        // behind the BFF rather than the BFF's own (shared) IP.
        getTracker: (_req, context) =>
          normalizeIp(
            rateLimitClientIp(
              context.switchToHttp().getRequest<Request>(),
              config.bff?.token,
            ) ?? '',
          ),
        throttlers: [
          {
            ttl:
              (config.rateLimit?.ttlSeconds ?? DEFAULT_RATE_LIMIT.ttlSeconds) *
              1000,
            limit: config.rateLimit?.limit ?? DEFAULT_RATE_LIMIT.limit,
          },
          ...(config.rateLimit?.sms
            ? [
                {
                  name: 'sms',
                  ttl: config.rateLimit.sms.ttlSeconds * 1000,
                  limit: config.rateLimit.sms.limit,
                  skipIf: (context: ExecutionContext) => {
                    const { method, path } = context
                      .switchToHttp()
                      .getRequest<Request>();
                    // The /docs page loading /sms/v3/api-docs sends no SMS.
                    const isDocsFetch =
                      method === 'GET' &&
                      config.docs?.enabled === true &&
                      (config.docs.services ?? []).some((s) => s.url === path);
                    return (
                      (path !== '/sms' && !path.startsWith('/sms/')) ||
                      isDocsFetch
                    );
                  },
                },
              ]
            : []),
          ...(config.rateLimit?.survey
            ? [
                {
                  name: 'survey',
                  ttl: config.rateLimit.survey.ttlSeconds * 1000,
                  limit: config.rateLimit.survey.limit,
                  // Only submissions are budgeted: the survey page itself must
                  // keep loading for people queueing at a shared booth IP.
                  skipIf: (context: ExecutionContext) => {
                    const { method, path } = context
                      .switchToHttp()
                      .getRequest<Request>();
                    return (
                      method !== 'POST' ||
                      (path !== '/surveys/answer/public' &&
                        !path.startsWith('/surveys/answer/public/'))
                    );
                  },
                },
              ]
            : []),
          ...(config.rateLimit?.participantAuthCode
            ? [
                {
                  name: 'participantAuthCode',
                  ttl: config.rateLimit.participantAuthCode.ttlSeconds * 1000,
                  limit: config.rateLimit.participantAuthCode.limit,
                  // Each call sends an SMS. The per-phone-number limit lives in
                  // User Server (the gateway never reads bodies); this is per IP.
                  skipIf: (context: ExecutionContext) => {
                    const { method, path } = context
                      .switchToHttp()
                      .getRequest<Request>();
                    // Compare what the backend will route (`%63ode`, `code;x`).
                    let target = path;
                    try {
                      target = decodeURIComponent(path);
                    } catch {
                      // Undecodable: the proxy answers 404 without forwarding.
                    }
                    target = target.split(';')[0].replace(/\/+$/, '');
                    return (
                      method !== 'POST' || target !== '/participant-auth/code'
                    );
                  },
                },
              ]
            : []),
          ...(config.rateLimit?.signin
            ? [
                {
                  name: 'signin',
                  ttl: config.rateLimit.signin.ttlSeconds * 1000,
                  limit: config.rateLimit.signin.limit,
                  // Brute-force guard for login attempts, per IP. Only the
                  // login call is counted, not the rest of /auth.
                  skipIf: (context: ExecutionContext) => {
                    const { method, path } = context
                      .switchToHttp()
                      .getRequest<Request>();
                    // Compare what the backend will route (`%73ignin`, `signin;x`).
                    let target = path;
                    try {
                      target = decodeURIComponent(path);
                    } catch {
                      // Undecodable: the proxy answers 404 without forwarding.
                    }
                    target = target.split(';')[0].replace(/\/+$/, '');
                    return method !== 'POST' || target !== '/auth/signin';
                  },
                },
              ]
            : []),
        ],
      }),
    }),
    ProxyModule,
  ],
  controllers: [HealthController, DocsController],
  providers: [
    // Registration order matters: Throttler rejects abusive traffic before
    // spending CPU on RS256 verification in JwtAuthGuard.
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    CorsMiddleware,
    HttpAccessLogMiddleware,
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    // Middleware runs before guards, so preflights and foreign-origin writes
    // are settled before the throttler or JWT verification see them. The
    // access log goes first so those CORS answers (204/403) are logged too,
    // right after the trace context it reads.
    consumer
      .apply(traceContextMiddleware, HttpAccessLogMiddleware, CorsMiddleware)
      .forRoutes('{*splat}');
  }
}
