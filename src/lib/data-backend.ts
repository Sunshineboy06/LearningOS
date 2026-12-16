import { isDesktopShell } from './desktop-env';
import { createSignal } from './events';
import { api, preference, selected, token } from './storage/api';
import type { DataBackendKind, DataBackendStatus, MigrationProgress, MigrationReport } from './types';

if (isDesktopShell()) {
  void import('./desktop').then((m) => m.initDesktopShell());
}

const changed = createSignal();
export const onDataBackendChanged = changed.subscribe;
export const LOCAL_SERVICE_PORT = 5181;

let status:DataBackendStatus = {kind:selected() === 'local-service' ? 'local-service' : 'indexeddb',serviceAvailable:false};
let probe:Promise<void> | undefined;
let checked = 0;
let retry: ReturnType<typeof setTimeout> | undefined;
function publish(update:Partial<DataBackendStatus>) {
  const next = {...status,...update};
  if (!next.hydration) delete next.hydration;
  if (JSON.stringify(next) === JSON.stringify(status)) return;
  status = next;
  changed.emit();
}

async function detect() {
  clearTimeout(retry);
  try {
    const health = await api<{ok:boolean;version:string;dataDir:string;migratedAt?:number;schema:number}>(
      '/health',{signal:AbortSignal.timeout(2500)});
    if (!health.ok || health.schema !== 1 || !health.version) throw new Error();
    publish({serviceAvailable:true,dataDir:health.dataDir ?? undefined,serviceVersion:health.version,migratedAt:health.migratedAt});
    if (token() && selected() !== 'indexeddb') await (await import('./storage/replicate')).connect(publish);
  } catch {
    publish({serviceAvailable:false});
    if (selected() === 'local-service' && !status.hydration) {
      // The small outbox is installed on database open. Delay the network module until online.
      retry = setTimeout(() => {
        if (selected() === 'local-service') void getDataBackendStatus();
      },10000);
    }
  }
}

if (typeof window !== 'undefined') {
  window.addEventListener('storage', event => {
    if (event.key !== preference) return;
    if (event.newValue === 'local-service') {
      checked = 0;
      void getDataBackendStatus();
    } else {
      void import('./storage/replicate').then(replica => replica.stop());
      publish({kind:'indexeddb',hydration:undefined});
    }
  });
}

export async function getDataBackendStatus(): Promise<DataBackendStatus> {
  if (!status.hydration && Date.now()-checked > 5000 && !probe) {
    checked = Date.now();
    probe = detect().finally(() => { probe = undefined; checked = Date.now(); });
  }
  if (!status.hydration) await probe;
  return status;
}

export interface MigrateOptions {
  signal?: AbortSignal;
  onProgress?: (p: MigrationProgress) => void;
}

export async function migrateToLocalService(opts: MigrateOptions = {}): Promise<MigrationReport> {
  opts.signal?.throwIfAborted();
  const report:MigrationReport = {ok:false,tables:{},objects:{files:0,deduplicated:0,bytes:0},
    startedAt:Date.now(),finishedAt:0};
  try {
    await probe;
    await (await import('./storage/replicate')).migrate(opts,report,publish);
  } catch (error) {
    if (opts.signal?.aborted) throw error;
    report.error = error instanceof Error && /[\u4e00-\u9fff]/.test(error.message) ?
      error.message : '迁移未完成，请检查本地服务和数据目录。';
  }
  report.finishedAt = Date.now();
  return report;
}

export async function setDataBackend(kind: DataBackendKind): Promise<DataBackendStatus> {
  await probe;
  const replica = await import('./storage/replicate');
  if (kind === 'indexeddb') {
    localStorage.setItem(preference,kind);
    replica.stop();
    publish({kind,hydration:undefined});
  } else {
    try { await replica.connect(publish,true); }
    catch { throw new Error('无法连接本地数据服务，请检查服务和当前页面地址。'); }
  }
  return status;
}

export async function serviceSearch(query:string) {
  if (!status.serviceAvailable || !token() || selected() === 'indexeddb') return [];
  return api<{tbl:string;id:string;snippet:string}[]>('/search?q='+encodeURIComponent(query)+'&limit=200',
    {signal:AbortSignal.timeout(1500)}).catch(() => []);
}
