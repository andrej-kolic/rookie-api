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

      const trades = await this.tradeService.streamTrades(query);

      res.type('application/x-ndjson');
      await pipeline(trades, toJsonLines, res);
    } catch (error) {
      next(error);
    }
  };
}
