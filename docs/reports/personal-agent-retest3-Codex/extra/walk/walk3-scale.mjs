import { makeSeededPage, Recorder, goHash, waitText, waitCompanion, clickText, askCompanion, companionText } from './walk-lib.mjs';
import { sleep } from './cdp.mjs';

const rec = new Recorder();
// 1440×900 at 125% browser/page zoom ≈ 1152×720 CSS viewport.
const page = await makeSeededPage({ width: 1440, height: 900 });
try {
  const d = page.data;
  rec.begin('W3', '响应式与页面缩放 125%（等效 1152×720 CSS 视口，模拟模型）');
  await page.cdp.send('Emulation.setDeviceMetricsOverride', { width: 1152, height: 720, deviceScaleFactor: 1, mobile: false });
  await sleep(300);
  const vp = await page.eval(`({ w: window.innerWidth, h: window.innerHeight, dpr: window.devicePixelRatio })`);
  rec.note(`缩放说明：Chromium 1440×900 窗口下以 CSS 视口 ${vp.w}×${vp.h} 模拟 125% 页面缩放（等价 1440/1.25=1152、900/1.25=720），dpr=${vp.dpr}。`);

  await goHash(page, `/lessons/${d.lesson1}`, 700);
  await waitText(page, '第 3 讲 极限（合成）');
  await waitCompanion(page, 'AI 伴学');
  const before = await page.eval(`(() => ({
    doc: { sw: document.documentElement.scrollWidth, iw: window.innerWidth },
    body: { sw: document.body.scrollWidth, cw: document.body.clientWidth },
    companion: (() => { const c = document.querySelector('.companion'); return c ? { sw: c.scrollWidth, cw: c.clientWidth } : null; })(),
    inputRect: (() => { const el = document.querySelector('[data-companion-input]'); if (!el) return null; const r = el.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, vh: window.innerHeight }; })()
  }))()`);
  rec.check('125% 缩放课堂页无整页横向溢出', before.doc.sw <= before.doc.iw + 1 && before.body.sw <= before.body.cw + 1, JSON.stringify(before));
  rec.check('缩放后输入框完整位于视口内', before.inputRect && before.inputRect.bottom <= before.inputRect.vh + 1 && before.inputRect.top >= 0, JSON.stringify(before.inputRect));
  await rec.shot(page, '01-zoom-lesson-open');

  await askCompanion(page, '这里的第二个等号怎么来的？只讲这一步。');
  await waitCompanion(page, '这一步只用到差商极限的定义', { timeout: 20000 });
  await sleep(500);
  const afterAnswer = await page.eval(`(() => {
    const c = document.querySelector('.companion');
    const log = c?.querySelector('.log');
    const table = c?.querySelector('table');
    const tableWrap = table?.parentElement ? getComputedStyle(table.parentElement).overflowX : '';
    const math = c?.querySelector('math');
    return {
      doc: { sw: document.documentElement.scrollWidth, iw: window.innerWidth },
      companion: c ? { sw: c.scrollWidth, cw: c.clientWidth } : null,
      log: log ? { sw: log.scrollWidth, cw: log.clientWidth } : null,
      table: Boolean(table), tableWrap,
      math: Boolean(math),
      inputRect: (() => { const el = document.querySelector('[data-companion-input]'); if (!el) return null; const r = el.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, vh: window.innerHeight, width: r.width }; })(),
      composerRect: (() => { const el = document.querySelector('.companion .composer'); if (!el) return null; const r = el.getBoundingClientRect(); return { bottom: r.bottom, vh: window.innerHeight }; })()
    };
  })()`);
  rec.check('125% 缩放下窄侧栏长公式与长表格不撑破布局', afterAnswer.math && afterAnswer.table && afterAnswer.companion.sw <= afterAnswer.companion.cw + 1 && afterAnswer.log.sw <= afterAnswer.log.cw + 1 && afterAnswer.doc.sw <= afterAnswer.doc.iw + 1, JSON.stringify(afterAnswer));
  rec.check('125% 缩放下输入区不被遮挡且完整可见', afterAnswer.composerRect && afterAnswer.composerRect.bottom <= afterAnswer.composerRect.vh + 1 && afterAnswer.inputRect.bottom <= afterAnswer.inputRect.vh + 1, JSON.stringify({ composer: afterAnswer.composerRect, input: afterAnswer.inputRect }));
  await rec.shot(page, '02-zoom-answer-formula-table');

  // Real result jump at zoom: citation -> material page 2 in place.
  await page.eval(`(() => { const b = document.querySelectorAll('.companion .source'); if (b[1]) b[1].click(); })()`);
  await sleep(600);
  await waitText(page, '第 2 / 2 页', { timeout: 12000 });
  const zoomMaterial = await page.eval(`(() => ({
    tab: document.querySelector('.mat-tab-name')?.innerText.trim() || '',
    page: document.querySelector('.mat-page')?.innerText.trim() || '',
    doc: { sw: document.documentElement.scrollWidth, iw: window.innerWidth }
  }))()`);
  rec.check('125% 缩放下真实出处跳转打开课件第 2 页且无横向溢出', zoomMaterial.tab.includes('极限课件') && zoomMaterial.page.includes('第 2 / 2 页') && zoomMaterial.doc.sw <= zoomMaterial.doc.iw + 1, JSON.stringify(zoomMaterial));
  await rec.shot(page, '03-zoom-material-page2');

  // Exam page at zoom: version select, buttons and companion.
  await goHash(page, `/exam/${d.planE1}`, 700);
  await waitText(page, '高数期末（合成）');
  await waitCompanion(page, '备考问答');
  await clickText(page, '查看考点梳理', { wait: 600 });
  await page.waitFor(() => Boolean(document.querySelector('.sheet')), { timeout: 10000, label: 'sheet open at zoom' });
  const zoomExam = await page.eval(`(() => {
    const sel = document.querySelector('[aria-label="考点梳理版本"]');
    const sr = sel ? sel.getBoundingClientRect() : null;
    const printBtn = [...document.querySelectorAll('button')].find(b => b.innerText.includes('打印 / 存为 PDF'));
    const pr = printBtn ? printBtn.getBoundingClientRect() : null;
    const c = document.querySelector('.companion');
    return {
      doc: { sw: document.documentElement.scrollWidth, iw: window.innerWidth },
      select: sel ? { count: sel.options.length, width: sr.width, right: sr.right, vw: window.innerWidth } : null,
      printBtn: pr ? { width: pr.width, right: pr.right } : null,
      companion: c ? { sw: c.scrollWidth, cw: c.clientWidth } : null,
      sheet: Boolean(document.querySelector('.sheet'))
    };
  })()`);
  rec.check('125% 缩放下版本选择器与打印按钮完整可见', zoomExam.select && zoomExam.select.count === 2 && zoomExam.select.right <= zoomExam.select.vw && zoomExam.printBtn && zoomExam.printBtn.right <= zoomExam.select.vw && zoomExam.companion.sw <= zoomExam.companion.cw + 1 && zoomExam.doc.sw <= zoomExam.doc.iw + 1, JSON.stringify(zoomExam));
  await rec.shot(page, '04-zoom-exam-versions');

  rec.note(`页面运行异常=${page.exceptions.length ? page.exceptions.join(' | ') : '无'}`);
  rec.check('页面运行无未捕获异常', page.exceptions.length === 0, page.exceptions.join(' | ') || 'none');
} catch (e) {
  rec.check('走查脚本异常', false, e.stack || e.message);
  try { await rec.shot(page, 'zz-error'); } catch {}
  console.log('BODY AT ERROR:', (await page.eval('document.body.innerText')).slice(0, 1500));
} finally {
  rec.finish('results-walk3.json');
  await page.close();
  process.exit(0);
}


