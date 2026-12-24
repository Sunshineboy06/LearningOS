import base from '../../../vite.config';

// Isolated Vite server for the 319.1.0 acceptance walk: no external network, no user data.
export default {
  ...base,
  envDir: false,
  server: {},
  preview: {},
  plugins: [
    {
      name: 'beta-3191-isolated',
      enforce: 'pre',
      configureServer(server) {
        server.middlewares.use((req, res, next) => {
          const url = req.url || '';
          if (req.method === 'POST' && url !== '/local-ai/5711/v1/chat/completions') {
            console.log('blocked', req.method, url.split('?')[0]);
            res.statusCode = 403;
            res.end();
            return;
          }
          if (/^\/(gw|api)\//.test(url)) {
            console.log('blocked', req.method, url.split('?')[0]);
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
};
