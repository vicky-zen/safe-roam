import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig(({ mode }) => {
  const environment = loadEnv(mode, process.cwd(), '');
  const proxyTarget = environment.SAFEROAM_API_PROXY_TARGET;

  if (mode === 'development' && !/^https?:\/\//.test(proxyTarget ?? '')) {
    throw new Error('SAFEROAM_API_PROXY_TARGET must be configured in .env.local.');
  }

  return {
    plugins: [react(), tailwindcss()],
    server: {
      port: 5173,
      host: true,
      proxy: proxyTarget ? {
        '/api': { target: proxyTarget, changeOrigin: true },
        '/socket.io': { target: proxyTarget, changeOrigin: true, ws: true },
      } : undefined,
    },
  };
});
