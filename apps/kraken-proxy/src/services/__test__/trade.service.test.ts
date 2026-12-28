import { Readable } from 'node:stream';
import type { ClickHouseClient } from '@clickhouse/client';
import { TradeService } from '../trade.service';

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
