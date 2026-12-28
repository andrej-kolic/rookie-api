// This import must stay first. `config.ts` reads `process.env` as soon as it is
// imported, so a value such as `PORT=4000` in `.env` has to be loaded before then.
import 'dotenv/config';
import { app } from './app';
import { config } from './config';

app.listen(config.port, () => {
  console.log(`Rookie API listening at http://localhost:${config.port}`);
});
