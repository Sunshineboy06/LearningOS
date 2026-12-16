// Run after npm run build. Only the disposable test profile and loopback service are used.
import { launch, until } from './full-browser.mjs';
import { startService } from '../../server/index.mjs';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';

const tmp = mkdtempSync(path.join(tmpdir(),'lo-v2-browser-'));
const options = { data:path.join(tmp,'data'),port:0,app:path.resolve('dist') };
const errors = [];
let service,browser;
async function open() {
  const appOrigin = 'http://127.0.0.1:'+service.port;
  const page = await browser.page(undefined,{appOrigin},errors);
  await page.navigate(appOrigin+'/#/settings?tab=backup');
  return page;
}
async function ready(page) {
  await until(()=>page.eval(()=>navigator.serviceWorker.controller?.state==='activated'),'离线缓存激活',15000);
}
try {
  service = await startService(options);
  const port = service.port;
  browser = await launch(process.env.LO_TEST_BROWSER ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    path.join(tmp,'profile'));
  const first = await open();
  await first.waitText('body','把浏览器里的数据迁过去',8000);
  await ready(first);
  const articles = await first.records('articles');
  assert.equal(articles.length,1);
  await first.click('button','把浏览器里的数据迁过去');
  await first.waitText('body','逐表核对一致',8000);
  console.log(browser.version.product,'迁移成功',service.store.counts());
  await first.navigate('about:blank');
  first.close();
  await service.close();
  service = await startService(options);
  assert.notEqual(service.port,port);
  const second = await open();
  console.log(await second.waitText('.hydration','已从本地数据目录恢复',7000));
  await ready(second);
  assert.deepEqual(await second.records('articles'),articles);
  await second.waitText('body','改回浏览器存储');
  await second.send('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:-1,uploadThroughput:-1});
  await second.send('Page.reload');
  await until(()=>second.documents.length>=2,'离线刷新');
  await second.waitText('body','数据存储位置',8000);
  assert.deepEqual(await second.records('articles'),articles);
  const queued = await until(async () => (await second.records('metadata')).find(row =>
    row.key.startsWith('lo:v2:send:') && JSON.parse(row.value).table === 'pageViews'), '离线访问入队');
  const {key} = JSON.parse(queued.value);
  assert.equal(service.store.row('pageViews',key),undefined);
  await second.send('Network.emulateNetworkConditions',{offline:false,latency:0,downloadThroughput:-1,uploadThroughput:-1});
  await second.send('Page.reload');
  await until(()=>service.store.row('pageViews',key),'重启补发',8000);
  await until(async () => !(await second.records('metadata')).some(row=>row.key===queued.key),'补发确认');
  console.log('离线页面访问已持久化，联网重启后补发成功');
  assert.deepEqual(errors,[]);
  console.log('换端口恢复与离线刷新通过',port,service.port);
  second.close();
} finally {
  if (errors.length) console.error(errors);
  await browser?.shutdown();
  await service?.close();
  if (path.dirname(path.resolve(tmp)) === path.resolve(tmpdir()) && /^lo-v2-browser-\w+$/.test(path.basename(tmp)))
    rmSync(tmp,{recursive:true,force:true,maxRetries:5,retryDelay:250});
}
