import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Connect } from 'vite';
import { clientConfig } from './mock-api/store.ts';
import { MockPayloadTooLargeError, sendJson } from './mock-api/http.ts';
import { handlePqcRoutes } from './mock-api/routes/pqc.ts';
import { handleAuthAndCsrf } from './mock-api/routes/auth.ts';
import { handlePublicRoutes } from './mock-api/routes/public.ts';
import { handleAdminApiRequest } from './mock-api/routes/admin.ts';
import { handleCoreRoutes } from './mock-api/routes/core.ts';

// MOCKED — in-memory API layer for local development preview only.
// Never imported or bundled in production builds (enforced by vite.config.ts).
export function createMockApiMiddleware(): Connect.NextHandleFunction {
  return (req, res, next) => {
    const rawUrl = req.url ?? '';
    if (!rawUrl.startsWith('/api/') && rawUrl !== '/api') {
      next();
      return;
    }
    void handleApiRequest(req, res).catch((err) => {
      if (err instanceof MockPayloadTooLargeError) {
        sendJson(res, 413, { success: false, status: 413, message: err.message });
        return;
      }
      sendJson(res, 500, { success: false, status: 500, message: 'Internal server error' });
    });
  };
}

async function handleApiRequest(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const method = (req.method ?? 'GET').toUpperCase();
  const parsedUrl = new URL(req.url ?? '/', 'http://localhost');
  let pathname = parsedUrl.pathname;
  if (pathname.startsWith('/api/v1/')) pathname = pathname.slice('/api/v1'.length);
  else if (pathname.startsWith('/api/')) pathname = pathname.slice('/api'.length);

  if (method === 'GET' && pathname === '/config/client') {
    sendJson(res, 200, { success: true, status: 200, data: clientConfig });
    return;
  }

  if (await handlePqcRoutes(req, res, method, pathname, parsedUrl)) return;
  if (await handleAuthAndCsrf(req, res, method, pathname)) return;
  if (await handlePublicRoutes(req, res, method, pathname)) return;

  if (pathname === '/admin' || pathname.startsWith('/admin/')) {
    await handleAdminApiRequest(req, res, method, pathname, parsedUrl);
    return;
  }

  await handleCoreRoutes(req, res, method, pathname, parsedUrl);
}
