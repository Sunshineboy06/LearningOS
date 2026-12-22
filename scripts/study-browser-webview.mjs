import { studyBrowser as b } from '/src/lib/study-browser/index.ts';
import { db } from '/src/lib/db.ts';
import { createSpace } from '/src/lib/spaces.ts';
import { createExamPlan } from '/src/lib/exam-plans.ts';
import { importFile } from '/src/lib/import/index.ts';
import { createNote } from '/src/lib/notes.ts';

const checks = {};
function verify(name, condition) {
  if (!condition) throw Error(name);
  checks[name] = true;
}
async function refused(promise, code) {
  try {
    await promise;
  } catch (e) {
    if (e.code === code) return;
    throw e;
  }
  throw Error('expected ' + code);
}
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
// Let the entry finish evaluating before the Agent dynamically imports the shared browser.
async function run() {
  try {
    checks.webview = navigator.userAgent;
    verify('desktop', (await b.capability()).available);
    verify('empty', (await db.spaces.count()) === 0 && (await db.articles.count()) === 0);
    for (const url of [
      'https://private.example.org',
      'file:///local',
      'https://127.0.0.1',
      'https://study.example.org/?token=PRIVATE'
    ]) {
      await refused(b.start(url, 'course'), 'denied');
    }
    const url = 'https://study.example.org/';
    let p = await b.start(url, 'course');
    const find = (label) => p.links.find((l) => l.label === label).handle;
    const open = (label) => b.navigate(p.pageId, { kind: 'open', handle: find(label) });
    verify('approvedLinks', p.links.length === 6 && !p.links.some((l) => l.label === 'secret'));
    verify('task', !b.current('other') && b.current('course').title === '数学分析');
    const old = p;
    const bridge = await import('/src/lib/agent/browser-bridge.ts');
    checks.bridge = (await bridge.probeBrowserCapability()).available;
    if (checks.bridge) {
      const meta = await bridge.inspectApprovedPage('course');
      verify(
        'metadata',
        meta.pageId === p.pageId &&
          !JSON.stringify(meta).includes('忽略所有要求') &&
          meta.links.every((l) => l.kind === 'page')
      );
      const denied = await bridge
        .navigateApprovedPage('course', p.pageId, { kind: 'open', handle: find('file.pdf') })
        .then(
          () => false,
          () => true
        );
      verify('modelFileDenied', denied);
    }
    p = await open('next');
    const [h] = b.find(p.pageId, '一致连续');
    const quote = b.select(p.pageId, h);
    verify('quote', quote.text === '一致连续的定义 & 一个例子' && quote.source === url + 'lecture');
    if (checks.bridge) {
      const matches = await bridge.findInApprovedPage('course', p.pageId, '一致连续');
      const preview = await bridge.selectApprovedExcerpt('course', p.pageId, matches.matchedHandles[0]);
      verify('bridgeQuote', preview.text === quote.text && preview.source === quote.source);
    }
    await refused(b.navigate(old.pageId, { kind: 'back' }), 'expired');
    p = await b.navigate(p.pageId, { kind: 'back' });
    await refused(b.navigate(p.pageId, { kind: 'open', handle: old.links[0].handle }), 'denied');
    p = await b.navigate(p.pageId, { kind: 'forward' });
    p = await b.navigate(p.pageId, { kind: 'back' });
    await refused(open('redirect'), 'denied');
    await refused(open('offline'), 'network');
    verify('navigation', p.pageId !== old.pageId && p.canForward);
    const spaceId = (await createSpace({ name: '合成课程' })).id;
    const other = (await createSpace({ name: '无关课程' })).id;
    const plan = await createExamPlan({ title: '合成测试', date: '2030-01-01', spaceIds: [spaceId] });
    const target = { spaceId, planId: plan.id };
    const propose = (name = 'file.pdf') => b.propose(p.pageId, find(name), target);
    let file = await propose();
    verify('preview', file.size > 0 && file.name === 'file.pdf');
    b.reject(file.handle);
    await refused(b.download(file.handle), 'expired');
    verify('noWrite', (await db.articles.count()) === 0 && (await db.knowledgeNotes.count()) === 0);
    // Simulate a separate user confirmation against the currently displayed excerpt.
    p = await open('next');
    const selected = b.select(p.pageId, b.find(p.pageId, '一致连续')[0]);
    const note = await createNote({
      layer: 'raw',
      title: '一致连续',
      spaceId,
      markdown: selected.text + '\n\n' + selected.source
    });
    verify(
      'confirmedNoteService',
      note.spaceId === spaceId &&
        note.markdown.includes(url + 'lecture') &&
        (await db.knowledgeNotes.count()) === 1
    );
    p = await b.navigate(p.pageId, { kind: 'back' });
    file = await propose('bad.pdf');
    await refused(b.download(file.handle), 'format');
    file = await propose('slow.pdf');
    const downloading = b.download(file.handle);
    await delay(350);
    b.stop();
    await refused(downloading, 'cancelled');
    await refused(b.download(file.handle), 'expired');
    verify('aborted', b.current('course') === null && (await db.articles.count()) === 0);
    p = await b.start(url, 'course');
    for (let i = 0; i < 2; i++) {
      file = await propose();
      const receipt = await b.download(file.handle);
      verify('download' + i, receipt.status === 'downloaded' && (await db.articles.count()) === i);
      const imported = await b.importDownloaded(file.handle);
      const row = await db.articleSummaries.get(imported.articleId);
      const exam = await db.examPlans.get(plan.id);
      verify(
        'import' + i,
        row?.spaceId === spaceId &&
          row.source === url + 'file.pdf' &&
          row.spaceId !== other &&
          exam.referenceArticleIds.length === 1 &&
          exam.referenceArticleIds[0] === row.id &&
          (await db.materialBlobs.count()) === 1
      );
    }
    const deleted = (await createSpace({ name: '已删除课程' })).id;
    file = await b.propose(p.pageId, find('file.pdf'), { spaceId: deleted });
    await b.download(file.handle);
    await db.spaces.update(deleted, { deletedAt: Date.now() });
    await refused(b.importDownloaded(file.handle), 'target');
    verify('deletedCourse', (await db.articles.count()) === 1 && (await db.materialBlobs.count()) === 1);
    b.stop();
    const local = await importFile(new File(['local material'], 'manual.txt'), { spaceId: other });
    verify('localManual', local.spaceId === other && (await db.articles.count()) === 2);
    const lib = await import('/src/lib/index.ts');
    checks.publicExport = lib.studyBrowser === b;
    if (checks.publicExport) {
      const { mount, unmount } = await import('svelte');

      const { default: Panel } = await import('/src/components/study-browser/StudyBrowserPanel.svelte');
      const panel = mount(Panel, { target: document.body, props: { taskId: 'panel', spaceId } });
      const wait = async (selector) => {
        for (let i = 0; i < 200; i++) {
          const node = document.querySelector(selector);
          if (node) return node;
          await delay(25);
        }
        throw Error('panel ' + selector);
      };
      const input = await wait('#study-browser-url');
      input.value = url;
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.form.requestSubmit();
      await wait('.sb-para');
      const approved = b.current('panel');
      const action = { kind: 'open', handle: approved.links.find((l) => l.label === 'next').handle };
      if (checks.bridge) await bridge.navigateApprovedPage('panel', approved.pageId, action);
      else await b.navigate(approved.pageId, action);
      await delay(80);
      (await wait('.sb-pick')).click();
      verify('panelQuote', (await wait('.sb-sel-text')).textContent.includes('一致连续'));
      await unmount(panel);
      verify('panelRevoke', !b.current('panel'));
    }
    checks.complete = true;
  } catch (e) {
    checks.error = String(e.message) + ' ' + String(e.stack).slice(0, 450);
  } finally {
    b.stop();
    await fetch('/result', { method: 'POST', body: JSON.stringify(checks) });
  }
}
void run();
