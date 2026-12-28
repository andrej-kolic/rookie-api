import { Readable } from 'node:stream';
import type { ClickHouseClient } from '@clickhouse/client';
import { createTradeService, TradeService } from '../trade.service';

describe('TradeService', () => {
  it('should pass the market and dates as query parameters, not in the SQL', async () => {
    const query = jest
      .fn()
      .mockResolvedValue({ stream: () => Readable.from([]) });
    const service = new TradeService({ query } as unknown as ClickHouseClient);
    const params = {
      market: 'BTC/USD' as const,
      from: '2026-03-01',
      to: '2026-04-01',
    };

    await service.streamTrades(params, new AbortController().signal);

    const [call] = query.mock.calls[0] as [
      { query: string; query_params: unknown },
    ];
    expect(call.query_params).toEqual(params);
    expect(call.query).not.toContain('BTC/USD');
    expect(call.query).not.toContain('2026-');
  });
});

describe('createTradeService', () => {
  const config = {
    url: 'https://example.com:8443',
    user: 'rookie_api',
    password: 'secret-password',
  };

  it('should create the service for a valid URL', () => {
    expect(createTradeService(config)).toBeInstanceOf(TradeService);
  });

  it('should return undefined when ClickHouse is not configured', () => {
    expect(createTradeService(undefined)).toBeUndefined();
  });

  it.each(['example.com:8443', 'example.com', 'ftp://example.com'])(
    'should log an error and return undefined for the invalid URL %s',
    (url) => {
      const consoleError = jest.spyOn(console, 'error').mockImplementation();

      expect(createTradeService({ ...config, url })).toBeUndefined();

      expect(consoleError).toHaveBeenCalledTimes(1);
      expect(JSON.stringify(consoleError.mock.calls)).not.toContain(
        config.password,
      );
      consoleError.mockRestore();
    },
  );
});
