// Shared by the app (src/lib/ai.ts) and the local server (vite.config.ts).

/**
 * Remote AI services that reject the browser's CORS preflight. When the app is served from this
 * machine, requests to them go through the local server's `/ai-proxy/<host>` forwarder instead.
 */
export const CORS_PROXY_HOSTS = ['chat.intern-ai.org.cn', 'internlm-chat.intern-ai.org.cn'];

/** Free OpenAI-compatible option shown under the AI settings (书生·浦语, Shanghai AI Lab). */
export const FREE_AI = {
  name: '书生·浦语',
  signupUrl: 'https://internlm.intern-ai.org.cn/api/tokens',
  baseUrl: 'https://chat.intern-ai.org.cn/api/v1',
  model: 'intern-latest'
};
