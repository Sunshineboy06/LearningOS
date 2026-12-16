// Shared by the app (src/lib/ai.ts) and the local server (vite.config.ts).
import corsProxyHosts from '../../shared/ai-proxy-hosts.json';

/**
 * Remote AI services that reject the browser's CORS preflight. When the app is served from this
 * machine, requests to them go through the local server's `/ai-proxy/<host>` forwarder instead.
 */
export const CORS_PROXY_HOSTS = corsProxyHosts;

/** Free OpenAI-compatible option shown under the AI settings (书生·端砚, Shanghai AI Lab). */
export const FREE_AI = {
  name: '书生·端砚',
  signupUrl: 'https://internlm.intern-ai.org.cn/api/tokens',
  baseUrl: 'https://chat.intern-ai.org.cn/api/v1',
  model: 'intern-latest'
};
