import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { createMockApiMiddleware } from './mock-api';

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
    plugins: [react(), tailwindcss(), mockApiPlugin(!hasProxy)],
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
