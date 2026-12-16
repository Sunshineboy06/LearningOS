import { db } from '../db';
import { sha256Hex } from '../study-utils';
import { api, request } from './api';
import { mute } from './outbox';
import type { MigrationReport } from '../types';

export function binaryField(tbl: string) {
  return tbl === 'objects' ? 'blob' : tbl === 'materialBlobs' ? 'data' : undefined;
}
export const digest = sha256Hex;

export async function download(sha: string, signal?: AbortSignal) {
  if (!/^[0-9a-f]{64}$/.test(sha)) throw new Error('附件引用无效');
  const bytes = await (await request('/objects/'+sha,{cache:'no-store',signal})).arrayBuffer();
  if (await digest(bytes) !== sha) throw new Error('本地附件校验失败');
  return bytes;
}

export async function resolveBinary(tbl: string, key: string, data: ArrayBuffer) {
  if (!isReference(data)) return data;
  const field = binaryField(tbl)!;
  const bytes = await download(data.$blob);
  const table = db.table(tbl);
  await db.transaction('rw',table,async tx => {
    mute(tx);
    const row = await table.get(key);
    if (row?.[field]?.$blob === data.$blob) await table.put({ ...row, [field]:bytes });
  });
  return bytes;
}
function isReference(data: unknown): data is { $blob: string } {
  return !!data && typeof data === 'object' && '$blob' in data;
}

export async function upload(tbl: string, row: Record<string,unknown>, signal?: AbortSignal,
  stats?: MigrationReport['objects'], hashes?: Set<string>) {
  const field = binaryField(tbl);
  if (!field) return row;
  const value = row[field];
  if (isReference(value)) {
    hashes?.add(value.$blob);
    return row;
  }
  const bytes = value instanceof Blob ? await value.arrayBuffer() : value;
  if (!(bytes instanceof ArrayBuffer)) throw new Error('无法读取附件原件');
  const sha = await digest(bytes);
  const mime = String(row.mime ?? row.mimeType ?? '').split(';')[0].trim() || 'application/octet-stream';
  const kind = mime.startsWith('image/') ? 'images' : mime.startsWith('audio/') ? 'audio' : 'documents';
  const result = await api<{ deduplicated: boolean }>('/objects/'+sha+'?'+new URLSearchParams({ kind,mime }),
    { method:'PUT',body:bytes,signal });
  hashes?.add(sha);
  if (stats) {
    stats.files++;
    stats.bytes += bytes.byteLength;
    if (result.deduplicated) stats.deduplicated++;
  }
  return { ...row, [field]:{ $blob:sha } };
}
