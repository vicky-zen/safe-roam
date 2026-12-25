import { createApiGatewayApp } from './app.js';

try {
  const gateway = createApiGatewayApp();
  gateway.start();
} catch (err) {
  process.stderr.write(
    `${JSON.stringify({
      timestamp: new Date().toISOString(),
      level: 'error',
      service: 'api-gateway',
      msg: 'Fatal startup error',
      error: err instanceof Error ? err.message : String(err),
    })}\n`
  );
  process.exit(1);
}

