import type { Readable } from 'node:stream';
import {
  createClient,
  type ClickHouseClient,
  type Row,
} from '@clickhouse/client';
import type { ClickHouseConfig } from '../config';
import type { TradeQuery } from '../utils/trade-query.util';

// ClickHouse fills in placeholders such as `{market:String}` from `query_params`.
// The output column is `time` too, so the filters say `t.time` to use the stored one.
const TRADES_QUERY = `
  SELECT
    formatDateTime(t.time, '%Y-%m-%dT%H:%i:%S.%fZ', 'UTC') AS time,
    price,
    volume,
    side,
    order_type,
    trade_id
  FROM trades AS t
  WHERE market = {market:String}
    AND t.time >= toDateTime64({from:Date}, 6, 'UTC')
    AND t.time < toDateTime64({to:Date}, 6, 'UTC')
  ORDER BY market, t.time, trade_id
`;

export class TradeService {
  constructor(private clickHouse: ClickHouseClient) {}

  /**
   * Streams trades, oldest first. Each chunk is an array of rows, and `row.text`
   * is one trade as JSON:
   * `{"time":"2026-03-01T00:00:00.000000Z","price":65000.1,"volume":0.002,"side":"buy","order_type":"limit","trade_id":1}`
   *
   * Aborting `signal` cancels the query, even before ClickHouse sends the first row.
   */
  public streamTrades = async (
    { market, from, to }: TradeQuery,
    signal: AbortSignal,
  ): Promise<Readable> => {
    const result = await this.clickHouse.query({
      query: TRADES_QUERY,
      query_params: { market, from, to },
      format: 'JSONEachRow',
      abort_signal: signal,
    });

    return result.stream();
  };
}

/**
 * Returns `undefined` when ClickHouse is not configured, or when its URL is
 * invalid, such as `myhost:8443` without `https://`. The app can then still
 * start, and only `GET /trades` is unavailable.
 */
export function createTradeService(
  config: ClickHouseConfig | undefined,
): TradeService | undefined {
  if (!config) {
    return undefined;
  }

  try {
    return new TradeService(
      createClient({
        url: config.url,
        username: config.user,
        password: config.password,
      }),
    );
  } catch (error) {
    // Only the message is logged, because the full error can contain the URL.
    console.error(
      'GET /trades is unavailable, check CLICKHOUSE_URL:',
      error instanceof Error ? error.message : 'unknown error',
    );
    return undefined;
  }
}

/** Turns arrays of rows into text with one JSON row per line. */
export async function* toJsonLines(chunks: AsyncIterable<Row[]>) {
  for await (const rows of chunks) {
    yield rows.map((row) => `${row.text}\n`).join('');
  }
}
