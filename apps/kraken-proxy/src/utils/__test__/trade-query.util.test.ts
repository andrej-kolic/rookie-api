import { AppError } from '../app-error';
import { parseTradeQuery } from '../trade-query.util';

describe('parseTradeQuery', () => {
  const valid = { market: 'BTC/USD', from: '2026-03-01', to: '2026-04-01' };

  it('should return the market and period when they are valid', () => {
    expect(parseTradeQuery({ ...valid, other: 'x' })).toEqual(valid);
  });

  it.each([
    ['a missing market', { market: undefined }],
    ['an unknown market', { market: 'DOGE/USD' }],
    ['a repeated market', { market: ['BTC/USD', 'ETH/USD'] }],
    ['a missing date', { to: undefined }],
    ['a repeated date', { from: ['2026-03-01', '2026-03-02'] }],
    ['text that is not a date', { from: 'abc' }],
    ['a date with a time', { from: '2026-03-01T10:00:00Z' }],
    ['a day that does not exist', { from: '2026-02-30' }],
    ['a month that does not exist', { from: '2026-13-01' }],
    ['a date too early for ClickHouse', { from: '1969-12-31' }],
    ['a date too late for ClickHouse', { to: '2149-06-07' }],
    ['an empty period', { to: '2026-03-01' }],
    ['a period that ends before it starts', { to: '2026-02-01' }],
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
