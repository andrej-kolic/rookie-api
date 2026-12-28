import { AppError } from '../app-error';
import { DEFAULT_LIMIT, MAX_LIMIT, parseTradeQuery } from '../trade-query.util';

describe('parseTradeQuery', () => {
  const valid = { market: 'BTC/USD', from: '2026-03-01', to: '2026-04-01' };

  it('should return the market, the period and the default limit', () => {
    expect(parseTradeQuery({ ...valid, other: 'x' })).toEqual({
      market: 'BTC/USD',
      from: '2026-03-01 00:00:00.000000',
      to: '2026-04-01 00:00:00.000000',
      limit: DEFAULT_LIMIT,
    });
  });

  it('should accept times of day', () => {
    const query = parseTradeQuery({
      ...valid,
      from: '2026-03-15T14:00:00Z',
      to: '2026-03-15T14:00:00.5Z',
    });

    expect(query.from).toBe('2026-03-15 14:00:00.000000');
    expect(query.to).toBe('2026-03-15 14:00:00.500000');
  });

  it.each([1, MAX_LIMIT])('should accept the limit %d', (limit) => {
    expect(parseTradeQuery({ ...valid, limit: String(limit) }).limit).toBe(
      limit,
    );
  });

  it.each(['after', 'before'])('should read the position in %s', (name) => {
    expect(
      parseTradeQuery({ ...valid, [name]: '2026-03-01T00:00:00.123456Z,42' }),
    ).toHaveProperty(name, {
      time: '2026-03-01 00:00:00.123456',
      tradeId: '42',
    });
  });

  it.each([
    ['a missing market', { market: undefined }],
    ['an unknown market', { market: 'DOGE/USD' }],
    ['a repeated market', { market: ['BTC/USD', 'ETH/USD'] }],
    ['a missing date', { to: undefined }],
    ['a repeated date', { from: ['2026-03-01', '2026-03-02'] }],
    ['text that is not a date', { from: 'abc' }],
    ['a time without a time zone', { from: '2026-03-01T10:00:00' }],
    ['a time that does not exist', { from: '2026-03-01T24:00:00Z' }],
    ['more than microseconds', { from: '2026-03-01T10:00:00.1234567Z' }],
    ['a day that does not exist', { from: '2026-02-30' }],
    ['a month that does not exist', { from: '2026-13-01' }],
    ['a date too early for ClickHouse', { from: '1969-12-31' }],
    ['a date too late for ClickHouse', { to: '2300-01-01' }],
    ['an empty period', { to: '2026-03-01' }],
    ['a period that ends before it starts', { to: '2026-02-01' }],
    ['a limit of 0', { limit: '0' }],
    ['a negative limit', { limit: '-1' }],
    ['a limit that is not a whole number', { limit: '1.5' }],
    ['an empty limit', { limit: '' }],
    ['a limit above the maximum', { limit: String(MAX_LIMIT + 1) }],
    ['a position without a trade_id', { after: '2026-03-01T00:00:00Z' }],
    ['a position without a time', { after: '42' }],
    ['a position with an invalid trade_id', { before: '2026-03-01,x' }],
    ['a trade_id too large', { after: '2026-03-01,18446744073709551616' }],
    ['a position with extra text', { after: '2026-03-01,1,2' }],
    [
      'both after and before',
      { after: '2026-03-01,1', before: '2026-03-02,2' },
    ],
  ])('should throw a 400 error for %s', (_name, change) => {
    let error: unknown;
    try {
      parseTradeQuery({ ...valid, ...change });
    } catch (caught) {
      error = caught;
    }

    expect(error).toBeInstanceOf(AppError);
    expect(error).toHaveProperty('statusCode', 400);
  });
});
