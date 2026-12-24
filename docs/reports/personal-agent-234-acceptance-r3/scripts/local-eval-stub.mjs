// Loopback-only OpenAI-compatible stub used to test real-mode mechanics without any external network.
import http from 'node:http';
import fs from 'node:fs';

const PORT = Number(process.env.LO_STUB_PORT || 5590);
const LOG = process.env.LO_STUB_LOG || 'docs/reports/personal-agent-234-acceptance-r3/logs/local-eval-stub-requests.log';
const DELAY_MS = Number(process.env.LO_STUB_DELAY_MS || 0);
const host = '127.0.0.1';
let count = 0;

const server = http.createServer((req, res) => {
  count++;
  const line = `${new Date().toISOString()} #${count} ${req.method} ${req.url}\n`;
  fs.appendFileSync(LOG, line);
  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'authorization, content-type'
    });
    res.end();
    return;
  }
  let body = '';
  req.on('data', (d) => { body += d; });
  req.on('end', () => {
    const respond = () => {
      res.writeHead(200, {
        'Content-Type': 'application/json',
        'Access-Control-Allow-Origin': '*'
      });
      res.end(JSON.stringify({
        id: 'local-stub',
        object: 'chat.completion',
        choices: [{ index: 0, message: { role: 'assistant', content: 'local stub reply' }, finish_reason: 'stop' }],
        usage: { prompt_tokens: 10, completion_tokens: 2, total_tokens: 12 }
      }));
    };
    if (DELAY_MS > 0) setTimeout(respond, DELAY_MS);
    else respond();
  });
});
server.listen(PORT, host, () => {
  fs.appendFileSync(LOG, `LISTEN ${host}:${PORT}\n`);
});