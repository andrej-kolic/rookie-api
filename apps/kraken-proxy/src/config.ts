export interface ClickHouseConfig {
  url: string;
  user: string;
  password: string;
}

/**
 * Reads the login of the user created by `clickhouse/create-api-user.sql`.
 *
 * Returns `undefined` unless all three variables have a value, so the app can
 * start without ClickHouse. An empty value counts as missing, because a `.env`
 * copied from `.env.example` contains `CLICKHOUSE_URL=`.
 */
export function readClickHouseConfig(
  env: NodeJS.ProcessEnv,
): ClickHouseConfig | undefined {
  const url = env.CLICKHOUSE_URL;
  const user = env.CLICKHOUSE_USER;
  const password = env.CLICKHOUSE_PASSWORD;

  return url && user && password ? { url, user, password } : undefined;
}

export const config = {
  port: process.env.PORT ?? 3000,

  // TODO: Warn if using default secret
  appSecret:
    process.env.APP_SECRET ??
    'dev-secret-do-not-use-in-prod-01234567890123456789012345678901',

  clickhouse: readClickHouseConfig(process.env),
};

console.log('Configuration Loaded');
