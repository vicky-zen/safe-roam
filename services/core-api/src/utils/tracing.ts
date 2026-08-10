import { NodeSDK } from '@opentelemetry/sdk-node';
import { ExpressInstrumentation } from '@opentelemetry/instrumentation-express';
import { PgInstrumentation } from '@opentelemetry/instrumentation-pg';
import { logger } from './logger.js';

let sdk: NodeSDK | null = null;

export function initTracing(): void {
  if (sdk) return;

  sdk = new NodeSDK({
    instrumentations: [
      new ExpressInstrumentation(),
      new PgInstrumentation(),
    ],
  });

  try {
    sdk.start();
    logger.info('[tracing] ✅ OpenTelemetry tracing initialized successfully');
  } catch (error) {
    logger.error(error, '[tracing] ❌ Failed to start OpenTelemetry Node SDK');
  }

  process.on('SIGTERM', () => {
    sdk?.shutdown()
      .then(() => logger.info('[tracing] SDK shut down gracefully.'))
      .catch((err) => logger.error(err, '[tracing] Error shutting down SDK'))
      .finally(() => process.exit(0));
  });
}
