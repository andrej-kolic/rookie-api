import { AppError } from './app-error';

/** Markets loaded into the ClickHouse `trades` table. */
export const MARKETS = ['BTC/USD', 'ETH/USD', 'SOL/USD'] as const;

export type Market = (typeof MARKETS)[number];

export const DEFAULT_LIMIT = 10_000;
/**
 * AWS Lambda rejects responses over 6 MB. One trade takes about 150 bytes there,
 * including the `\` that Lambda puts before each `"`, so 20,000 trades are about 3 MB.
 */
export const MAX_LIMIT = 20_000;

/**
 * The place of one trade in the sorted table. It needs both values, because
 * several trades can have the same time.
 */
export interface TradePosition {
  /** Written like `TradePeriod.from`. */
  time: string;
  /** Text, because a ClickHouse `UInt64` can be too large for a JavaScript number. */
  tradeId: string;
}

/** The trades of one market in one period. */
export interface TradePeriod {
  market: Market;
  /** First moment to include, as ClickHouse reads it: `2026-03-01 00:00:00.000000`, in UTC. */
  from: string;
  /** Moment to stop before, such as `2026-04-01 00:00:00.000000` to include all of March. */
  to: string;
}

export interface TradeQuery extends TradePeriod {
  /** The most trades to return. */
  limit: number;
  /** Return the trades that follow this one, oldest first. Never set together with `before`. */
  after?: TradePosition;
  /** Return the trades that lead up to this one, newest first. */
  before?: TradePosition;
}

const FIRST_YEAR = 1970;
// ClickHouse stores times up to the year 2299.
const LAST_YEAR = 2299;
const MAX_TRADE_ID = 2n ** 64n - 1n;

const isMarket = (value: unknown): value is Market =>
  MARKETS.some((market) => market === value);

/**
 * Turns a day or a UTC time into the text that ClickHouse reads:
 * `2026-03-01` → `2026-03-01 00:00:00.000000`
 * `2026-03-01T14:30:00.5Z` → `2026-03-01 14:30:00.500000`
 *
 * Returns `undefined` for anything else, including days that do not exist.
 */
const parseTime = (value: unknown): string | undefined => {
  if (typeof value !== 'string') {
    return undefined;
  }
  const match =
    /^(\d{4}-\d{2}-\d{2})(?:T(\d{2}:\d{2}:\d{2})(?:\.(\d{1,6}))?Z)?$/.exec(
      value,
    );
  if (!match) {
    return undefined;
  }

  const [, day = '', time = '00:00:00', fraction = ''] = match;
  // JavaScript turns `2026-02-30` into `2026-03-02`, so the parsed time has to
  // give back the same text.
  const date = new Date(`${day}T${time}Z`);
  if (
    Number.isNaN(date.getTime()) ||
    !date.toISOString().startsWith(`${day}T${time}`) ||
    date.getUTCFullYear() < FIRST_YEAR ||
    date.getUTCFullYear() > LAST_YEAR
  ) {
    return undefined;
  }
  return `${day} ${time}.${fraction.padEnd(6, '0')}`;
};

/** Reads `limit`, which is text in a query string: `500` → 500. */
const parseLimit = (value: unknown): number => {
  if (value === undefined) {
    return DEFAULT_LIMIT;
  }
  const limit =
    typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : 0;
  if (limit < 1 || limit > MAX_LIMIT) {
    throw new AppError(
      `"limit" must be a whole number from 1 to ${MAX_LIMIT}.`,
      400,
    );
  }
  return limit;
};

/** Reads `after` or `before`: `2026-03-01T00:00:00.123456Z,42` is trade 42 at that time. */
const parsePosition = (
  name: 'after' | 'before',
  value: unknown,
): TradePosition | undefined => {
  if (value === undefined) {
    return undefined;
  }
  if (typeof value === 'string') {
    const [timeText, tradeId = '', ...rest] = value.split(',');
    const time = parseTime(timeText);
    if (
      time &&
      rest.length === 0 &&
      /^\d{1,20}$/.test(tradeId) &&
      BigInt(tradeId) <= MAX_TRADE_ID
    ) {
      return { time, tradeId };
    }
  }
  throw new AppError(
    `"${name}" must be the time and trade_id of a trade, such as 2026-03-01T00:00:00.123456Z,42.`,
    400,
  );
};

/**
 * Checks `market`, `from` and `to`, which `GET /trades` and `GET /trades/count`
 * share, and throws a 400 error if one is invalid. The values are `unknown`
 * because Express parses `?from=a&from=b` into an array.
 */
export function parseTradePeriod(query: Record<string, unknown>): TradePeriod {
  const { market } = query;

  if (!isMarket(market)) {
    throw new AppError(`"market" must be one of: ${MARKETS.join(', ')}.`, 400);
  }

  const from = parseTime(query.from);
  const to = parseTime(query.to);
  if (!from || !to) {
    throw new AppError(
      '"from" and "to" must be days or UTC times, such as 2026-03-01 or 2026-03-01T14:30:00Z.',
      400,
    );
  }
  // Times written this way sort correctly as text.
  if (from >= to) {
    throw new AppError('"from" must be before "to".', 400);
  }

  return { market, from, to };
}

/** Checks the query string of `GET /trades` and throws a 400 error if it is invalid. */
export function parseTradeQuery(query: Record<string, unknown>): TradeQuery {
  const period = parseTradePeriod(query);
  const limit = parseLimit(query.limit);
  const after = parsePosition('after', query.after);
  const before = parsePosition('before', query.before);
  if (after && before) {
    throw new AppError('Use either "after" or "before", not both.', 400);
  }

  return { ...period, limit, after, before };
}
