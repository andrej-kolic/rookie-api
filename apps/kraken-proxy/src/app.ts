import express, { type Express } from 'express';
import cors from 'cors';
import { config } from './config';
import { AuthService } from './services/auth.service';
import { KrakenService } from './services/kraken.service';
import { createTradeService } from './services/trade.service';
import { KrakenController } from './controllers/kraken.controller';
import { TradeController } from './controllers/trade.controller';
import { authMiddleware } from './middleware/auth.middleware';
import { errorMiddleware } from './middleware/error.middleware';
import { rateLimitMiddleware } from './middleware/rate-limit.middleware';

interface LoginBody {
  apiKey: string;
  apiSecret: string;
}

const app: Express = express();
app.use(
  cors({
    // Lets the page read headers such as `Retry-After`.
    exposedHeaders: '*',
    // Browsers ask for permission before `GET /balance`. This lets them remember
    // the answer for a day instead of asking before every request.
    maxAge: 86_400,
  }),
);
app.use(express.json());

// 1. Instantiate Services
const authService = new AuthService();
const krakenService = new KrakenService();
const tradeService = createTradeService(config.clickhouse);

// 2. Instantiate Controllers with Injected Services
const krakenController = new KrakenController(krakenService);
const tradeController = new TradeController(tradeService);

// 3. Define Routes
app.post('/login', (req, res) => {
  const { apiKey, apiSecret } = req.body as LoginBody;
  const token = authService.createToken(apiKey, apiSecret);
  res.json({ token });
});

// Protected Routes using Middleware
const protectedAuth = authMiddleware(authService);

app.get('/', krakenController.getHello);

// eslint-disable-next-line @typescript-eslint/no-misused-promises
app.get('/trades', rateLimitMiddleware(120), tradeController.getTrades);
app.get(
  '/trades/count',
  rateLimitMiddleware(120),
  // eslint-disable-next-line @typescript-eslint/no-misused-promises
  tradeController.getTradeCount,
);

// eslint-disable-next-line @typescript-eslint/no-misused-promises
app.get('/ws-token', protectedAuth, krakenController.getWsToken);
// eslint-disable-next-line @typescript-eslint/no-misused-promises
app.get('/balance', protectedAuth, krakenController.getBalance);

// Error Handler Middleware
app.use(errorMiddleware);

export { app };
