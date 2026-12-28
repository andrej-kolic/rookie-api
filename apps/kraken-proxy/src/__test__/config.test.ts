import { readClickHouseConfig } from '../config';

describe('readClickHouseConfig', () => {
  const env = {
    CLICKHOUSE_URL: 'https://example.com:8443',
    CLICKHOUSE_USER: 'rookie_api',
    CLICKHOUSE_PASSWORD: 'secret',
  };

  it('should return the login when all variables are set', () => {
    expect(readClickHouseConfig(env)).toEqual({
      url: 'https://example.com:8443',
      user: 'rookie_api',
      password: 'secret',
    });
  });

  it('should return undefined when no variables are set', () => {
    expect(readClickHouseConfig({})).toBeUndefined();
  });

  it.each(Object.keys(env))(
    'should return undefined when %s is empty',
    (name) => {
      expect(readClickHouseConfig({ ...env, [name]: '' })).toBeUndefined();
    },
  );
});
