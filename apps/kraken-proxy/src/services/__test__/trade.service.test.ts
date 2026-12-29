import { Readable } from 'node:stream';
import type { ClickHouseClient } from '@clickhouse/client';
import type { TradeQuery } from '../../utils/trade-query.util';
import { createTradeService, TradeService } from '../trade.service';

const params: TradeQuery = {
  market: 'BTC/USD',
  from: '2026-03-01 00:00:00.000000',
  to: '2026-04-01 00:00:00.000000',
  limit: 2,
};
const position = { time: '2026-03-02 00:00:00.123456', tradeId: '42' };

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

  it.each([
    ['oldest first without a position', {}, 'ASC'],
    ['oldest first with after', { after: position }, 'ASC'],
    ['newest first with before', { before: position }, 'DESC'],
  ])('should sort trades %s', async (_name, extra, direction) => {
    const query = jest
      .fn()
      .mockResolvedValue({ stream: () => Readable.from([]) });
    const service = new TradeService({ query } as unknown as ClickHouseClient);

    await service.streamTrades(
      { ...params, ...extra },
      new AbortController().signal,
    );

    const [call] = query.mock.calls[0] as [{ query: string }];
    // The last `ORDER BY` decides the order of the response.
    expect(call.query.slice(call.query.lastIndexOf('ORDER BY')).trim()).toBe(
      `ORDER BY t.time ${direction}, trade_id ${direction}`,
    );
  });
});

describe('TradeService.countTrades', () => {
  it('should pass the values as query parameters, not in the SQL', async () => {
    const query = jest
      .fn()
      .mockResolvedValue({ json: () => Promise.resolve([{ count: 5 }]) });
    const service = new TradeService({ query } as unknown as ClickHouseClient);

    await service.countTrades(params, new AbortController().signal);

    const [call] = query.mock.calls[0] as [
      { query: string; query_params: unknown },
    ];
    expect(call.query_params).toEqual({
      market: params.market,
      from: params.from,
      to: params.to,
    });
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
