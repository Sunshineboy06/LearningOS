import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { SITE_GROUPS } from '../../src/components/sites.ts';

const directory = resolve('scripts/.cache/verify-M6');
await mkdir(directory, { recursive: true });
async function probe(site) {
  const attempts = [];
  for (const method of ['HEAD', 'GET']) {
    try {
      const response = await fetch(site.url, { method, signal: AbortSignal.timeout(6500) });
      attempts.push({ method, status: response.status, finalUrl: response.url });
      await response.body?.cancel();
      if (response.ok) break;
    } catch (error) {
      attempts.push({ method, error: error.cause?.code ?? error.name });
    }
  }
  return { name: site.name, url: site.url, vpn: !!site.vpn, attempts };
}
const remaining = SITE_GROUPS.flatMap((group) => group.sites);
const results = [];
for (let i = 0; i < remaining.length; i += 6) results.push(...await Promise.all(remaining.slice(i, i + 6).map(probe)));
await writeFile(resolve(directory, 'links.json'), JSON.stringify(results, null, 2) + '\n');
console.log(JSON.stringify({ total: results.length, reached: results.filter((site) => site.attempts.some((a) => a.status >= 200 && a.status < 300)).length }));
