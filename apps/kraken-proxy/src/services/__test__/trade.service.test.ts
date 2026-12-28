import { Readable } from 'node:stream';
import type { ClickHouseClient } from '@clickhouse/client';
import type { TradeQuery } from '../../utils/trade-query.util';
import { createTradeService, TradeService } from '../trade.service';

describe('TradeService', () => {
  it.each(['after', 'before'])(
    'should pass the values as query parameters with %s, not in the SQL',
    async (name) => {
      const query = jest
        .fn()
        .mockResolvedValue({ stream: () => Readable.from([]) });
      const service = new TradeService({
        query,
      } as unknown as ClickHouseClient);
      const params: TradeQuery = {
        market: 'BTC/USD',
        from: '2026-03-01 00:00:00.000000',
        to: '2026-04-01 00:00:00.000000',
        limit: 2,
      };
      const position = { time: '2026-03-02 00:00:00.123456', tradeId: '42' };

      await service.streamTrades(
        { ...params, [name]: position },
        new AbortController().signal,
      );

      const [call] = query.mock.calls[0] as [
        { query: string; query_params: unknown },
      ];
      expect(call.query_params).toEqual({ ...params, ...position });
      expect(call.query).not.toContain('BTC/USD');
      expect(call.query).not.toContain('2026-');
    },
  );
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
