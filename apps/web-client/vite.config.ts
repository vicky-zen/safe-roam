import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, loadEnv, type Connect, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { createMockApiMiddleware } from './mock-api';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ADMIN_DIST_DIR = path.resolve(__dirname, '../web-admin/dist/admin/browser');

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ico': 'image/x-icon',
  '.map': 'application/json; charset=utf-8',
};

function createAdminConsoleMiddleware(): Connect.NextHandleFunction {
  return (req, res, next) => {
    if (!fs.existsSync(ADMIN_DIST_DIR)) {
      next();
      return;
    }

    const rawUrl = req.url ?? '/';
    const pathname = new URL(rawUrl, 'http://localhost').pathname;

    // Serve root-referenced Admin public assets (e.g., /images/admin_login_command_... & /saferoam-logo.svg)
    if (pathname === '/saferoam-logo.svg' || pathname.startsWith('/images/')) {
      const candidate = path.resolve(ADMIN_DIST_DIR, `.${pathname}`);
      if (candidate.startsWith(ADMIN_DIST_DIR) && fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
        const ext = path.extname(candidate).toLowerCase();
        res.statusCode = 200;
        res.setHeader('Content-Type', MIME_TYPES[ext] ?? 'application/octet-stream');
        fs.createReadStream(candidate).pipe(res);
        return;
      }
    }

    if (pathname === '/admin') {
      res.statusCode = 302;
      res.setHeader('Location', '/admin/');
      res.end();
      return;
    }

    if (!pathname.startsWith('/admin/')) {
      next();
      return;
    }

    const subPath = pathname.slice('/admin/'.length);
    const resolvedFile = subPath ? path.resolve(ADMIN_DIST_DIR, subPath) : path.join(ADMIN_DIST_DIR, 'index.html');
    const safeFile =
      resolvedFile.startsWith(ADMIN_DIST_DIR) && fs.existsSync(resolvedFile) && fs.statSync(resolvedFile).isFile()
        ? resolvedFile
        : path.join(ADMIN_DIST_DIR, 'index.html');

    const ext = path.extname(safeFile).toLowerCase();
    res.statusCode = 200;
    res.setHeader('Content-Type', MIME_TYPES[ext] ?? 'application/octet-stream');
    fs.createReadStream(safeFile).pipe(res);
  };
}

function adminConsolePlugin(): Plugin {
  return {
    name: 'saferoam-admin-console',
    configureServer(server) {
      server.middlewares.use(createAdminConsoleMiddleware());
    },
    configurePreviewServer(server) {
      server.middlewares.use(createAdminConsoleMiddleware());
    },
  };
}

function mockApiPlugin(enabled: boolean): Plugin {
  return {
    name: 'saferoam-mock-api',
    configureServer(server) {
      if (enabled) server.middlewares.use(createMockApiMiddleware());
    },
    configurePreviewServer(server) {
      if (enabled) server.middlewares.use(createMockApiMiddleware());
    },
  };
}

export default defineConfig(({ mode }) => {
  const environment = loadEnv(mode, process.cwd(), '');
  const proxyTarget = environment.SAFEROAM_API_PROXY_TARGET;
  const hasProxy =
    /^https?:\/\//.test(proxyTarget ?? '') &&
    !(proxyTarget ?? '').includes('api.saferoam.app');

  return {
    plugins: [react(), tailwindcss(), adminConsolePlugin(), mockApiPlugin(!hasProxy)],
    server: {
      port: 3000,
      host: '0.0.0.0',
      allowedHosts: true,
      proxy: hasProxy ? {
        '/api': { target: proxyTarget, changeOrigin: true },
        '/socket.io': { target: proxyTarget, changeOrigin: true, ws: true },
      } : undefined,
    },
    preview: {
      port: 3000,
      host: '0.0.0.0',
      allowedHosts: true,
    },
  };
});
