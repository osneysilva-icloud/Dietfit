import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { processMetaCapiRequest } from './api/meta-capi.js';

function metaCapiDevMiddleware(env) {
  return {
    name: 'meta-capi-dev-middleware',
    configureServer(server) {
      server.middlewares.use('/api/meta-capi', (req, res, next) => {
        if (req.method === 'OPTIONS') {
          res.statusCode = 204;
          res.end();
          return;
        }

        if (req.method !== 'POST') {
          res.statusCode = 405;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ ok: false, error: 'Method Not Allowed' }));
          return;
        }

        let rawBody = '';
        req.on('data', (chunk) => {
          rawBody += chunk;
        });
        req.on('end', async () => {
          try {
            const body = rawBody ? JSON.parse(rawBody) : {};
            const { status, payload } = await processMetaCapiRequest({
              body,
              headers: req.headers,
              remoteAddress: req.socket?.remoteAddress,
              env: { ...process.env, ...env },
            });
            res.statusCode = status;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify(payload));
          } catch (err) {
            res.statusCode = 400;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ ok: false, error: err?.message || 'Invalid JSON' }));
          }
        });
      });
    },
  };
}

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => {
  // Carrega variáveis locais apenas no processo Node do Vite (não são expostas ao browser)
  const serverEnv = loadEnv(mode, process.cwd(), '');

  return {
    plugins: [react(), metaCapiDevMiddleware(serverEnv)],
    server: {
      port: 3000,
      open: false,
    },
  };
});
