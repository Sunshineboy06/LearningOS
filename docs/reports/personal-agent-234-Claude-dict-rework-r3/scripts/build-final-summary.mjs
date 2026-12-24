import fs from 'node:fs';
import path from 'node:path';

const ev = path.join(process.cwd(), 'docs/reports/personal-agent-234-Claude-dict-rework-r3');
const readJson = (p) => JSON.parse(fs.readFileSync(path.join(ev, p), 'utf8'));
const full = readJson('dict/full-scan-claude.json');
const ledger = readJson('dict/ledger/audit-summary.json');
const audit = readJson('dict/independent-dict-summary.json');
const outdir = readJson('dict/build-outdir-check.json');
const taskab = readJson('dict/task-ab-checks.json');
const d2 = readJson('d2-independent.json');
const ui = readJson('ui-dictionary-report.json');
const seeds = fs.readFileSync(path.join(ev, 'dict/seeds-claude.txt'), 'utf8').trim().split(/\r?\n/);
const summary = {
  generatedAt: new Date().toISOString(),
  implementsScope: 'Claude Code window taking over ZCode R3 dictionary scope',
  base: {
    entries: full.entries,
    buildDate: full.meta.buildDate,
    rankLimit: full.meta.rankLimit,
    shardBytes: full.meta.baseShardBytes,
    totalBytes: full.meta.baseTotalBytes,
    maxShardBytes: full.meta.baseMaxShardBytes,
    budgetOk: full.meta.budgetOk,
    baseHashBad: full.meta.baseHashBad,
    metaSha256: full.meta.baseMetaSha256,
    rankedLines: full.meta.rankedLines,
    rankedSha256: full.meta.rankedSha256
  },
  ext: {
    version: full.meta.extVersion,
    entries: full.meta.extEntryCount,
    bytes: full.meta.extShardBytes,
    maxShardBytes: full.meta.extMaxShardBytes,
    extHashBad: full.meta.extHashBad
  },
  a6: full.a6,
  structure: full.structure,
  taskAB: {
    emptyEnPos: taskab.emptyEnPos,
    bareALeakCount: taskab.bareALeakCount,
    poslessLowerACount: taskab.poslessLowerACount,
    checksAllPass: taskab.checksAllPass,
    checkCount: taskab.checkCount
  },
  coverage: {
    hf: { reviewed: ledger.scopes.highFreq889.semantics.reviewed, pending: ledger.scopes.highFreq889.semantics.pending, total: 889 },
    books: { reviewed: ledger.scopes.wordbooks10180.semantics.reviewed, pending: ledger.scopes.wordbooks10180.semantics.pending, total: 10180 },
    full: { reviewed: ledger.scopes.fullDict58226.semantics.reviewed, pending: ledger.scopes.fullDict58226.semantics.pending, total: 58226 },
    hasRetainedVerified: audit.q01.hasRetainedVerified
  },
  independentAudit: {
    baseHashMismatches: audit.base.hashMismatches.length,
    extHashMismatches: audit.ext.hashMismatches.length,
    budgetOk: audit.base.budgetOk,
    maxShardOk: audit.base.maxShardOk,
    a6NonCurated: audit.a6.nonCuratedRelationsCount,
    a6Dangling: audit.a6.danglingTargetsCount,
    a6NegativeClean: audit.a6.allNegativeClean,
    a6PositivePresent: audit.a6.allPositivePresent,
    seeds: { blind60: seeds[0], j05: seeds[1] }
  },
  outDirCheck: { publicUnchanged: outdir.publicUnchanged, outTree: outdir.outTree, hasLicense: outdir.hasLicense, baseHashMetaOk: outdir.baseHashMetaOk, ms: outdir.ms },
  d2: { passed: d2.passed, total: d2.checks.length, errors: d2.errors.length },
  ui: { passed: ui.checks.filter((c) => c.pass).length, total: ui.checks.length, pageErrors: ui.pageErrors?.length ?? ui.pageErrors ?? null }
};
fs.writeFileSync(path.join(ev, 'dict/final-summary-claude.json'), JSON.stringify(summary, null, 2) + '\n');
console.log(JSON.stringify(summary, null, 2));