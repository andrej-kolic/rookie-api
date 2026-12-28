// Set dummy env vars before any imports to prevent ts-kraken from crashing
// This is necessary because some libraries might validate env vars on import
if (!process.env.KRAKEN_API_KEY) {
  process.env.KRAKEN_API_KEY = 'dummy';
}
if (!process.env.KRAKEN_API_SECRET) {
  process.env.KRAKEN_API_SECRET = 'dummy';
}

// Import the Express app from the workspace package
// esbuild will bundle the TypeScript source directly
import { app } from '@repo/kraken-proxy';

// The Lambda Web Adapter sends each request to this port, see `templates/lambda.yaml`
const port = process.env.AWS_LWA_PORT ?? 8080;

app.listen(port, () => {
  console.log(`Rookie API listening on port ${port}`);
});
