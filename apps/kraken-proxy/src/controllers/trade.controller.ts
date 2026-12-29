import { pipeline } from 'node:stream/promises';
import type { Request, Response, NextFunction } from 'express';
import { toJsonLines, type TradeService } from '../services/trade.service';
import { AppError } from '../utils/app-error';
import { parseTradePeriod, parseTradeQuery } from '../utils/trade-query.util';

/**
 * Returns a signal that aborts when the browser leaves, which closes our
 * ClickHouse connection and so cancels the query.
 */
const abortOnDisconnect = (res: Response): AbortSignal => {
  const disconnect = new AbortController();
  res.on('close', () => {
    disconnect.abort();
  });
  return disconnect.signal;
};

/** Passes the error on to the error middleware, unless the browser has left. */
const passError = (error: unknown, res: Response, next: NextFunction) => {
  // The connection is gone, so there is nobody to send an error to. The
  // ClickHouse client has already logged the error if the query failed.
  if (res.destroyed) {
    return;
  }
  next(error);
};

export class TradeController {
  /** `tradeService` is `undefined` when ClickHouse is not configured. */
  constructor(private tradeService: TradeService | undefined) {}

  public getTrades = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ) => {
    try {
      const query = parseTradeQuery(req.query);
      const tradeService = this.requireTradeService();
      const signal = abortOnDisconnect(res);
      const trades = await tradeService.streamTrades(query, signal);

      res.type('application/x-ndjson');
      // Send rows from ClickHouse to the browser as they arrive. If ClickHouse fails
      // halfway, `pipeline` closes the browser's connection, so the browser can tell
      // that the data is incomplete.
      await pipeline(trades, toJsonLines, res, { signal });
    } catch (error) {
      passError(error, res, next);
    }
  };

  /** Sends the number of trades in a period: `{"count":17358731}`. */
  public getTradeCount = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ) => {
    try {
      const period = parseTradePeriod(req.query);
      const tradeService = this.requireTradeService();
      const signal = abortOnDisconnect(res);

      res.json({ count: await tradeService.countTrades(period, signal) });
    } catch (error) {
      passError(error, res, next);
    }
  };

  private requireTradeService(): TradeService {
    if (!this.tradeService) {
      throw new AppError('Trade history is not configured.', 503);
    }
    return this.tradeService;
  }
}
