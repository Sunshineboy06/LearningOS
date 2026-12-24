import {
  makeSeededPage, Recorder, goHash, waitText, waitCompanion,
  clickText, setInput, dbRows, FAKE_LOG
} from './walk-lib.mjs';
import { sleep } from './cdp.mjs';
import { readFileSync, existsSync } from 'node:fs';

const RESET_URL = 'http://127.0.0.1:5531/__reset';
const LOG = FAKE_LOG;

function readLog() {
  if (!existsSync(LOG)) return [];
  const raw = readFileSync(LOG, 'utf8').trim();
  return raw ? raw.split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [];
}
async function resetLog() {
  await fetch(RESET_URL, { method: 'POST' });
}
async function waitIdle(page, timeout = 25000) {
  await page.waitFor(() => {
    const c = document.querySelector('.companion');
    if (!c) return false;
    const hasStop = [...c.querySelectorAll('button')].some((b) => b.innerText.trim() === '停止');
    return !hasStop && !c.querySelector('.tool-row.is-running');
  }, { timeout, interval: 80, label: 'turn idle' });
  await sleep(320);
}
async function assistantCount(page) {
  return await page.eval(`(async () => {
    const { db } = await import('/src/lib/db.ts');
    const rows = await db.chatMessages.toArray();
    return rows.filter((m) => m.role === 'assistant').length;
  })()`);
}
async function sendAndWait(page, text, expected = '', timeout = 25000) {
  const before = await assistantCount(page);
  await setInput(page, '[data-companion-input]', text);
  await clickText(page, '发送', { exact: true, wait: 100 });
  await page.waitFor(`() => {
    const c = document.querySelector('.companion');
    return Boolean(c && (c.innerText || '').includes(${JSON.stringify(text)}));
  }`, { timeout: 8000, interval: 60, label: 'turn started ' + text.slice(0, 14) });
  if (expected) {
    await waitCompanion(page, expected, { timeout });
  } else {
    const started = Date.now();
    let count = before;
    while (Date.now() - started < timeout) {
      try { count = await assistantCount(page); } catch {}
      if (count > before) break;
      await sleep(150);
    }
    if (count <= before) throw new Error(`no assistant reply persisted for: ${text}`);
  }
  await waitIdle(page, timeout);
}
async function snapshot(page) {
  return await page.eval(`(() => {
    const c = document.querySelector('.companion');
    if (!c) return null;
    return {
      text: c.innerText,
      cards: [...c.querySelectorAll('.study-card')].map((el) => el.innerText.replace(/\\s+/g, ' ').trim()),
      trail: [...c.querySelectorAll('.tool-row')].map((el) => ({
        cls: el.className,
        text: el.innerText.replace(/\\s+/g, ' ').trim(),
        state: el.querySelector('.tool-state')?.innerText.trim() || ''
      })),
      errors: [...c.querySelectorAll('.alert-error')].map((el) => el.innerText.replace(/\\s+/g, ' ').trim()),
      input: document.querySelector('[data-companion-input]')?.value || '',
      mathCount: c.querySelectorAll('math').length,
      sources: [...c.querySelectorAll('.source')].map((el) => el.innerText.replace(/\\s+/g, ' ').trim()),
      dialog: Boolean(document.querySelector('[role="dialog"]'))
    };
  })()`);
}
async function liveCounts(page) {
  const cards = await dbRows(page, 'flashcards');
  const notes = await dbRows(page, 'knowledgeNotes');
  const bank = await dbRows(page, 'questionBank');
  const sheets = await dbRows(page, 'examSheets');
  return {
    cards: cards.filter((x) => x.deletedAt === undefined).length,
    notes: notes.filter((x) => x.deletedAt === undefined).length,
    bank: bank.filter((x) => x.deletedAt === undefined).length,
    sheets: sheets.filter((x) => x.deletedAt === undefined).length
  };
}
function briefLogs(logs) {
  return JSON.stringify(logs.map((l) => ({
    cat: l.category,
    n: l.messageCount,
    calcMarker: l.hasCalcMarker,
    marker: l.hasMathBMarker,
    writeOk: l.hasHostWriteSuccess,
    fail: l.hasHostFailure
  })));
}
function countsEqual(a, b) {
  return a.cards === b.cards && a.notes === b.notes && a.bank === b.bank && a.sheets === b.sheets;
}

const rec = new Recorder();
const pages = [];

try {
  rec.begin('WR5', '第五轮正例：数学分析课堂明确跨课比较（比较高等数学 / 比较高数 / 对比 / 比较一下），模拟模型误发 search(高等数学)（1280×800）');

  const cases = [
    ['比较高等数学', '01-compare-highmath', '帮我比较高等数学讲义和本讲对极限的定义。'],
    ['比较高数', '02-compare-highmath-abbr', '帮我比较高数讲义和本讲对极限的定义。'],
    ['对比高等数学', '03-contrast-highmath', '帮我对比高等数学讲义和本讲对极限的定义。'],
    ['比较一下高等数学', '04-compare-yixia-highmath', '帮我比较一下高等数学讲义和本讲对极限的定义。']
  ];

  for (const [label, slug, text] of cases) {
    const page = await makeSeededPage({ width: 1280, height: 800 });
    pages.push(page);
    try {
      const d = page.data;
      await goHash(page, `/lessons/${d.lessonB}`, 700);
      await waitText(page, '第 1 讲 实数与邻域（合成）');
      await waitCompanion(page, 'AI 伴学');
      await resetLog();
      const before = await liveCounts(page);
      await sendAndWait(page, text, '比较来看，高等数学讲义');
      const logs = readLog();
      const snap = await snapshot(page);
      const after = await liveCounts(page);
      rec.check(`${label}：仅在授权后请求带高数私有标记`, logs.length >= 2 && logs[0].hasCalcMarker === false && logs.slice(1).some((l) => l.hasCalcMarker === true), briefLogs(logs));
      rec.check(`${label}：来源为跨课引用（高等数学），且无拒绝提示`, snap.sources.some((s) => s.includes('跨课引用') && s.includes('高等数学（合成）')) && !snap.text.includes('没有查其他课程'), JSON.stringify({ sources: snap.sources }));
      rec.check(`${label}：无持久化写入、无成功卡、无弹窗`, countsEqual(before, after) && snap.cards.length === 0 && !snap.dialog, JSON.stringify({ before, after, cards: snap.cards }));
      rec.check(`${label}：界面显示比较结论且无失败态`, snap.text.includes('比较来看，高等数学讲义') && !snap.trail.some((t) => t.cls.includes('is-failed')) && snap.errors.length === 0, JSON.stringify({ trail: snap.trail, errors: snap.errors }));
      await rec.shot(page, slug);
    } catch (e) {
      console.log(String(e));
      rec.check(`${label}：执行无异常`, false, e.stack || String(e));
      try { await rec.shot(page, slug + '-error'); } catch {}
    }
  }
  const allExceptions = pages.flatMap((p) => p.exceptions);
  rec.check('全部走查页面无未捕获异常', allExceptions.length === 0, allExceptions.join(' | ') || 'none');
  const noDialog = async (p) => !(await p.eval(`Boolean(document.querySelector('[role="dialog"]'))`));
  let dialogs = 0;
  for (const p of pages) if (!(await noDialog(p))) dialogs += 1;
  rec.check('全程未出现权限确认弹窗', dialogs === 0, `dialogs=${dialogs}`);
} catch (e) {
  console.log(String(e));
  rec.check('执行无异常', false, e.stack || String(e));
} finally {
  rec.finish('results-walk9-r5.json');
  for (const p of pages) await p.close();
  process.exit(0);
}
