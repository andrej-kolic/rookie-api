import express from 'express';
import request from 'supertest';
import { errorMiddleware } from '../error.middleware';
import { rateLimitMiddleware } from '../rate-limit.middleware';

describe('rateLimitMiddleware', () => {
  it('should count visitors separately by the address from API Gateway', async () => {
    const app = express();
    app.get('/', rateLimitMiddleware(1), (_req, res) => res.send('ok'));
    app.use(errorMiddleware);
    const visit = async (sourceIp: string) => {
      const response = await request(app)
        .get('/')
        .set(
          'x-amzn-request-context',
          JSON.stringify({ identity: { sourceIp } }),
        );
      return response.status;
    };

    expect(await visit('203.0.113.7')).toBe(200);
    expect(await visit('203.0.113.7')).toBe(429);
    expect(await visit('203.0.113.8')).toBe(200);
  });

  it('should answer 429 and say when to retry once the limit is reached', async () => {
    const app = express();
    app.get('/', rateLimitMiddleware(2), (_req, res) => res.send('ok'));
    app.use(errorMiddleware);

    expect((await request(app).get('/')).status).toBe(200);
    expect((await request(app).get('/')).status).toBe(200);
    const refused = await request(app).get('/');

    expect(refused.status).toBe(429);
    expect(refused.headers).toHaveProperty('retry-after');
    expect(refused.body).toHaveProperty(
      'message',
      'Too many requests. Try again in a minute.',
    );
  });
});
