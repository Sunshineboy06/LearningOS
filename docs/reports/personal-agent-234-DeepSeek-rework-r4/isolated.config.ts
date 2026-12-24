import base from '../../../vite.config'
export default {
  ...base,
  envDir: false,
  server: {},
  preview: {},
  plugins: [
    {
      name: 'deepseek-offline-only',
      enforce: 'pre',
      configureServer(server) {
        server.middlewares.use((req, res, next) => {
          if (req.method === 'POST' && req.url !== '/local-ai/5581/v1/chat/completions') {
            console.log('blocked', (req.url || '').split('?')[0]);
            res.statusCode = 403;
            res.end();
            return;
          }
          if (/^\/(gw|api)\//.test(req.url || '')) {
            res.statusCode = 404;
            res.end();
            return;
          }
          next();
        });
      }
    },
    ...base.plugins
  ]
}
