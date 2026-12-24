import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import * as lib from '../../../../src/lib/index';

function contractFunctions(): Set<string> {
  const text = fs.readFileSync(path.resolve(process.cwd(), 'src/lib/contract.test.ts'), 'utf8');
  const block = /const FUNCTIONS = \[([\s\S]*?)\] as const;/.exec(text)?.[1] ?? '';
  return new Set([...block.matchAll(/'([^']+)'/g)].map((m) => m[1]));
}

describe('runtime public export scan', () => {
  it('lists function exports missing from contract FUNCTIONS', () => {
    const guarded = contractFunctions();
    const runtimeFunctions = Object.entries(lib as Record<string, unknown>)
      .filter(([, value]) => typeof value === 'function')
      .map(([name]) => name)
      .sort();
    const missing = runtimeFunctions.filter((name) => !guarded.has(name));
    const extra = [...guarded].filter((name) => typeof (lib as Record<string, unknown>)[name] !== 'function').sort();
    const report = { totalRuntimeFunctions: runtimeFunctions.length, guarded: guarded.size, missing, extra };
    fs.mkdirSync(path.resolve(process.cwd(), 'docs/reports/personal-agent-234-DeepSeek-rework-r3/logs'), { recursive: true });
    fs.writeFileSync(
      path.resolve(process.cwd(), 'docs/reports/personal-agent-234-DeepSeek-rework-r3/logs/runtime-exports.json'),
      `${JSON.stringify(report, null, 2)}\n`
    );
    console.log(`RUNTIME_FUNCTIONS=${runtimeFunctions.length} MISSING=${missing.length} EXTRA=${extra.length}`);
    console.log(JSON.stringify(missing));
    expect(Array.isArray(missing)).toBe(true);
  });
});