import { AppError } from './app-error';

/** Markets loaded into the ClickHouse `trades` table. */
export const MARKETS = ['BTC/USD', 'ETH/USD', 'SOL/USD'] as const;

export type Market = (typeof MARKETS)[number];

export interface TradeQuery {
  market: Market;
  /** First day to include, such as `2026-03-01`. Days start at midnight UTC. */
  from: string;
  /** Day to stop before, such as `2026-04-01` to include all of March. */
  to: string;
}

// The ClickHouse `Date` type holds only these days.
const FIRST_DATE = '1970-01-01';
const LAST_DATE = '2149-06-06';

const isMarket = (value: unknown): value is Market =>
  MARKETS.some((market) => market === value);

/**
 * Accepts only real days written as `YYYY-MM-DD`. JavaScript turns `2026-02-30`
 * into `2026-03-02`, so the parsed date has to give back the same text.
 */
const isDate = (value: unknown): value is string => {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }
  const date = new Date(`${value}T00:00:00Z`);
  return (
    !Number.isNaN(date.getTime()) &&
    date.toISOString().startsWith(value) &&
    value >= FIRST_DATE &&
    value <= LAST_DATE
  );
};

/**
 * Checks the query string of `GET /trades` and throws a 400 error if it is invalid.
 * The values are `unknown` because Express parses `?from=a&from=b` into an array.
 */
export function parseTradeQuery(query: Record<string, unknown>): TradeQuery {
  const { market, from, to } = query;

  if (!isMarket(market)) {
    throw new AppError(`"market" must be one of: ${MARKETS.join(', ')}.`, 400);
  }
  if (!isDate(from) || !isDate(to)) {
    throw new AppError(
      '"from" and "to" must be valid dates, such as 2026-03-01.',
      400,
    );
  }
  // Dates written as YYYY-MM-DD sort correctly as text.
  if (from >= to) {
    throw new AppError('"from" must be before "to".', 400);
  }

  return { market, from, to };
}
