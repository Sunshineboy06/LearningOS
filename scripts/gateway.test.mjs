// @vitest-environment node
import { beforeAll, afterAll, it, expect, describe } from 'vitest';
import { setTimeout as sleep } from 'node:timers/promises';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fixture } from './gateway-fixture.mjs';

describe.skipIf(process.platform !== 'win32')('packaged gateway with loopback-only test upstream', () => {
  let f;
  const chat = { model:'test-chat',messages:[{role:'user',content:'你好'.repeat(6000)}],debug:'test-refresh' };
  const safe = async result => {
    const text = await result.text();
    expect(text).not.toMatch(/test-(key|new|refresh|rotated)|access_token|refreshToken/);
    return JSON.parse(text);
  };
  const safeTrae = async result => {
    const text = await result.text();
    expect(text).not.toMatch(/test-trae-access|test-trae-refresh|PRIVATE KEY|accessToken|refreshToken|devicePrivateKey/);
    return JSON.parse(text);
  };
  const safeCodeArts = async result => {
    const text = await result.text();
    expect(text).not.toMatch(/test-ak|test-sk|test-sts|test-principal|test-domain|dpopBlob|refreshToken|accessKeyId|secretAccessKey|securityToken|codeVerifier/);
    return JSON.parse(text);
  };
  beforeAll(async () => { f = await fixture(); },15000);
  afterAll(async () => { await f?.close(); });
  it('shares state on both listeners, rejects cross-origin, untrusted links and missing markers',async () => {
    expect(await (await fetch(f.other+'/gw/health')).json()).toMatchObject({ok:true,providers:['workbuddy','workbuddy-intl','trae','codearts']});
    expect((await f.call('logout',{},{origin:'https://outside.test'})).status).toBe(403);
    expect((await fetch(f.base+'/gw/workbuddy/account')).status).toBe(403);
    f.state.evil = true;
    expect((await f.call('login/start',{})).status).toBe(502);
    f.state.evil = false;
  });
  it('forwards an existing local OpenAI-compatible key without requiring a vendor login',async () => {
    const r = await fetch(f.base+'/local-ai/'+f.fake+'/v1/chat/completions',{
      method:'POST',headers:{origin:f.base,authorization:'Bearer test-key','content-type':'application/json'},
      body:JSON.stringify(chat)
    });
    expect((await safe(r)).choices[0].message.content).toBe('key ok');
    expect(f.requests.at(-1).headers.authorization).toBe('Bearer test-key');
    expect(f.requests.at(-1).body).toEqual(chat);
  });
  it('polls on a timer, protects the credential file, filters catalog and signs in once',async () => {
    expect((await safe(await f.call('login/start',{}))).authUrl).toContain('/consent');
    expect(await safe(await f.call('login/poll'))).toEqual({pending:true});
    await sleep(3050);
    expect(await safe(await f.call('login/poll'))).toMatchObject({loggedIn:true,nickname:'测试同学'});
    expect(await safe(await f.call('account',undefined,{},f.other))).toMatchObject({loggedIn:true});
    expect(readFileSync(path.join(f.dir,'accounts.json'),'utf8')).not.toContain('test-key');
    expect((await safe(await f.call('v1/models'))).data.map(m=>m.id)).toEqual(['test-chat']);
    expect((await safe(await f.call('credits'))).available).toBe(42);
    expect(await safe(await f.call('checkin',{}))).toMatchObject({already:false,points:6});
    expect(await safe(await f.call('checkin',{}))).toMatchObject({already:true});
    expect((await safe(await f.call('rewards'))).tasks[0].claimable).toBe(true);
    expect((await safe(await f.call('rewards/claim',{code:'study'}))).ok).toBe(true);
    expect(f.requests.at(-1).body).toBeUndefined();
  },14000);
  it('uses one refresh for concurrent 401s, drops extra fields and normalizes missing DONE',async () => {
    f.state.reject = true;
    const [a,b] = await Promise.all([f.call('v1/chat/completions',chat),f.call('v1/chat/completions',{...chat,stream:true})]);
    expect((await safe(a)).choices[0].message.content).toBe('OK');
    const stream = await b.text();
    expect(stream.match(/\[DONE\]/g)).toHaveLength(1);
    expect(stream).not.toMatch(/test-key|access_token/);
    expect(f.state.refreshed).toBe(1);
    const upstream = f.requests.filter(r=>r.url === '/v2/chat/completions');
    expect(upstream.length).toBeGreaterThanOrEqual(3);
    for (const row of upstream) {
      expect(row.body.stream).toBe(true);
      expect(row.body.debug).toBeUndefined();
      expect(row.headers['x-refresh-token']).toBeUndefined();
      expect(row.body.messages[0]).toEqual({role:'system',content:'你是一个得力助手'});
      expect(row.body.messages.slice(1)).toEqual(chat.messages);
      expect(row.headers['x-domain']).toBeUndefined();
      expect(row.headers['x-agent-runtime']).toBe('local-agent');
      expect(row.headers['x-conversation-id']).toBeTruthy();
      expect(row.headers['user-agent']).toContain('WorkBuddy/5.9.3');
    }
    const fail = await f.call('v1/chat/completions',{...chat,model:'quota'});
    expect(fail.status).toBe(402);
    expect((await safe(fail)).error.code).toBe('insufficient_quota');
    await f.call('logout',{});
    expect((await f.call('v1/chat/completions',chat)).status).toBe(401);
  });
  it('logs in to Trae with PKCE callback, catalog, credits, checkin and chat',async () => {
    const start = await safeTrae(await f.callTrae('login/start',{}));
    expect(start.authUrl).toMatch(/^https:\/\/api\.trae\.cn\/authorization\?/);
    expect(start.authUrl).toContain('code_challenge_method=S256');
    expect(start.authUrl).toContain('client_id=en1oxy7wnw8j9n');
    expect(start.authUrl).toContain('auth_from=solo');
    const callbackUrl = /auth_callback_url=([^&]+)/.exec(start.authUrl)[1];
    expect(callbackUrl).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/authorize$/);
    expect(await safeTrae(await f.callTrae('login/poll'))).toEqual({pending:true});
    const callback = await fetch(callbackUrl+'?authCode=test-code&loginHost=api.trae.cn&userTag=u1');
    expect(callback.status).toBe(200);
    expect(await callback.text()).toContain('Login successful');
    let done;
    for (let i=0;i<60;i++) {
      done = await safeTrae(await f.callTrae('login/poll'));
      if (done.error) throw new Error(JSON.stringify(done.error));
      if (done.loggedIn) break;
      await sleep(100);
    }
    expect(done).toMatchObject({loggedIn:true,nickname:'Trae 测试同学'});
    const exchange = f.requests.find(r=>r.url === '/trae/api/v3/oauth/ExchangeToken');
    expect(exchange.body.ClientID).toBe('en1oxy7wnw8j9n');
    expect(exchange.body.AuthCode).toBe('test-code');
    expect(exchange.body.CodeVerifier.length).toBeGreaterThan(40);
    expect(exchange.body.DeviceInfo.DeviceID).toMatch(/^\d{16}$/);
    expect(exchange.body.DeviceInfo.DevicePublicKey).toMatch(/^-----BEGIN PUBLIC KEY-----\n/);
    expect(exchange.body.DeviceInfo.DevicePublicKey).toMatch(/-----END PUBLIC KEY-----\n$/);
    const models = await safeTrae(await f.callTrae('v1/models'));
    expect(models.fallback).toBe(false);
    expect(models.data.map(m=>m.id)).toEqual(['test-chat']);
    const credits = await safeTrae(await f.callTrae('credits'));
    expect(credits.available).toBe(42);
    expect(credits.unit).toBe('积分');
    expect(credits.wallets[0].name).toBe('积分池');
    expect(await safeTrae(await f.callTrae('checkin',{}))).toMatchObject({ok:true,already:false,points:6});
    expect(await safeTrae(await f.callTrae('checkin',{}))).toMatchObject({ok:false,already:true});
    const reply = await safeTrae(await f.callTrae('v1/chat/completions',{model:'test-chat',messages:[{role:'user',content:'你好'}]}));
    expect(reply.choices[0].message.content).toBe('OK');
    expect(reply.usage).toMatchObject({prompt_tokens:5,completion_tokens:3,total_tokens:8});
    const streamRes = await f.callTrae('v1/chat/completions',{model:'test-chat',stream:true,messages:[{role:'user',content:'翻译 this'}]});
    const sse = await streamRes.text();
    expect(sse.match(/\[DONE\]/g)).toHaveLength(1);
    expect(sse).toContain('这是一条 Trae 网关译文。');
    expect(sse).toContain('reasoning_content');
    expect(sse).toContain('"usage"');
    const chatReq = [...f.requests].reverse().find(r=>r.url === '/api/agent/v3/llm_utils_chat');
    expect(chatReq.headers.authorization).toBe('Cloud-IDE-JWT test-trae-access');
    expect(chatReq.headers['x-cloudide-token']).toBe('test-trae-access');
    expect(chatReq.headers['x-ide-token']).toBe('test-trae-access');
    expect(chatReq.headers['x-plugin-channel']).toBe('icube-ai');
    expect(chatReq.headers['x-request-id']).toBeTruthy();
    expect(chatReq.body.function).toBe('solo_work_lite');
    expect(chatReq.body.config_name).toBe('test-chat');
    expect(chatReq.body.model).toBe('test-chat');
    expect(chatReq.body.model_name).toBe('test-chat__dev');
    expect(chatReq.body.stream).toBe(true);
    expect(chatReq.body.messages[0].content).toEqual([{type:'text',text:'翻译 this'}]);
    expect(chatReq.body.request_id).toBeTruthy();
    expect(chatReq.body.session_id).toBeTruthy();
    const quota = await f.callTrae('v1/chat/completions',{model:'quota-model',messages:[{role:'user',content:'hi'}]});
    expect(quota.status).toBe(429);
    expect((await safeTrae(quota)).error.code).toBe('insufficient_quota');
    expect((await safeTrae(await f.callTrae('v1/chat/completions',{model:'test-chat',messages:[{role:'user',content:'hi'}],stream:false}))).choices[0].message.content).toBe('OK');
  },20000);
  it('refreshes Trae once for concurrent 401s and logs out',async () => {
    f.state.traeAccess = 'server-revoked';
    const before = f.state.traeRefreshed;
    const [a,b] = await Promise.all([
      f.callTrae('v1/chat/completions',{model:'test-chat',messages:[{role:'user',content:'hi'}]}),
      f.callTrae('v1/chat/completions',{model:'test-chat',stream:true,messages:[{role:'user',content:'hey'}]})
    ]);
    expect((await safeTrae(a)).choices[0].message.content).toBe('OK');
    const text = await b.text();
    expect(text).toContain('[DONE]');
    expect(f.state.traeRefreshed - before).toBe(1);
    expect((await safeTrae(await f.callTrae('v1/models'))).data.map(m=>m.id)).toEqual(['test-chat']);
    await f.callTrae('logout',{});
    expect((await f.callTrae('v1/chat/completions',{model:'test-chat',messages:[{role:'user',content:'hi'}]})).status).toBe(401);
  });
  it('logs in to CodeArts with DPoP PKCE callback, catalog, credits, checkin, newbie gift and chat',async () => {
    const start = await safeCodeArts(await f.callCodeArts('login/start',{}));
    expect(start.authUrl).toMatch(/^https:\/\/codearts\.huaweicloud\.com\/portal\/authorize\?/);
    expect(start.authUrl).toContain('code_challenge_method=SHA-256');
    expect(start.authUrl).toContain('client_id=vscode-codebot');
    expect(start.authUrl).toContain('plugin-version=26.9.101');
    expect(start.authUrl).toContain('uri_scheme=vscode-codebot');
    const port = /[?&]port=(\d+)/.exec(start.authUrl)[1];
    const callbackUrl = 'http://127.0.0.1:'+port+'/oauth/callback';
    expect(start.authUrl).toContain('auth_callback_url='+encodeURIComponent(callbackUrl));
    const redirectTarget = 'https://codearts.huaweicloud.com/portal/callback?x=1';
    const first = await fetch(callbackUrl+'?secret=sec-1&redirect='+encodeURIComponent(redirectTarget),{redirect:'manual'});
    expect(first.status).toBe(307);
    expect(first.headers.get('location')).toBe(redirectTarget);
    const bad = await fetch(callbackUrl+'?secret=sec-2&redirect='+encodeURIComponent('https://evil.example/'),{redirect:'manual'});
    expect(bad.status).toBe(400);
    const callback = await fetch(callbackUrl+'?code=test-code');
    expect(callback.status).toBe(200);
    expect(await callback.text()).toContain('Login successful');
    let done;
    for (let i=0;i<60;i++) {
      done = await safeCodeArts(await f.callCodeArts('login/poll'));
      if (done.error) throw new Error(JSON.stringify(done.error));
      if (done.loggedIn) break;
      await sleep(100);
    }
    expect(done).toMatchObject({loggedIn:true,nickname:'CodeArts测试用户'});
    const tokenReq = f.requests.find(r=>r.url === '/v1/oauth2/tokens' && String(r.raw).includes('grant_type=authorization_code'));
    expect(tokenReq).toBeTruthy();
    expect(String(tokenReq.raw)).toContain('client_id=vscode-codebot');
    expect(String(tokenReq.raw)).toContain('redirect_uri='+encodeURIComponent(callbackUrl));
    const models = await safeCodeArts(await f.callCodeArts('v1/models'));
    expect(models.fallback).toBe(false);
    expect(models.data.map(m=>m.id)).toEqual(['deepseek-v4.1-flash-1017','test-benefit']);
    const credits = await safeCodeArts(await f.callCodeArts('credits'));
    expect(credits.available).toBeCloseTo(5172.57,2);
    expect(credits.wallets.map(w=>w.name)).toContain('基础包积分');
    expect(await safeCodeArts(await f.callCodeArts('checkin',{}))).toMatchObject({ok:true,already:false,points:100});
    expect(await safeCodeArts(await f.callCodeArts('checkin',{}))).toMatchObject({ok:true,already:true,points:0});
    const rewards = await safeCodeArts(await f.callCodeArts('rewards'));
    expect(rewards.tasks[0]).toMatchObject({code:'1001',claimable:true});
    expect((await safeCodeArts(await f.callCodeArts('rewards/claim',{code:'1001'}))).ok).toBe(true);
    expect(f.state.codeArtsNewbie).toBe(true);
    const reply = await safeCodeArts(await f.callCodeArts('v1/chat/completions',{
      model:'deepseek-v4.1-flash-1017',max_tokens:100000,
      messages:[{role:'user',content:'你好'},{role:'assistant',content:'早',reasoning_content:'旧思考'}]
    }));
    expect(reply.choices[0].message.content).toBe('OK');
    expect(reply.choices[0].message.reasoning_content).toBe('想');
    expect(reply.usage).toMatchObject({prompt_tokens:5,completion_tokens:3,total_tokens:8});
    const chatReq = [...f.requests].reverse().find(r=>r.url === '/api/v2/chat/completions');
    expect(chatReq.body.model).toBe('deepseek-v4.1-flash-1017');
    expect(chatReq.body.max_tokens).toBe(65536);
    expect(chatReq.body.stream).toBe(true);
    expect(chatReq.body.stream_options).toEqual({include_usage:true});
    expect(chatReq.body.messages[1].reasoning_content).toBeUndefined();
    expect(chatReq.headers['user-session-id']).toMatch(/^[0-9a-f]{32}$/);
    const streamRes = await f.callCodeArts('v1/chat/completions',{model:'test-benefit',stream:true,messages:[{role:'user',content:'翻译 this'}]});
    const sse = await streamRes.text();
    expect(sse.match(/\[DONE\]/g)).toHaveLength(1);
    expect(sse).toContain('这是一条 CodeArts 网关译文。');
    expect(sse).toContain('reasoning_content');
    const benefitReq = [...f.requests].reverse().find(r=>r.url === '/api/v2/chat/completions');
    expect(benefitReq.headers.maas_type).toBe('benefit');
    expect(benefitReq.headers['model-id']).toBe('test-benefit');
    const quota = await f.callCodeArts('v1/chat/completions',{model:'quota-model',messages:[{role:'user',content:'hi'}]});
    expect(quota.status).toBe(403);
    expect((await safeCodeArts(quota)).error.code).toBe('insufficient_quota');
  },20000);
  it('refreshes CodeArts once for concurrent 401s and logs out',async () => {
    f.state.codeArtsRejectAk = 'test-ak';
    const before = f.state.codeArtsRefreshes;
    const [a,b] = await Promise.all([
      f.callCodeArts('v1/chat/completions',{model:'deepseek-v4.1-flash-1017',messages:[{role:'user',content:'hi'}]}),
      f.callCodeArts('v1/chat/completions',{model:'deepseek-v4.1-flash-1017',stream:true,messages:[{role:'user',content:'hey'}]})
    ]);
    const aBody = await safeCodeArts(a);
    if (aBody.error) throw new Error(JSON.stringify(aBody.error));
    expect(aBody.choices[0].message.content).toBe('OK');
    const text = await b.text();
    expect(text).toContain('[DONE]');
    expect(f.state.codeArtsRefreshes - before).toBe(1);
    expect((await safeCodeArts(await f.callCodeArts('v1/models'))).data.map(m=>m.id)).toEqual(['deepseek-v4.1-flash-1017','test-benefit']);
    await f.callCodeArts('logout',{});
    expect((await f.callCodeArts('v1/chat/completions',{model:'deepseek-v4.1-flash-1017',messages:[{role:'user',content:'hi'}]})).status).toBe(401);
  });
  it('logs in to WorkBuddy international, signs chat headers, reads credits and exposes request logs',async () => {
    f.state.reject = false;
    const start = await safe(await f.callIntl('login/start',{}));
    expect(start.authUrl).toContain('/consent');
    expect(f.requests.some(r=>r.url === '/v2/plugin/auth/state' && String(r.target).includes('platform=workbuddy-ai'))).toBe(true);
    await sleep(3050);
    expect(await safe(await f.callIntl('login/poll'))).toMatchObject({loggedIn:true,nickname:'测试同学'});
    expect((await safe(await f.callIntl('v1/models'))).data.map(m=>m.id)).toEqual(['test-chat']);
    expect((await safe(await f.callIntl('credits'))).available).toBe(48);
    const reply = await safe(await f.callIntl('v1/chat/completions',{
      model:'test-chat',messages:[{role:'user',content:'你好'}],stream:false
    }));
    expect(reply.choices[0].message.content).toBe('OK');
    const chatReq = [...f.requests].reverse().find(r=>r.url === '/v2/chat/completions');
    expect(chatReq.headers['x-domain']).toBe('www.workbuddy.ai');
    expect(chatReq.headers['user-agent']).toBe('WorkBuddy/5.8.4 workbuddy-ai/5.8.4 CLI/2.161.0');
    expect(chatReq.headers['x-ide-version']).toBe('5.8.4');
    expect(chatReq.headers['x-agent-runtime']).toBeUndefined();
    expect(chatReq.headers['x-private-data']).toBe('true');
    expect(chatReq.body.messages[0]).toEqual({role:'system',content:'你是一个得力助手'});
    expect(chatReq.body.messages[1].content).toBe('你好');
    const logsRes = await f.getLogs();
    expect(logsRes.status).toBe(200);
    const logs = (await logsRes.json()).logs;
    expect(logs.length).toBeGreaterThan(0);
    const entry = logs.find(l=>l.provider === 'workbuddy-intl' && l.model === 'test-chat' && l.response === 'OK');
    expect(entry).toBeTruthy();
    expect(entry.requestMessages).toContain('你好');
    expect(entry).toMatchObject({promptTokens:5,completionTokens:3,totalTokens:8,status:200});
    expect(entry.durationMs).toBeGreaterThanOrEqual(0);
    expect(entry.tokensPerSecond).toBeGreaterThan(0);
    await f.callIntl('logout',{});
  },20000);
});
