import { makeSeededPage } from './walk-lib.mjs';

const page = await makeSeededPage({ width: 800, height: 600 });
try {
  const res = await page.eval(`(async () => {
    const a = await import('/src/lib/agent/authz.ts');
    const mk = (id, name) => ({ id, name, category: 'math', createdAt: 0, updatedAt: 0 });
    const A = mk('a', '高等数学（合成）');
    const B = mk('b', '数学分析（合成）');
    const out = {};
    const text = '帮我比较高等数学讲义和本讲对极限的定义。';
    out.swapOnlyB = a.authorizeCrossCourseTransmission({ rawUserContent: text, courseMap: new Map([['b', B]]) }, A);
    out.swapBoth = a.authorizeCrossCourseTransmission({ rawUserContent: text, courseMap: new Map([['a', A], ['b', B]]) }, A);
    out.origOnlyA = a.authorizeCrossCourseTransmission({ rawUserContent: '帮我比较数学分析讲义和本讲对极限的定义。', courseMap: new Map([['a', A]]) }, B);
    out.origBoth = a.authorizeCrossCourseTransmission({ rawUserContent: '帮我比较数学分析讲义和本讲对极限的定义。', courseMap: new Map([['a', A], ['b', B]]) }, B);
    out.text2 = a.authorizeCrossCourseTransmission({ rawUserContent: '帮我比较高等数学讲义和本讲对极限的定义。', courseMap: new Map([['b', B]]) }, A);
    return out;
  })()`);
  console.log(JSON.stringify(res, null, 2));
} finally {
  await page.close();
  process.exit(0);
}
