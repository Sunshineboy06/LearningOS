import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import * as lib from '../../../../src/lib/index';

describe('contract export audit', () => {
  it('compares runtime function exports with FUNCTIONS guard list', () => {
    const contractSource = readFileSync(resolve(process.cwd(), 'src/lib/contract.test.ts'), 'utf8');
    const start = contractSource.indexOf('const FUNCTIONS = [');
    const end = contractSource.indexOf('] as const;', start);
    expect(start).toBeGreaterThanOrEqual(0);
    expect(end).toBeGreaterThan(start);
    const block = contractSource.slice(start, end);
    const listed = [...block.matchAll(/['"]([A-Za-z_$][\w$]*)['"]/g)].map((m) => m[1]);
    const listedSet = new Set(listed);
    const runtimeFunctions = Object.entries(lib as Record<string, unknown>)
      .filter(([, value]) => typeof value === 'function')
      .map(([key]) => key)
      .sort();
    const runtimeSet = new Set(runtimeFunctions);
    const missingExports = [...listedSet].filter((name) => !runtimeSet.has(name)).sort();
    const unguardedFunctions = runtimeFunctions.filter((name) => !listedSet.has(name));
    const report = {
      generatedAt: new Date().toISOString(),
      listedCount: listed.length,
      uniqueListedCount: listedSet.size,
      runtimeFunctionCount: runtimeFunctions.length,
      hasRetryEnglishCoachQuizGrade: listedSet.has('retryEnglishCoachQuizGrade') && runtimeSet.has('retryEnglishCoachQuizGrade'),
      missingExports,
      unguardedFunctions
    };
    mkdirSync(resolve(process.cwd(), 'docs/reports/personal-agent-234-DeepSeek-rework-r4/logs'), { recursive: true });
    writeFileSync(
      resolve(process.cwd(), 'docs/reports/personal-agent-234-DeepSeek-rework-r4/logs/contract-export-audit.json'),
      JSON.stringify(report, null, 2) + '\n'
    );
    console.log('CONTRACT_AUDIT', JSON.stringify(report));
    expect(missingExports).toEqual([]);
  });
});