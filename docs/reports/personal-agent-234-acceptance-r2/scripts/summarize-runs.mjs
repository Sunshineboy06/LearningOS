import fs from 'node:fs';
import path from 'node:path';

const EV = 'docs/reports/personal-agent-234-acceptance-r2';
const out = { generatedAt: new Date().toISOString(), suites: [], grandTotalChecks: { total: 0, passed: 0, failed: 0 } };

function flattenChecks(raw) {
  if (Array.isArray(raw)) {
    const outItems = [];
    for (const r of raw) {
      const prefix = r.id || r.name || '';
      if (Array.isArray(r.checks) && r.checks.length) {
        for (const c of r.checks) {
          outItems.push({
            id: `[${prefix}] ${c.name || c.title || c.label || c.id || ''}`,
            pass: Boolean(c.pass),
            detail: c.detail || c.note || c.actual || ''
          });
        }
      } else {
        outItems.push({
          id: prefix,
          pass: Boolean(r.pass),
          detail: r.detail || r.note || r.error || ''
        });
      }
    }
    return outItems;
  }
  if (Array.isArray(raw.records)) {
    return raw.records.map((x) => ({
      id: x.id || x.name || '',
      pass: Boolean(x.pass),
      detail: x.actual || x.detail || ''
    }));
  }
  if (Array.isArray(raw.checks)) {
    return raw.checks.map((x) => ({
      id: x.name || x.id || '',
      pass: Boolean(x.pass),
      detail: x.detail || x.actual || ''
    }));
  }
  if (Array.isArray(raw.results)) {
    const outItems = [];
    for (const r of raw.results) {
      const prefix = r.id || r.name || '';
      if (Array.isArray(r.checks) && r.checks.length) {
        for (const c of r.checks) {
          outItems.push({
            id: `[${prefix}] ${c.name || c.title || c.id || ''}`,
            pass: Boolean(c.pass),
            detail: c.detail || c.note || c.actual || ''
          });
        }
      } else {
        outItems.push({
          id: prefix,
          pass: Boolean(r.pass),
          detail: r.detail || r.note || r.error || ''
        });
      }
    }
    return outItems;
  }
  if (Array.isArray(raw.steps)) {
    return raw.steps.map((x) => ({
      id: x.id || x.name || '',
      pass: Boolean(x.pass),
      detail: x.detail || ''
    }));
  }
  return null;
}

const files = fs.readdirSync(EV).filter((f) => f.endsWith('.json')).sort();
for (const f of files) {
  if (['snapshot-before.json', 'snapshot-after.json', 'all-runs-summary.json', 'walk-orchestrator-summary.json', 'eval-mock.json'].includes(f)) continue;
  const raw = JSON.parse(fs.readFileSync(path.join(EV, f), 'utf8'));
  const items = flattenChecks(raw);
  if (!items) {
    console.log('SKIP unrecognized shape:', f, Object.keys(raw));
    continue;
  }
  const passed = items.filter((x) => x.pass).length;
  const failed = items.filter((x) => !x.pass).length;
  out.suites.push({
    file: f,
    total: items.length,
    passed,
    failed,
    failedItems: items.filter((x) => !x.pass)
  });
  out.grandTotalChecks.total += items.length;
  out.grandTotalChecks.passed += passed;
  out.grandTotalChecks.failed += failed;
}

fs.writeFileSync(path.join(EV, 'all-runs-summary.json'), JSON.stringify(out, null, 2));
console.log('GRAND:', JSON.stringify(out.grandTotalChecks));
for (const s of out.suites) {
  console.log(`${s.failed ? 'FAIL' : 'PASS'} ${s.file}: ${s.passed}/${s.total} (failed=${s.failed})`);
  for (const fi of s.failedItems) {
    console.log(`   - ${fi.id} :: ${String(fi.detail).slice(0, 220)}`);
  }
}
