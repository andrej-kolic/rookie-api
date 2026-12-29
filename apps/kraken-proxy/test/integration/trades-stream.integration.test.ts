import http from 'node:http';
import type { AddressInfo } from 'node:net';
import {
  ClickHouseLogLevel,
  createClient,
  type ClickHouseClient,
} from '@clickhouse/client';
import express from 'express';
import { TradeController } from '../../src/controllers/trade.controller';
import { errorMiddleware } from '../../src/middleware/error.middleware';
import { TradeService } from '../../src/services/trade.service';

const PERIOD = '?market=BTC/USD&from=2026-03-01&to=2026-04-01';
const PATH = `/trades${PERIOD}`;
const COUNT_PATH = `/trades/count${PERIOD}`;
const ROW = '{"price":65000.1,"trade_id":1}\n';
const DONE = '{"done":true}\n';

const listen = async (server: http.Server) => {
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
};

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

// The real ClickHouse client talks to a fake ClickHouse server, so each test can
// decide when rows arrive and how the response ends.
describe('Integration Tests: GET /trades and GET /trades/count', () => {
  let answer: http.RequestListener;
  let clickHouseServer: http.Server;
  let apiServer: http.Server;
  let clickHouse: ClickHouseClient;
  let apiUrl: string;

  beforeEach(async () => {
    clickHouseServer = http.createServer((req, res) => {
      answer(req, res);
    });
    clickHouse = createClient({
      url: await listen(clickHouseServer),
      // Short enough to wait for in a test. The real limit is 55 s.
      request_timeout: 2_000,
      // Keeps the errors that these tests cause out of the test output.
      log: { level: ClickHouseLogLevel.OFF },
    });

    const controller = new TradeController(new TradeService(clickHouse));
    const app = express();
    // eslint-disable-next-line @typescript-eslint/no-misused-promises
    app.get('/trades', controller.getTrades);
    // eslint-disable-next-line @typescript-eslint/no-misused-promises
    app.get('/trades/count', controller.getTradeCount);
    app.use(errorMiddleware);
    apiServer = http.createServer(app);
    apiUrl = await listen(apiServer);
  });

  afterEach(async () => {
    await clickHouse.close();
    for (const server of [apiServer, clickHouseServer]) {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    }
  });

  /** Opens the request without reading the body. */
  const open = (path = PATH) =>
    new Promise<http.IncomingMessage>((resolve, reject) => {
      http.get(apiUrl + path, resolve).on('error', reject);
    });

  /** Reads the whole body, and rejects if the connection breaks before its end. */
  const read = async (response: http.IncomingMessage) => {
    let body = '';
    for await (const chunk of response) {
      body += String(chunk);
    }
    return body;
  };

  it('should send one JSON row per line and a last line that says it is complete', async () => {
    answer = (_req, res) => res.end(ROW.repeat(3));

    const response = await open();

    expect(response.statusCode).toBe(200);
    expect(await read(response)).toBe(ROW.repeat(3) + DONE);
  });

  it('should send the first rows before the query has finished', async () => {
    let finish: (() => void) | undefined;
    answer = (_req, res) => {
      res.write(ROW);
      finish = () => res.end(ROW);
    };

    const response = await open();
    const first = await new Promise((resolve) =>
      response.once('data', (chunk) => {
        resolve(String(chunk));
      }),
    );
    expect(first).toBe(ROW);

    finish?.();
    expect(await read(response)).toBe(ROW + DONE);
  });

  it('should stop reading from ClickHouse while the client is not reading', async () => {
    const chunk = ROW.repeat(2_000);
    const limit = 200_000_000;
    let sent = 0;
    answer = (_req, res) => {
      const send = () => {
        while (!res.destroyed && sent < limit) {
          sent += chunk.length;
          if (!res.write(chunk)) {
            res.once('drain', send);
            return;
          }
        }
      };
      send();
    };

    const response = await open();
    // Wait until the buffers on the way are full and nothing moves any more.
    let before = -1;
    while (before !== sent) {
      before = sent;
      await wait(300);
    }
    expect(sent).toBeLessThan(limit / 4);

    // Reading again makes the rows flow again.
    response.resume();
    await wait(300);
    expect(sent).toBeGreaterThan(before);
    response.destroy();
  });

  it('should close the ClickHouse connection when the client disconnects', async () => {
    const closed = new Promise<void>((resolve) => {
      answer = (_req, res) => {
        res.on('close', resolve);
        res.write(ROW);
      };
    });

    const response = await open();
    response.destroy();

    await closed;
  });

  it.each([
    ['17358731', '{"count":17358731}\n'],
    ['text', '{"count":"17358731"}\n'],
  ])(
    'should return the count as a number when ClickHouse sends it as %s',
    async (_name, row) => {
      answer = (_req, res) => res.end(row);

      const response = await open(COUNT_PATH);

      expect(response.statusCode).toBe(200);
      expect(await read(response)).toBe('{"count":17358731}');
    },
  );

  it.each([
    ['GET /trades', PATH],
    ['GET /trades/count', COUNT_PATH],
  ])(
    'should close the ClickHouse connection when the client leaves %s before the first row',
    async (_name, path) => {
      const closed = new Promise<void>((resolve) => {
        answer = (_req, res) => {
          res.on('close', resolve);
          request.destroy();
        };
      });

      // Destroying the request makes it emit an error, which is expected here.
      const request = http.get(apiUrl + path).on('error', jest.fn());

      await closed;
    },
  );

  it('should break the connection when ClickHouse reports an error halfway', async () => {
    // ClickHouse has already sent a 200 status by then, so it adds the error to
    // the body, marked with the tag from the header.
    const tag = 'abcdefghijklmnop';
    const message = 'Code: 241. DB::Exception: Memory limit exceeded.\n';
    answer = (_req, res) => {
      res.setHeader('X-ClickHouse-Exception-Tag', tag);
      res.write(ROW);
      setTimeout(() => {
        res.end(
          `\r\n__exception__\r\n${tag}\r\n${message}${message.length} ${tag}\r\n__exception__\r\n`,
        );
      }, 50);
    };

    const response = await open();

    expect(response.statusCode).toBe(200);
    await expect(read(response)).rejects.toThrow('aborted');
  });

  it('should break the connection when the ClickHouse connection breaks halfway', async () => {
    answer = (_req, res) => {
      res.write(ROW);
      setTimeout(() => res.destroy(), 50);
    };

    const response = await open();

    await expect(read(response)).rejects.toThrow('aborted');
  });

  it.each([
    ['GET /trades', PATH],
    ['GET /trades/count', COUNT_PATH],
  ])(
    'should return 503 for %s when ClickHouse does not answer in time',
    async (_name, path) => {
      answer = jest.fn();

      const response = await open(path);

      expect(response.statusCode).toBe(503);
      expect(await read(response)).toBe(
        '{"status":"error","message":"The database did not answer in time. Try again."}',
      );
      expect(answer).toHaveBeenCalledTimes(1);
    },
  );

  it.each<[string, http.RequestListener]>([
    [
      'the query fails before the first row',
      (_req, res) => {
        res.statusCode = 500;
        res.end('Code: 60. DB::Exception: Unknown table. (UNKNOWN_TABLE)');
      },
    ],
    [
      'the ClickHouse connection breaks before the first row',
      (_req, res) => res.destroy(),
    ],
  ])('should return the generic 500 when %s', async (_name, listener) => {
    const consoleError = jest.spyOn(console, 'error').mockImplementation();
    answer = listener;

    const response = await open();

    expect(response.statusCode).toBe(500);
    expect(await read(response)).toBe(
      '{"status":"error","message":"Something went very wrong!"}',
    );
    consoleError.mockRestore();
  });
});
