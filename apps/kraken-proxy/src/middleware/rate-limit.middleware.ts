import type { Request } from 'express';
import { ipKeyGenerator, rateLimit } from 'express-rate-limit';
import { AppError } from '../utils/app-error';

/**
 * Returns the visitor's IP address. On AWS, every request reaches Express from the
 * Lambda Web Adapter on the same machine, so `req.ip` is always `127.0.0.1`. The
 * adapter puts the address that API Gateway saw into a header:
 * `x-amzn-request-context: {"identity":{"sourceIp":"203.0.113.7"},…}`
 */
const getVisitorIp = (req: Request): string => {
  const header = req.get('x-amzn-request-context');
  if (header) {
    const context = JSON.parse(header) as { identity?: { sourceIp?: string } };
    if (context.identity?.sourceIp) {
      return context.identity.sourceIp;
    }
  }
  return req.ip ?? '';
};

/**
 * Lets each visitor (IP address) make `limit` requests per minute, and answers
 * the rest with 429 and a `Retry-After` header.
 *
 * The counts are kept in memory. AWS runs up to 10 copies of the app, each with
 * its own counts, so there a visitor can get up to 10 times as many requests.
 */
export const rateLimitMiddleware = (limit: number) =>
  rateLimit({
    windowMs: 60_000,
    limit,
    standardHeaders: true,
    legacyHeaders: false,
    // An IPv6 visitor has many addresses, so this counts the whole block as one.
    keyGenerator: (req) => ipKeyGenerator(getVisitorIp(req)),
    // API Gateway also sends `X-Forwarded-For`, which is not used here. Without
    // this, the library logs a warning about it.
    validate: { xForwardedForHeader: false },
    handler: (_req, _res, next) => {
      next(new AppError('Too many requests. Try again in a minute.', 429));
    },
  });
