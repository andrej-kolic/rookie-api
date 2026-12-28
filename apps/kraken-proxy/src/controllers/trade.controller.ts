import { pipeline } from 'node:stream/promises';
import type { Request, Response, NextFunction } from 'express';
import { toJsonLines, type TradeService } from '../services/trade.service';
import { AppError } from '../utils/app-error';
import { parseTradeQuery } from '../utils/trade-query.util';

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

      if (!this.tradeService) {
        throw new AppError('Trade history is not configured.', 503);
      }

      // When the browser leaves, close our ClickHouse connection to cancel the query.
      const disconnect = new AbortController();
      res.on('close', () => {
        disconnect.abort();
      });

      const trades = await this.tradeService.streamTrades(
        query,
        disconnect.signal,
      );

      res.type('application/x-ndjson');
      // Send rows from ClickHouse to the browser as they arrive. If ClickHouse fails
      // halfway, `pipeline` closes the browser's connection, so the browser can tell
      // that the data is incomplete.
      await pipeline(trades, toJsonLines, res, { signal: disconnect.signal });
    } catch (error) {
      // The connection is gone, so there is nobody to send an error to. The
      // ClickHouse client has already logged the error if the query failed.
      if (res.destroyed) {
        return;
      }
      next(error);
    }
  };
}
