import type { Readable } from 'node:stream';
import {
  createClient,
  type ClickHouseClient,
  type Row,
} from '@clickhouse/client';
import type { ClickHouseConfig } from '../config';
import { AppError } from '../utils/app-error';
import type { TradePeriod, TradeQuery } from '../utils/trade-query.util';

/** Selects the trades of one `TradePeriod`. */
const PERIOD_CONDITION = `market = {market:String}
      AND time >= {from:DateTime64(6, 'UTC')}
      AND time < {to:DateTime64(6, 'UTC')}`;

const COUNT_QUERY = `
  SELECT count() AS count
  FROM trades
  WHERE ${PERIOD_CONDITION}
`;

/**
 * Builds the SQL for one piece. ClickHouse fills in placeholders such as
 * `{market:String}` from `query_params`.
 *
 * For `after`, it adds a condition that skips everything up to that trade. The
 * time is compared on its own first, because the table is sorted by time, so
 * ClickHouse can jump there instead of reading the period from its start.
 *
 * For `before`, it reads backwards from that trade to find the closest ones, and
 * keeps that order. Before a trade at 14:00:00, the rows are 13:59:59, 13:59:58
 * and so on.
 */
const buildQuery = ({ after, before }: TradeQuery) => {
  const position = after ?? before;
  const compare = before ? '<' : '>';
  const direction = before ? 'DESC' : 'ASC';

  return `
  SELECT
    formatDateTime(t.time, '%Y-%m-%dT%H:%i:%S.%fZ', 'UTC') AS time,
    price,
    volume,
    side,
    order_type,
    trade_id
  FROM (
    SELECT *
    FROM trades
    WHERE ${PERIOD_CONDITION}
      ${
        position
          ? `AND time ${compare}= {time:DateTime64(6, 'UTC')}
      AND (time ${compare} {time:DateTime64(6, 'UTC')} OR trade_id ${compare} {tradeId:UInt64})`
          : ''
      }
    ORDER BY market ${direction}, time ${direction}, trade_id ${direction}
    LIMIT {limit:UInt32}
  ) AS t
  ORDER BY t.time ${direction}, trade_id ${direction}
`;
};

/**
 * Tells whether ClickHouse did not answer within `request_timeout`. The client
 * then throws a plain `Error` without a code or a class of its own, so its exact
 * message, `Timeout error.`, is the only way to recognize it.
 */
const isRequestTimeout = (error: unknown) =>
  error instanceof Error && error.message === 'Timeout error.';

/**
 * Turns the timeout of the ClickHouse client into a 503 `AppError`, whose message
 * the visitor gets to see. Returns any other error unchanged.
 */
const toVisibleError = (error: unknown) =>
  isRequestTimeout(error)
    ? new AppError('The database did not answer in time. Try again.', 503)
    : error;

export class TradeService {
  constructor(private clickHouse: ClickHouseClient) {}

  /**
   * Streams up to `limit` trades, newest first with `before` and oldest first
   * otherwise. Fewer than `limit` means that there are no more. To get the next
   * trades, pass the last one received as `before` or `after` again. Each chunk is
   * an array of rows, and `row.text` is one trade as JSON:
   * `{"time":"2026-03-01T00:00:00.000000Z","price":65000.1,"volume":0.002,"side":"buy","order_type":"limit","trade_id":1}`
   *
   * Aborting `signal` cancels the query, even before ClickHouse sends the first row.
   *
   * Throws a 503 `AppError` when ClickHouse does not answer in time.
   */
  public streamTrades = async (
    query: TradeQuery,
    signal: AbortSignal,
  ): Promise<Readable> => {
    const { market, from, to, limit } = query;
    try {
      const result = await this.clickHouse.query({
        query: buildQuery(query),
        query_params: {
          market,
          from,
          to,
          limit,
          ...(query.after ?? query.before),
        },
        format: 'JSONEachRow',
        abort_signal: signal,
      });

      return result.stream();
    } catch (error) {
      throw toVisibleError(error);
    }
  };

  /**
   * Counts all trades in the period, such as 17358731.
   *
   * Aborting `signal` cancels the query.
   *
   * Throws a 503 `AppError` when ClickHouse does not answer in time.
   */
  public countTrades = async (
    { market, from, to }: TradePeriod,
    signal: AbortSignal,
  ): Promise<number> => {
    try {
      const result = await this.clickHouse.query({
        query: COUNT_QUERY,
        query_params: { market, from, to },
        format: 'JSONEachRow',
        abort_signal: signal,
      });
      const [row] = await result.json<{ count: string | number }>();
      if (!row) {
        throw new Error('ClickHouse returned no count.');
      }

      // Depending on its settings, ClickHouse writes the count as `17358731` or as
      // `"17358731"`.
      return Number(row.count);
    } catch (error) {
      throw toVisibleError(error);
    }
  };
}

/**
 * Returns `undefined` when ClickHouse is not configured, or when its URL is
 * invalid, such as `myhost:8443` without `https://`. The app can then still
 * start, and only `GET /trades` and `GET /trades/count` are unavailable.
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
        // ClickHouse Cloud sleeps when nobody uses it, and waking up can take over
        // 20 s. This stays below the 60 s that AWS allows, so that a query that takes
        // too long still gets a proper error response.
        request_timeout: 55_000,
      }),
    );
  } catch (error) {
    // Only the message is logged, because the full error can contain the URL.
    console.error(
      'GET /trades and GET /trades/count are unavailable, check CLICKHOUSE_URL:',
      error instanceof Error ? error.message : 'unknown error',
    );
    return undefined;
  }
}

/**
 * Turns arrays of rows into text with one JSON row per line. The last line is
 * `{"done":true}`. When the stream breaks halfway on AWS, the client still sees a
 * complete 200 response, so a missing last line is how it can tell.
 */
export async function* toJsonLines(chunks: AsyncIterable<Row[]>) {
  for await (const rows of chunks) {
    yield rows.map((row) => `${row.text}\n`).join('');
  }
  yield '{"done":true}\n';
}
