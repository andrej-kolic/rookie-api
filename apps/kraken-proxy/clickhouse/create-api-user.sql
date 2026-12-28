-- Creates the ClickHouse user that this API connects as. Run it once as an admin,
-- for example in the ClickHouse Cloud SQL console, after replacing <password>.
-- Never commit the real password: this repository is public.
--
-- The user can only read `default.trades`. `readonly = 1` also stops it from
-- changing settings: a query sent with `max_threads=3` fails with a READONLY error.
CREATE USER IF NOT EXISTS rookie_api
    IDENTIFIED WITH sha256_password BY '<password>'
    DEFAULT DATABASE default
    SETTINGS readonly = 1;

GRANT SELECT ON default.trades TO rookie_api;
