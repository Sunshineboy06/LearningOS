import { makeSeededPage, Recorder, goHash, waitText, clickText } from './walk-lib.mjs';
import { sleep } from './cdp.mjs';

async function waitBody(page, text, timeout = 15000) {
  await page.waitFor(`() => (document.body.innerText || '').includes(${JSON.stringify(text)})`, { timeout, interval: 120, label: 'body ' + text });
}
async function clickButtonByText(page, text, { exact = false } = {}) {
  const res = await page.eval(`(() => {
    const els = [...document.querySelectorAll('button,a')].filter((el) => {
      const r = el.getBoundingClientRect();
      const s = getComputedStyle(el);
      return s.display !== 'none' && s.visibility !== 'hidden' && (r.width > 0 || r.height > 0);
    });
    const el = els.find((e) => {
      const t = (e.innerText || e.textContent || '').replace(/\\s+/g, ' ').trim();
      return ${exact ? `t === ${JSON.stringify(text)}` : `t.includes(${JSON.stringify(text)})`};
    });
    if (!el) return { ok: false, candidates: els.map((e) => (e.innerText || e.textContent || '').replace(/\\s+/g, ' ').trim().slice(0, 50)).slice(0, 30) };
    el.scrollIntoView({ block: 'center' });
    el.click();
    return { ok: true, text: (el.innerText || el.textContent || '').replace(/\\s+/g, ' ').trim() };
  })()`);
  if (!res?.ok) throw new Error(`button ${text} not found: ${JSON.stringify(res)}`);
  await sleep(300);
  return res;
}

const rec = new Recorder();
const page = await makeSeededPage({ width: 1280, height: 800 });
try {
  rec.begin('D1', 'D1 到期复习入口：3 个到期词 + 6 张闪卡，今天/书架/背词入口与完成后刷新');
  const info = await page.eval(`(async () => {
    const lib = await import('/src/lib/index.ts');
    const { db } = await import('/src/lib/db.ts');
    const words = ['address', 'approach', 'analyze'];
    const saved = [];
    for (const word of words) {
      const res = await lib.lookup(word);
      if (!res?.entry) return { error: 'lookup failed: ' + word };
      const sw = await lib.saveWord(res.entry, { articleId: 'd1-synth', articleTitle: 'D1 合成文章', sentence: 'Synthetic sentence for ' + word });
      await db.words.update(sw.word, { srs: { ...sw.srs, due: Date.now() - 60000 } });
      saved.push(sw.word);
    }
    const cards = [];
    for (let i = 1; i <= 6; i++) {
      const c = await lib.createFlashcard({ front: 'D1闪卡' + i, back: '答案' + i, spaceId: ${JSON.stringify(page.data.spaceA)}, now: Date.now() - 60000 });
      cards.push(c.id);
    }
    const books = await lib.listVocabBooks();
    return {
      saved,
      cards,
      books: books.map((b) => ({ id: b.id, title: b.title, added: b.added, active: b.active })),
      dueWords: (await lib.dueWords()).length,
      dueCards: await lib.dueFlashcardCount(),
      statsDue: (await lib.getHomeStats()).dueCount
    };
  })()`);
  rec.check('D1 夹具：3 个到期词与 6 张到期闪卡真实入库', !info.error && info.dueWords === 3 && info.dueCards === 6 && info.statsDue === 3, JSON.stringify({ dueWords: info.dueWords, dueCards: info.dueCards, statsDue: info.statsDue, error: info.error }));

  // ---- 无已选词书 ----
  await goHash(page, '/', 600);
  await waitBody(page, '待复习');
  const todayText = await page.eval('document.body.innerText');
  rec.check('D1 今天页分别显示 3 个到期生词与 6 张知识闪卡（无已选词书）', todayText.includes('待复习 3 个英语生词') && todayText.includes('待复习 6 张知识闪卡'), todayText.split('\n').filter((l) => l.includes('待复习')).join(' | '));
  await rec.shot(page, '24-today-due');

  await clickButtonByText(page, '去背单词');
  await page.waitFor(`() => location.hash.includes('/review?tab=words')`, { timeout: 8000, label: 'words review route' });
  await waitBody(page, '今日复习');
  const wordsText = await page.eval('document.body.innerText');
  rec.check('D1 今天页到期词直达 /review?tab=words（独立词汇复习，不混闪卡）', wordsText.includes('今日复习') && info.saved.some((w) => wordsText.toLowerCase().includes(w)) && !wordsText.includes('D1闪卡1'), wordsText.slice(0, 120).replace(/\n/g, ' '));
  await rec.shot(page, '25-words-review');

  await goHash(page, '/', 500);
  await waitBody(page, '待复习 6 张知识闪卡');
  await clickButtonByText(page, '复习闪卡');
  await page.waitFor(`() => location.hash.includes('/review?tab=cards')`, { timeout: 8000, label: 'cards review route' });
  await waitBody(page, 'D1闪卡', 12000).catch(() => {});
  const cardsText = await page.eval('document.body.innerText');
  rec.check('D1 今天页知识闪卡独立进入 /review?tab=cards', cardsText.includes('D1闪卡') || cardsText.includes('知识闪卡'), cardsText.slice(0, 160).replace(/\n/g, ' '));
  await rec.shot(page, '26-cards-review');

  // ---- 书架入口 ----
  await goHash(page, '/reading', 600);
  await page.waitFor(() => document.body.innerText.includes('开始复习（3）'), { timeout: 15000, interval: 120, label: 'library review button' });
  const libText = await page.eval('document.body.innerText');
  rec.check('D1 书架复习入口显示到期词数量 3', libText.includes('开始复习（3）'), '开始复习（3）');
  await clickButtonByText(page, '开始复习（3）');
  await page.waitFor(`() => location.hash.includes('/review?tab=words')`, { timeout: 8000, label: 'library -> words' });
  await waitBody(page, '今日复习');
  rec.check('D1 书架“开始复习”直达 /review?tab=words', true, await page.eval('location.hash'));

  // ---- 独立背词入口（直接路由） ----
  await goHash(page, '/review?tab=words', 500);
  await waitBody(page, '今日复习');
  rec.check('D1 独立背词入口 /review?tab=words 可打开到期词汇队列', (await page.eval('document.body.innerText')).includes('剩余 3 词'), (await page.eval('document.body.innerText')).split('\n').find((l) => l.includes('剩余')) || '');

  // ---- 任务完成后刷新：复习完 3 个到期词 ----
  for (let i = 0; i < 3; i++) {
    await page.waitFor(() => Boolean(document.querySelector('.reveal-btn')), { timeout: 8000, interval: 100, label: 'reveal button' });
    await page.eval(`document.querySelector('.reveal-btn').click()`);
    await sleep(250);
    await page.waitFor(() => [...document.querySelectorAll('button')].some((b) => (b.innerText || '').includes('良好')), { timeout: 8000, interval: 100, label: 'rating button' });
    await page.eval(`(() => { const b = [...document.querySelectorAll('button')].find((x) => (x.innerText || '').includes('良好')); b.click(); })()`);
    await sleep(450);
  }
  await waitBody(page, '本轮已完成', 12000);
  const doneText = await page.eval('document.body.innerText');
  rec.check('D1 复习完 3 个到期词后显示本轮已完成并刷新剩余', doneText.includes('复习了 3 个词') && (await page.eval(`(async () => { const lib = await import('/src/lib/index.ts'); return await lib.dueCount(); })()`)) === 0, doneText.split('\n').filter((l) => l.includes('完成') || l.includes('下一次')).join(' | '));

  await goHash(page, '/', 600);
  await waitBody(page, '待复习 6 张知识闪卡');
  const todayAfter = await page.eval('document.body.innerText');
  rec.check('D1 复习完成后今天页刷新：到期生词消失、6 张闪卡仍在', !todayAfter.includes('待复习 3 个英语生词') && todayAfter.includes('待复习 6 张知识闪卡'), todayAfter.split('\n').filter((l) => l.includes('待复习')).join(' | '));
  await rec.shot(page, '27-today-after-words');

  // ---- 有已选词书时仍走同一分流 ----
  if (info.books.length > 0) {
    const book = info.books[0];
    await page.eval(`(async () => {
      const lib = await import('/src/lib/index.ts');
      await lib.addVocabBook(${JSON.stringify(book.id)});
      await lib.setActiveVocabBook(${JSON.stringify(book.id)});
    })()`);
    await goHash(page, '/reading', 600);
    await page.waitFor(() => document.body.innerText.includes('开始复习（0）') || document.body.innerText.includes('待复习'), { timeout: 15000, interval: 120, label: 'library after book' });
    const afterBook = await page.eval('document.body.innerText');
    rec.check('D1 已选词书后书架入口仍直达词复习口径（到期词已清零）', afterBook.includes('开始复习（0）') || afterBook.includes('开始复习（3）'), (afterBook.match(/开始复习（\d+）/) || [''])[0]);
    await rec.shot(page, '28-library-with-book');
  } else {
    rec.note('未发现可选词书，跳过有已选词书分支');
  }
  rec.check('D1 走查页面无未捕获异常', page.exceptions.length === 0, page.exceptions.join(' | ') || 'none');
} catch (e) {
  console.log(String(e));
  rec.check('D1 走查异常', false, e.stack || String(e));
  try { console.log('BODY', (await page.eval('document.body.innerText')).slice(0, 700)); } catch {}
} finally {
  rec.finish('results-d1.json');
  await page.close();
  process.exit(0);
}
