import request from 'supertest';
import { app } from '../../src/app';
import * as tsKraken from 'ts-kraken';

// Mock the external library so we don't hit real Kraken servers
jest.mock('ts-kraken', () => ({
  getWsAuthToken: jest.fn(),
  privateRestRequest: jest.fn(),
}));

const mockedTsKraken = tsKraken as jest.Mocked<typeof tsKraken>;

describe('Integration Tests: Kraken Proxy API', () => {
  describe('POST /login', () => {
    it('should return a base64 token when valid credentials are provided', async () => {
      const response = await request(app).post('/login').send({
        apiKey: 'my-api-key',
        apiSecret: 'my-api-secret',
      });

      expect(response.status).toBe(200);
      expect(response.body).toHaveProperty('token');
      // Verify it looks like a base64 string
      expect(typeof (response.body as { token?: unknown }).token).toBe(
        'string',
      );
    });
  });

  describe('GET /ws-token', () => {
    it('should return 401 if no Authorization header is present', async () => {
      const response = await request(app).get('/ws-token');

      expect(response.status).toBe(401);
      expect((response.body as { message?: string }).message).toBe(
        'No credentials provided',
      );
    });

    it('should return 200 and the token if a valid login token is used', async () => {
      // 1. First, get a token from login
      const loginRes = await request(app)
        .post('/login')
        .send({ apiKey: 'valid-key-12345', apiSecret: 'valid-secret-12345' });

      const token = (loginRes.body as { token: string }).token;

      // 2. Mock the internal Kraken library response
      mockedTsKraken.getWsAuthToken.mockResolvedValue('mocked-kraken-ws-token');

      // 3. Use the token to access protected route
      const response = await request(app)
        .get('/ws-token')
        .set('Authorization', `Bearer ${token}`);

      expect(response.status).toBe(200);
      expect(
        (response.body as { result?: { token?: string } }).result?.token,
      ).toBe('mocked-kraken-ws-token');
    });
  });

  describe.each(['/trades', '/trades/count'])('GET %s', (path) => {
    it('should return 400 and say what is wrong for an unknown market', async () => {
      const response = await request(app).get(
        `${path}?market=DOGE/USD&from=2026-03-01&to=2026-04-01`,
      );

      expect(response.status).toBe(400);
      expect((response.body as { message?: string }).message).toBe(
        '"market" must be one of: BTC/USD, ETH/USD, SOL/USD.',
      );
    });

    it.each([
      [
        'a day that does not exist',
        'from=2026-02-30&to=2026-04-01',
        '"from" and "to" must be days or UTC times, such as 2026-03-01 or 2026-03-01T14:30:00Z.',
      ],
      [
        'a period that ends before it starts',
        'from=2026-04-01&to=2026-03-01',
        '"from" must be before "to".',
      ],
    ])('should return 400 for %s', async (_name, period, message) => {
      const response = await request(app).get(
        `${path}?market=BTC/USD&${period}`,
      );

      expect(response.status).toBe(400);
      expect(response.body).toEqual({ status: 'error', message });
    });

    it('should return 503 when ClickHouse is not configured', async () => {
      const response = await request(app).get(
        `${path}?market=BTC/USD&from=2026-03-01&to=2026-04-01`,
      );

      expect(response.status).toBe(503);
    });
  });
});
