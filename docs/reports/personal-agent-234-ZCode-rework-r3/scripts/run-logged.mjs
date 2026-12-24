import fs from 'node:fs';
import { spawnSync } from 'node:child_process';

const [logPath, ...parts] = process.argv.slice(2);
if (!logPath || !parts.length) throw new Error('usage: node run-logged.mjs <log> <command...>');
const r = spawnSync(parts.join(' '), { shell: true, cwd: process.cwd(), encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
fs.writeFileSync(logPath, `${r.stdout ?? ''}${r.stderr ?? ''}`, 'utf8');
console.log(`EXIT=${r.status ?? 'null'}`);
