// Windows only. Build the UI first. The test executable cannot connect to a vendor.
import { launch } from './full-browser.mjs';
import { fixture, freePort } from '../gateway-fixture.mjs';
import assert from 'node:assert/strict';
import path from 'node:path';
import { preview, createServer } from 'vite';
import { startService } from '../../server/index.mjs';

const f = await fixture({requireConsent:true});
let browser, vite, dev, data, page, other;
const errors = [];
try {
  process.env.LO_GATEWAY_PORT = new URL(f.other).port;
  data = await startService({data:path.join(f.dir,'data'),port:0});
  process.env.LO_DATA_PORT = String(data.port);
  const dataOrigin = 'http://127.0.0.1:'+data.port;
  assert.equal((await (await fetch(dataOrigin+'/gw/health')).json()).ok,true);
  dev = await createServer({server:{host:'127.0.0.1',port:await freePort(),strictPort:true,open:false}, optimizeDeps:{noDiscovery:true}});
  await dev.listen();
  const devOrigin = 'http://127.0.0.1:'+dev.httpServer.address().port;
  assert.equal((await (await fetch(devOrigin+'/gw/health')).json()).ok,true);
  assert.equal((await fetch(devOrigin+'/gw/workbuddy/logout',{method:'POST',headers:{
    origin:'https://outside.test','X-LO-Gateway':'1'},body:'{}'})).status,403);
  console.log('V2 数据服务转发、Vite 开发代理及外部来源拒绝通过');
  await dev.close();
  dev = undefined;
  vite = await preview({preview:{host:'127.0.0.1',port:await freePort(),strictPort:true,open:false}});
  const origin = 'http://127.0.0.1:'+vite.httpServer.address().port;
  assert.equal((await (await fetch(origin+'/gw/health')).json()).ok,true);
  browser = await launch(process.env.LO_TEST_BROWSER ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    path.join(f.dir,'chrome'));
  console.log('隔离配置的 Chrome 已启动');
  page = await browser.page(undefined,{appOrigin:f.base},errors);
  await page.navigate(f.base+'/#/settings?tab=ai');
  await page.waitText('body','登录 WorkBuddy',12000);
  for (const name of ['WorkBuddy','Trae','CodeArts']) assert.ok((await page.text('.accounts')).includes(name));
  await page.waitText('.accounts','登录 Trae',12000);
  await page.waitText('.accounts','登录 CodeArts',12000);
  await page.waitText('.accounts','登录 WorkBuddy 国际版',12000);
  await page.click('.accounts button','请求日志');
  await page.waitText('.accounts','最近请求日志',8000);
  await page.click('.accounts button','收起请求日志');
  await page.click('.accounts button','登录 WorkBuddy');
  await page.waitText('.accounts','42',15000);
  assert.ok(f.state.consent);
  await page.click('.accounts button','签到');
  await page.waitText('.accounts','48');
  await page.click('.accounts button','测试模型');
  await page.waitText('.accounts','模型连接成功');
  const [article] = await page.records('articles');
  await page.navigate(f.base+'/#/read/'+article.id);
  await page.wait('article [data-block-index]',8000);
  await page.select('Most readers treat a dictionary as an interruption.');
  await page.click('[aria-label="选区操作"] button','翻译');
  await page.waitText('.translation-card .translated-text','网关译文',8000);
  assert.ok(f.requests.find(r=>r.url.endsWith('chat/completions') && r.body?.model==='test-chat'));
  console.log('启动器授权页、积分、签到、连接测试、选句翻译通过');
  other = await browser.page(undefined,{appOrigin:origin},errors);
  await other.navigate(origin+'/#/settings?tab=ai');
  await other.waitText('.accounts','测试同学',12000);
  await other.click('.accounts button','测试模型');
  await other.waitText('.accounts','模型连接成功',8000);
  await other.click('.accounts button','退出登录');
  await other.waitText('.accounts','登录 WorkBuddy');
  other.close();
  console.log('Vite 预览代理、跨入口账号共享、退出登录通过', browser.version.product);
  assert.deepEqual(errors,[]);
} catch (error) {
  console.error(await page?.text('.accounts').catch(()=>''), await other?.text('.accounts').catch(()=>''), errors);
  throw error;
} finally {
  page?.close();
  await browser?.shutdown();
  await vite?.close();
  await dev?.close();
  await data?.close();
  await f.close();
}
