// Shared by the app (src/lib/ai.ts) and the local server (vite.config.ts).
import corsProxyHosts from '../../shared/ai-proxy-hosts.json';

/**
 * Remote AI services that reject the browser's CORS preflight. When the app is served from this
 * machine, requests to them go through the local server's `/ai-proxy/<host>` forwarder instead.
 */
export const CORS_PROXY_HOSTS = corsProxyHosts;
