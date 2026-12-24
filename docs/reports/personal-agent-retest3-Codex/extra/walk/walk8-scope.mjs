import {
  makeSeededPage, setViewport, Recorder, goHash, waitText, waitCompanion,
  clickText, setInput, companionText, dbRows, FAKE_LOG
} from './walk-lib.mjs';
import { sleep } from './cdp.mjs';
import { readFileSync, existsSync } from 'node:fs';

const LOG = FAKE_LOG;
function readLog() {
  if (!existsSync(LOG)) return [];
  const raw = readFileSync(LOG, 'utf8').trim();
  return raw ? raw.split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [];
}
async function resetLog() {
  await fetch('http://127.0.0.1:6098/__reset', { method: 'POST' });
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
async function sendAndWait(page, text, expected = '', timeout = 25000) {
  await setInput(page, '[data-companion-input]', text);
  await clickText(page, '发送', { exact: true, wait: 100 });
  await page.waitFor(`() => {
    const c = document.querySelector('.companion');
    return Boolean(c && (c.innerText || '').includes(${JSON.stringify(text)}));
  }`, { timeout: 8000, interval: 60, label: 'turn started ' + text.slice(0, 14) });
  if (expected) await waitCompanion(page, expected, { timeout });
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
const rec = new Recorder();
const pageA = await makeSeededPage({ width: 1280, height: 800 });
let pageB = null;
let pageC = null;

try {
  rec.begin('W8','跨课对象与文字取消')
  await goHash(pageA, '/lessons/'+pageA.data.lesson1,700)
  await waitCompanion(pageA,'AI 伴学')
  await resetLog()
  await sendAndWait(pageA,'数学分析明天考试，帮我对比高数讲义里的导数和微分。')
  const flags=readLog().map(l=>l.hasMathBMarker)
  rec.check('不发送数学分析资料',flags.length>0 && !flags.some(Boolean),JSON.stringify(flags))
  await rec.shot(pageA,'01-contrast')
  pageC = await makeSeededPage({ width: 1280, height: 800 });
  const dC = pageC.data;
  await goHash(pageC, `/exam/${dC.planE2}`, 700);
  await waitText(pageC, '多课程联考（合成）');
  await waitCompanion(pageC, '备考问答');
  await waitCompanion(pageC, '考点梳理默认只保存在本次备考', { timeout: 12000 });
  await sendAndWait(pageC, '请解释一下差商极限的定义。', '它来自差商极限的定义');
  const count=async()=> (await dbRows(pageC,'knowledgeNotes')).filter(n=>n.deletedAt===undefined).length
  const before=await count()
  await sendAndWait(pageC,'把刚才那段存成笔记','目标课程还不明确')
  rec.check('澄清前后数量不变',before===await count(),String(before))
  await sendAndWait(pageC,'先取消。数学分析明天考试。')
  const after=await count()
  rec.check('用户取消后不新增笔记',before===after,JSON.stringify({before,after}))
  await rec.shot(pageC,'02-cancel')
} catch(e){console.log(String(e));rec.check('执行无异常',false,String(e))}
finally{rec.finish('results-walk8.json');await pageA.close();if(pageC)await pageC.close();process.exit(0)}
